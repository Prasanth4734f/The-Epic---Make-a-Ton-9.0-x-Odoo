"""Finance, Rate Management, Payments, and Owner ROI endpoints for Dharti MVP.

Owned by C4 (Prasanth). Enforces backend RBAC and Decimal financial precision.
"""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.db import get_db
from app.models import (
    Assignment,
    Booking,
    Farmer,
    Field,
    Job,
    Machine,
    Payment,
    PaymentMethod,
    Rate,
    RateUnit,
    ServiceType,
    User,
    UserRole,
    Village,
)
from app.schemas import (
    ChargeCalculationOut,
    FinanceSummaryOut,
    MachineSummaryOut,
    PaymentCreate,
    PaymentOut,
    RateCreateOrUpdate,
    RateOut,
    TransactionItemOut,
    VillageDuesOut,
    ok,
)

router = APIRouter(tags=["Finance"])

STAFF_ROLES = (UserRole.OWNER, UserRole.DISPATCHER, UserRole.OPERATOR)
FINANCE_WRITE_ROLES = (UserRole.OWNER, UserRole.DISPATCHER)


def _money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _get_active_rate(db: Session, service_type: ServiceType) -> Rate | None:
    return db.scalar(
        select(Rate)
        .where(Rate.service_type == service_type, Rate.is_active.is_(True))
        .order_by(Rate.effective_from.desc())
    )


def compute_booking_charge(
    db: Session, booking: Booking, job: Job | None, field: Field | None
) -> tuple[Decimal, Decimal, Rate] | None:
    """Compute (quantity, charge_amount, active_rate) using Decimal arithmetic."""
    rate = _get_active_rate(db, booking.service_type)
    if not rate:
        return None

    if rate.unit_type == RateUnit.HOUR:
        if not job or job.start_hour_meter is None or job.end_hour_meter is None:
            return None
        qty = job.end_hour_meter - job.start_hour_meter
        if qty < Decimal("0"):
            return None
    elif rate.unit_type == RateUnit.ACRE:
        if job and job.completed_area_acres is not None:
            qty = job.completed_area_acres
        elif field is not None:
            qty = field.area_acres
        else:
            return None
    else:  # RateUnit.DAY
        qty = Decimal(job.rental_days if (job and job.rental_days) else 1)

    charge = _money(qty * rate.unit_rate)
    return qty, charge, rate


@router.get("/rates")
def list_rates(
    _: User = Depends(require_roles(*STAFF_ROLES)),
    db: Session = Depends(get_db),
):
    """List all active service rates."""
    rates = db.scalars(select(Rate).where(Rate.is_active.is_(True)).order_by(Rate.id)).all()
    data = [RateOut.model_validate(r).model_dump(mode="json") for r in rates]
    return ok(data=data, message="Active service rates retrieved")


@router.post("/rates", status_code=status.HTTP_201_CREATED)
def upsert_rate(
    payload: RateCreateOrUpdate,
    current_user: User = Depends(require_roles(UserRole.OWNER)),
    db: Session = Depends(get_db),
):
    """Create or replace the active rate for a service type (Owner only)."""
    existing_active = db.scalars(
        select(Rate).where(Rate.service_type == payload.service_type, Rate.is_active.is_(True))
    ).all()
    for prev in existing_active:
        prev.is_active = False

    new_rate = Rate(
        service_type=payload.service_type,
        unit_type=payload.unit_type,
        unit_rate=_money(payload.unit_rate),
        is_provisional=payload.is_provisional,
        is_active=True,
        updated_by=current_user.id,
    )
    db.add(new_rate)
    db.commit()
    db.refresh(new_rate)
    return ok(data=RateOut.model_validate(new_rate).model_dump(mode="json"), message="Service rate updated")


@router.get("/finance/charges/{booking_id}")
def get_booking_charge(
    booking_id: int,
    _: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    """Calculate service charge for a booking/job from active rate card."""
    booking = db.scalar(select(Booking).where(Booking.id == booking_id))
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "BOOKING_NOT_FOUND", "message": f"Booking {booking_id} not found"},
        )

    job = db.scalar(select(Job).where(Job.booking_id == booking.id))
    field = db.scalar(select(Field).where(Field.id == booking.field_id))
    computed = compute_booking_charge(db, booking, job, field)
    if not computed:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "CHARGE_UNAVAILABLE",
                "message": "Active rate or required job measurement is missing for this booking",
            },
        )

    qty, charge, rate = computed
    out = ChargeCalculationOut(
        booking_id=booking.id,
        job_id=job.id if job else None,
        service_type=booking.service_type,
        unit_type=rate.unit_type,
        quantity=qty,
        unit_rate=rate.unit_rate,
        calculated_charge=charge,
        is_provisional_rate=rate.is_provisional,
    ).model_dump(mode="json")
    return ok(data=out, message="Service charge calculated")


@router.post("/payments", status_code=status.HTTP_201_CREATED)
def create_payment(
    payload: PaymentCreate,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    """Record a payment with strict idempotency and foreign-key verification."""
    booking = db.scalar(select(Booking).where(Booking.id == payload.booking_id))
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "BOOKING_NOT_FOUND", "message": f"Booking {payload.booking_id} not found"},
        )

    if payload.job_id is not None:
        job = db.scalar(select(Job).where(Job.id == payload.job_id))
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "JOB_NOT_FOUND", "message": f"Job {payload.job_id} not found"},
            )
        if job.booking_id != booking.id:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "JOB_BOOKING_MISMATCH",
                    "message": "Specified job does not belong to the specified booking",
                },
            )

    existing_dup = db.scalar(
        select(Payment).where(Payment.idempotency_key == payload.idempotency_key)
    )
    if existing_dup:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "DUPLICATE_PAYMENT",
                "message": "A payment with this idempotency_key has already been recorded",
            },
        )

    payment = Payment(
        farmer_id=booking.farmer_id,
        booking_id=booking.id,
        job_id=payload.job_id,
        amount=_money(payload.amount),
        payment_method=payload.payment_method,
        idempotency_key=payload.idempotency_key,
        reference_note=payload.reference_note,
        recorded_by=current_user.id,
    )
    db.add(payment)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "DUPLICATE_PAYMENT",
                "message": "A payment with this idempotency_key has already been recorded",
            },
        )
    db.refresh(payment)
    return ok(
        data=PaymentOut.model_validate(payment).model_dump(mode="json"),
        message="Payment recorded",
    )


@router.get("/payments")
def list_payments(
    farmer_id: int | None = Query(default=None),
    booking_id: int | None = Query(default=None),
    payment_method: PaymentMethod | None = Query(default=None),
    _: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    """Retrieve payment records with optional filters."""
    stmt = select(Payment).order_by(Payment.created_at.desc(), Payment.id.desc())
    if farmer_id is not None:
        stmt = stmt.where(Payment.farmer_id == farmer_id)
    if booking_id is not None:
        stmt = stmt.where(Payment.booking_id == booking_id)
    if payment_method is not None:
        stmt = stmt.where(Payment.payment_method == payment_method)

    rows = db.scalars(stmt).all()
    data = [PaymentOut.model_validate(p).model_dump(mode="json") for p in rows]
    return ok(data=data, message="Payments retrieved")


@router.get("/finance/transactions")
def list_transactions(
    _: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    """Return enriched transaction history across farmers, villages, and bookings."""
    rows = db.execute(
        select(Payment, Farmer, Village, Booking)
        .join(Farmer, Payment.farmer_id == Farmer.id)
        .join(Village, Farmer.village_id == Village.id)
        .join(Booking, Payment.booking_id == Booking.id)
        .order_by(Payment.created_at.desc(), Payment.id.desc())
    ).all()

    items = [
        TransactionItemOut(
            payment_id=pay.id,
            booking_id=pay.booking_id,
            job_id=pay.job_id,
            farmer_id=farmer.id,
            farmer_name=farmer.name,
            village_name=village.name,
            service_type=booking.service_type,
            amount=pay.amount,
            payment_method=pay.payment_method,
            reference_note=pay.reference_note,
            created_at=pay.created_at,
        ).model_dump(mode="json")
        for pay, farmer, village, booking in rows
    ]
    return ok(data=items, message="Transaction history retrieved")


@router.get("/finance/farmer-statement/{farmer_id}")
def get_farmer_statement(
    farmer_id: int,
    _: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    """Return itemized bookings, charges, payments, and net balance for a farmer."""
    farmer = db.scalar(select(Farmer).where(Farmer.id == farmer_id))
    if not farmer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "FARMER_NOT_FOUND", "message": f"Farmer {farmer_id} not found"},
        )

    village = db.scalar(select(Village).where(Village.id == farmer.village_id))
    bookings = db.scalars(
        select(Booking).where(Booking.farmer_id == farmer.id).order_by(Booking.requested_date.desc())
    ).all()
    jobs_by_booking = {
        j.booking_id: j
        for j in db.scalars(select(Job).where(Job.booking_id.in_([b.id for b in bookings] or [-1]))).all()
    }
    fields_by_id = {
        f.id: f
        for f in db.scalars(select(Field).where(Field.farmer_id == farmer.id)).all()
    }
    payments = db.scalars(
        select(Payment).where(Payment.farmer_id == farmer.id).order_by(Payment.created_at.desc())
    ).all()

    total_billed = Decimal("0.00")
    items = []
    for booking in bookings:
        job = jobs_by_booking.get(booking.id)
        field = fields_by_id.get(booking.field_id)
        computed = compute_booking_charge(db, booking, job, field)
        charge = computed[1] if computed else Decimal("0.00")
        total_billed += charge
        items.append(
            {
                "booking_id": booking.id,
                "job_id": job.id if job else None,
                "service_type": booking.service_type.value,
                "unit_type": computed[2].unit_type.value if computed else None,
                "quantity": str(computed[0]) if computed else "0",
                "charge": str(_money(charge)),
                "requested_date": booking.requested_date.isoformat(),
            }
        )

    total_paid = _money(sum((p.amount for p in payments), Decimal("0.00")))
    outstanding = _money(max(Decimal("0.00"), total_billed - total_paid))

    return ok(
        data={
            "farmer_id": farmer.id,
            "farmer_name": farmer.name,
            "phone": farmer.phone,
            "village_name": village.name if village else "",
            "total_billed": str(_money(total_billed)),
            "total_paid": str(total_paid),
            "outstanding_dues": str(outstanding),
            "bookings": items,
            "payments": [PaymentOut.model_validate(p).model_dump(mode="json") for p in payments],
        },
        message="Farmer financial statement retrieved",
    )


def _period_cutoff(period: Literal["all", "today", "week", "season"]) -> datetime | None:
    now = datetime.now(timezone.utc)
    if period == "today":
        return now.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "week":
        return now - timedelta(days=7)
    if period == "season":
        return now - timedelta(days=120)
    return None


@router.get("/finance/summary")
def get_finance_summary(
    period: Literal["all", "today", "week", "season"] = Query(default="all"),
    _: User = Depends(require_roles(UserRole.OWNER)),
    db: Session = Depends(get_db),
):
    """Compute Owner financial summary: revenue, collections, village dues, and machine costs."""
    cutoff = _period_cutoff(period)
    booking_stmt = select(Booking)
    payment_stmt = select(Payment)
    if cutoff is not None:
        booking_stmt = booking_stmt.where(Booking.requested_date >= cutoff)
        payment_stmt = payment_stmt.where(Payment.created_at >= cutoff)

    bookings = db.scalars(booking_stmt).all()
    jobs_by_booking = {j.booking_id: j for j in db.scalars(select(Job)).all()}
    fields_by_id = {f.id: f for f in db.scalars(select(Field)).all()}
    farmers_by_id = {f.id: f for f in db.scalars(select(Farmer)).all()}
    villages_by_id = {v.id: v for v in db.scalars(select(Village)).all()}
    assignments_by_booking = {a.booking_id: a for a in db.scalars(select(Assignment)).all()}
    machines_by_id = {m.id: m for m in db.scalars(select(Machine)).all()}
    payments = db.scalars(payment_stmt).all()

    total_billed = Decimal("0.00")
    total_fuel_cost = Decimal("0.00")
    village_billed: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
    village_paid: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
    machine_rev: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
    machine_fuel: dict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
    machine_jobs: dict[int, int] = defaultdict(int)

    for booking in bookings:
        job = jobs_by_booking.get(booking.id)
        field = fields_by_id.get(booking.field_id)
        farmer = farmers_by_id.get(booking.farmer_id)
        assignment = assignments_by_booking.get(booking.id)

        computed = compute_booking_charge(db, booking, job, field)
        charge = computed[1] if computed else Decimal("0.00")
        total_billed += charge
        if farmer:
            village_billed[farmer.village_id] += charge

        if assignment:
            m_id = assignment.machine_id
            machine_rev[m_id] += charge
            if job:
                machine_jobs[m_id] += 1
                if job.fuel_cost:
                    machine_fuel[m_id] += job.fuel_cost
                    total_fuel_cost += job.fuel_cost

    total_collected = Decimal("0.00")
    by_method: dict[str, Decimal] = {m.value: Decimal("0.00") for m in PaymentMethod}
    for pay in payments:
        total_collected += pay.amount
        by_method[pay.payment_method.value] += pay.amount
        farmer = farmers_by_id.get(pay.farmer_id)
        if farmer:
            village_paid[farmer.village_id] += pay.amount

    by_village = [
        VillageDuesOut(
            village_id=v_id,
            village_name=v.name,
            total_billed=_money(village_billed[v_id]),
            total_paid=_money(village_paid[v_id]),
            outstanding_dues=_money(max(Decimal("0.00"), village_billed[v_id] - village_paid[v_id])),
        )
        for v_id, v in sorted(villages_by_id.items(), key=lambda x: x[1].name)
    ]

    by_machine = [
        MachineSummaryOut(
            machine_id=m_id,
            machine_code=m.code,
            machine_name=m.name,
            service_type=m.service_type,
            jobs_completed=machine_jobs[m_id],
            total_revenue=_money(machine_rev[m_id]),
            total_fuel_cost=_money(machine_fuel[m_id]),
        )
        for m_id, m in sorted(machines_by_id.items(), key=lambda x: x[1].code)
    ]

    summary = FinanceSummaryOut(
        total_billed=_money(total_billed),
        total_collected=_money(total_collected),
        outstanding_dues=_money(max(Decimal("0.00"), total_billed - total_collected)),
        total_fuel_cost=_money(total_fuel_cost),
        payment_count=len(payments),
        by_method={k: _money(v) for k, v in by_method.items()},
        by_village=by_village,
        by_machine=by_machine,
    ).model_dump(mode="json")
    return ok(data=summary, message="Financial summary retrieved")
