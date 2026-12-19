"""Idempotent baseline seed data for Dharti MVP development and C4 standalone verification."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.models import (
    Assignment,
    Booking,
    BookingStatus,
    Farmer,
    Field,
    Job,
    Machine,
    Operator,
    Payment,
    PaymentMethod,
    Rate,
    RateUnit,
    ServiceType,
    User,
    UserRole,
    Village,
)


def seed_baseline(db: Session) -> None:
    """Seed initial users and provisional rate cards idempotently."""
    # 1. Seed initial role accounts (for local/dev verification)
    default_users = [
        ("owner", "Dharti Owner", "9800000001", "owner123", UserRole.OWNER),
        ("dispatcher", "Krishna Dispatcher", "9800000002", "dispatch123", UserRole.DISPATCHER),
        ("operator", "Sai Operator", "9800000003", "operator123", UserRole.OPERATOR),
    ]
    owner_user = None
    for username, full_name, phone, raw_pw, role in default_users:
        existing = db.scalar(select(User).where(User.username == username))
        if not existing:
            existing = User(
                username=username,
                full_name=full_name,
                phone=phone,
                password_hash=hash_password(raw_pw),
                role=role,
                is_active=True,
            )
            db.add(existing)
            db.flush()
        if role == UserRole.OWNER:
            owner_user = existing

    # 2. Seed provisional rate cards from REQUIREMENTS.md Section 5
    provisional_rates = [
        (ServiceType.TRACTOR_ROTAVATOR, RateUnit.HOUR, Decimal("1000.00")),
        (ServiceType.SEED_DRILL, RateUnit.ACRE, Decimal("900.00")),
        (ServiceType.COMBINE_HARVESTER, RateUnit.ACRE, Decimal("2000.00")),
        (ServiceType.SMALL_TOOLS, RateUnit.DAY, Decimal("300.00")),
    ]
    for service_type, unit_type, amount in provisional_rates:
        existing_rate = db.scalar(
            select(Rate).where(Rate.service_type == service_type, Rate.is_active.is_(True))
        )
        if not existing_rate:
            db.add(
                Rate(
                    service_type=service_type,
                    unit_type=unit_type,
                    unit_rate=amount,
                    is_provisional=True,
                    is_active=True,
                    updated_by=owner_user.id if owner_user else None,
                )
            )

    # 3. Seed minimal mock operational data only if no villages exist yet (so C4 dashboard works standalone)
    if not db.scalar(select(Village).limit(1)):
        v1 = Village(name="Sanwer", district="Indore")
        v2 = Village(name="Depalpur", district="Indore")
        db.add_all([v1, v2])
        db.flush()

        f1 = Farmer(name="Ramesh Patel", phone="9826011111", village_id=v1.id)
        f2 = Farmer(name="Suresh Verma", phone="9826022222", village_id=v2.id)
        db.add_all([f1, f2])
        db.flush()

        fld1 = Field(farmer_id=f1.id, village_id=v1.id, label="North Plot", area_acres=Decimal("4.50"), crop="Soybean")
        fld2 = Field(farmer_id=f2.id, village_id=v2.id, label="Canal Field", area_acres=Decimal("3.00"), crop="Wheat")
        db.add_all([fld1, fld2])
        db.flush()

        m1 = Machine(code="TR-01", name="Swaraj 744 + Rotavator", service_type=ServiceType.TRACTOR_ROTAVATOR)
        m2 = Machine(code="SD-01", name="Seed Drill 01", service_type=ServiceType.SEED_DRILL)
        op1 = Operator(name="Sai Operator", phone="9800000003")
        db.add_all([m1, m2, op1])
        db.flush()

        now = datetime.now(timezone.utc)
        b1 = Booking(
            farmer_id=f1.id,
            field_id=fld1.id,
            service_type=ServiceType.TRACTOR_ROTAVATOR,
            status=BookingStatus.COMPLETED,
            requested_date=now - timedelta(days=2),
        )
        b2 = Booking(
            farmer_id=f2.id,
            field_id=fld2.id,
            service_type=ServiceType.SEED_DRILL,
            status=BookingStatus.COMPLETED,
            requested_date=now - timedelta(days=1),
        )
        db.add_all([b1, b2])
        db.flush()

        a1 = Assignment(
            booking_id=b1.id,
            machine_id=m1.id,
            operator_id=op1.id,
            scheduled_start=now - timedelta(days=2, hours=3),
            scheduled_end=now - timedelta(days=2),
        )
        a2 = Assignment(
            booking_id=b2.id,
            machine_id=m2.id,
            operator_id=op1.id,
            scheduled_start=now - timedelta(days=1, hours=2),
            scheduled_end=now - timedelta(days=1),
        )
        db.add_all([a1, a2])
        db.flush()

        j1 = Job(
            assignment_id=a1.id,
            booking_id=b1.id,
            start_hour_meter=Decimal("100.00"),
            end_hour_meter=Decimal("103.50"),
            completed_area_acres=Decimal("4.50"),
            fuel_liters=Decimal("14.00"),
            fuel_cost=Decimal("1260.00"),
            farmer_confirmed=True,
            completed_at=now - timedelta(days=2),
        )
        j2 = Job(
            assignment_id=a2.id,
            booking_id=b2.id,
            completed_area_acres=Decimal("3.00"),
            fuel_liters=Decimal("8.00"),
            fuel_cost=Decimal("720.00"),
            farmer_confirmed=True,
            completed_at=now - timedelta(days=1),
        )
        db.add_all([j1, j2])
        db.flush()

        if owner_user:
            db.add(
                Payment(
                    farmer_id=f1.id,
                    booking_id=b1.id,
                    job_id=j1.id,
                    amount=Decimal("2000.00"),
                    payment_method=PaymentMethod.UPI,
                    idempotency_key="seed-pay-001",
                    reference_note="Initial UPI advance",
                    recorded_by=owner_user.id,
                )
            )

    db.commit()
