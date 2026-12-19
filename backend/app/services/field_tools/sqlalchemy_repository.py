"""SQLAlchemy repository implementation for C3 Field Operations & Tools.

Bridges C3 domain services with shared `app.models` (`Job`, `Assignment`,
`Booking`, `Machine`, `Operator`, `Field`, `Farmer`, `Village`) and C3 staging
tables in `orm_models.py`.
"""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal
from typing import Iterator, Optional
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Assignment,
    Booking,
    BookingStatus,
    Farmer,
    Field,
    Job,
    Machine,
    Operator,
    ServiceType,
    Village,
)

from .orm_models import (
    FuelLogORM,
    HourMeterRecordORM,
    JobExecutionMetaORM,
    ToolORM,
    ToolTransactionORM,
)
from .schemas import (
    EquipmentCondition,
    FarmerSummary,
    FieldSummary,
    FuelLogRecord,
    HourMeterReadingType,
    HourMeterRecord,
    JobRecord,
    JobStatus,
    MachineCatalogRecord,
    MachineSummary,
    ToolRecord,
    ToolStatus,
    ToolTransactionRecord,
    ToolTransactionStatus,
)


def _parse_int_id(raw_id: str) -> Optional[int]:
    try:
        value = int(raw_id)
        return value if value > 0 else None
    except (TypeError, ValueError):
        return None


def _to_decimal(value: Optional[float]) -> Optional[Decimal]:
    if value is None:
        return None
    return Decimal(str(round(value, 2)))


def _to_float(value: Optional[Decimal]) -> Optional[float]:
    return float(value) if value is not None else None


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class SQLAlchemyFieldToolsRepository:
    """SQLAlchemy-backed implementation of `FieldToolsRepository`."""

    def __init__(self, db: Session) -> None:
        self._db = db
        self._atomic_depth = 0

    @contextmanager
    def atomic(self) -> Iterator[None]:
        self._atomic_depth += 1
        try:
            yield
            if self._atomic_depth == 1:
                self._db.commit()
        except Exception:
            if self._atomic_depth == 1:
                self._db.rollback()
            raise
        finally:
            self._atomic_depth -= 1

    def new_id(self, prefix: str) -> str:
        return f"{prefix}-{uuid4().hex[:8]}"

    def list_jobs(
        self,
        operator_id: Optional[str] = None,
        status: Optional[JobStatus] = None,
        scheduled_date: Optional[str] = None,
    ) -> list[JobRecord]:
        stmt = (
            select(Job, Assignment, Booking, Machine, Operator, Field, Farmer, Village)
            .join(Assignment, Job.assignment_id == Assignment.id)
            .join(Booking, Job.booking_id == Booking.id)
            .join(Machine, Assignment.machine_id == Machine.id)
            .join(Operator, Assignment.operator_id == Operator.id)
            .join(Field, Booking.field_id == Field.id)
            .join(Farmer, Booking.farmer_id == Farmer.id)
            .join(Village, Farmer.village_id == Village.id)
            .order_by(Assignment.scheduled_start.asc(), Job.id.asc())
        )
        if operator_id is not None:
            op_int = _parse_int_id(operator_id)
            if op_int is None:
                return []
            stmt = stmt.where(Assignment.operator_id == op_int)

        rows = self._db.execute(stmt).all()
        results: list[JobRecord] = []
        for job_orm, assignment, booking, machine, _operator, field, farmer, village in rows:
            record = self._build_job_record(job_orm, assignment, booking, machine, field, farmer, village)
            if status is not None and record.status != status:
                continue
            if scheduled_date is not None and record.scheduled_date != scheduled_date:
                continue
            results.append(record)
        return results

    def get_job(self, job_id: str) -> Optional[JobRecord]:
        job_int = _parse_int_id(job_id)
        if job_int is None:
            return None

        stmt = (
            select(Job, Assignment, Booking, Machine, Field, Farmer, Village)
            .join(Assignment, Job.assignment_id == Assignment.id)
            .join(Booking, Job.booking_id == Booking.id)
            .join(Machine, Assignment.machine_id == Machine.id)
            .join(Field, Booking.field_id == Field.id)
            .join(Farmer, Booking.farmer_id == Farmer.id)
            .join(Village, Farmer.village_id == Village.id)
            .where(Job.id == job_int)
        )
        row = self._db.execute(stmt).first()
        if row is None:
            return None
        job_orm, assignment, booking, machine, field, farmer, village = row
        return self._build_job_record(job_orm, assignment, booking, machine, field, farmer, village)

    def get_job_by_booking_id(self, booking_id: str) -> Optional[JobRecord]:
        booking_int = _parse_int_id(booking_id)
        if booking_int is None:
            return None

        stmt = (
            select(Job, Assignment, Booking, Machine, Field, Farmer, Village)
            .join(Assignment, Job.assignment_id == Assignment.id)
            .join(Booking, Job.booking_id == Booking.id)
            .join(Machine, Assignment.machine_id == Machine.id)
            .join(Field, Booking.field_id == Field.id)
            .join(Farmer, Booking.farmer_id == Farmer.id)
            .join(Village, Farmer.village_id == Village.id)
            .where(Job.booking_id == booking_int)
        )
        row = self._db.execute(stmt).first()
        if row is None:
            return None
        job_orm, assignment, booking, machine, field, farmer, village = row
        return self._build_job_record(job_orm, assignment, booking, machine, field, farmer, village)

    def save_job(self, job: JobRecord) -> JobRecord:
        job_int = _parse_int_id(job.id)
        if job_int is None:
            raise ValueError(f"Invalid integer job id '{job.id}'")

        job_orm = self._db.scalar(select(Job).where(Job.id == job_int))
        if job_orm is None:
            raise ValueError(f"Job '{job.id}' not found")

        job_orm.start_hour_meter = _to_decimal(job.start_hour_meter)
        job_orm.end_hour_meter = _to_decimal(job.end_hour_meter)
        job_orm.completed_area_acres = _to_decimal(job.completed_area)
        job_orm.completed_at = job.completed_at
        if job.farmer_confirmed is not None:
            job_orm.farmer_confirmed = job.farmer_confirmed

        booking = self._db.scalar(select(Booking).where(Booking.id == job_orm.booking_id))
        if booking is not None:
            if job.status == JobStatus.IN_PROGRESS:
                booking.status = BookingStatus.IN_PROGRESS
            elif job.status == JobStatus.COMPLETED:
                booking.status = BookingStatus.COMPLETED
            elif job.status == JobStatus.CANCELLED:
                booking.status = BookingStatus.CANCELLED

        meta = self._db.scalar(
            select(JobExecutionMetaORM).where(JobExecutionMetaORM.job_id == job_int)
        )
        if meta is None:
            meta = JobExecutionMetaORM(job_id=job_int)
            self._db.add(meta)

        meta.status = job.status.value
        meta.started_at = job.started_at
        meta.area_unit = job.area_unit
        meta.machine_condition_start = (
            job.machine_condition_start.value if job.machine_condition_start else None
        )
        meta.machine_condition_end = (
            job.machine_condition_end.value if job.machine_condition_end else None
        )
        meta.farmer_confirmation_note = job.farmer_confirmation_note
        meta.evidence_refs_json = json.dumps(job.evidence_refs) if job.evidence_refs else None
        meta.notes = job.notes

        self._db.flush()
        saved = self.get_job(job.id)
        assert saved is not None
        return saved

    def add_hour_meter_record(self, record: HourMeterRecord) -> HourMeterRecord:
        job_int = _parse_int_id(record.job_id)
        machine_int = _parse_int_id(record.machine_id)
        user_int = _parse_int_id(record.recorded_by_user_id)
        if job_int is None or machine_int is None or user_int is None:
            raise ValueError("Invalid integer foreign key for HourMeterRecord")

        orm = HourMeterRecordORM(
            job_id=job_int,
            machine_id=machine_int,
            recorded_by_user_id=user_int,
            reading_type=record.reading_type.value,
            reading_value=Decimal(str(round(record.reading_value, 2))),
            recorded_at=record.recorded_at,
            notes=record.notes,
        )
        self._db.add(orm)
        self._db.flush()
        return record.model_copy(update={"id": str(orm.id)})

    def add_fuel_log_record(self, record: FuelLogRecord) -> FuelLogRecord:
        job_int = _parse_int_id(record.job_id) if record.job_id is not None else None
        machine_int = _parse_int_id(record.machine_id)
        user_int = _parse_int_id(record.recorded_by_user_id)
        if machine_int is None or user_int is None:
            raise ValueError("Invalid integer foreign key for FuelLogRecord")

        orm = FuelLogORM(
            job_id=job_int,
            machine_id=machine_int,
            recorded_by_user_id=user_int,
            liters=Decimal(str(round(record.liters, 2))),
            hour_meter_at_refuel=_to_decimal(record.hour_meter_at_refuel),
            cost_inr=_to_decimal(record.cost_inr),
            logged_at=record.logged_at,
            notes=record.notes,
        )
        self._db.add(orm)
        self._db.flush()

        # Keep shared Job.fuel_liters / fuel_cost aggregate synced for C4 Finance ROI summaries
        if job_int is not None:
            total_liters = self._db.scalar(
                select(func.coalesce(func.sum(FuelLogORM.liters), 0)).where(FuelLogORM.job_id == job_int)
            )
            total_cost = self._db.scalar(
                select(func.coalesce(func.sum(FuelLogORM.cost_inr), 0)).where(FuelLogORM.job_id == job_int)
            )
            job_orm = self._db.scalar(select(Job).where(Job.id == job_int))
            if job_orm is not None:
                if total_liters is not None:
                    job_orm.fuel_liters = Decimal(str(total_liters))
                if record.cost_inr is not None and total_cost is not None:
                    job_orm.fuel_cost = Decimal(str(total_cost))
                self._db.flush()

        return record.model_copy(update={"id": str(orm.id)})

    def list_machines(
        self,
        category: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[MachineCatalogRecord]:
        stmt = select(Machine).order_by(Machine.id.asc())
        rows = self._db.scalars(stmt).all()
        results: list[MachineCatalogRecord] = []
        for m in rows:
            rec = self._to_machine_catalog_record(m)
            if category is not None and rec.category.lower() != category.lower():
                continue
            if status is not None and rec.status.lower() != status.lower():
                continue
            results.append(rec)
        return results

    def get_machine(self, machine_id: str) -> Optional[MachineCatalogRecord]:
        machine_int = _parse_int_id(machine_id)
        if machine_int is None:
            return None
        m = self._db.scalar(select(Machine).where(Machine.id == machine_int))
        return self._to_machine_catalog_record(m) if m else None

    def get_latest_machine_hour_meter(self, machine_id: str) -> Optional[float]:
        machine_int = _parse_int_id(machine_id)
        if machine_int is None:
            return None
        readings: list[float] = []
        max_hm = self._db.scalar(
            select(func.max(HourMeterRecordORM.reading_value)).where(
                HourMeterRecordORM.machine_id == machine_int
            )
        )
        if max_hm is not None:
            readings.append(float(max_hm))
        max_fuel_hm = self._db.scalar(
            select(func.max(FuelLogORM.hour_meter_at_refuel)).where(
                FuelLogORM.machine_id == machine_int
            )
        )
        if max_fuel_hm is not None:
            readings.append(float(max_fuel_hm))
        job_rows = self._db.execute(
            select(Job.start_hour_meter, Job.end_hour_meter)
            .join(Assignment, Job.assignment_id == Assignment.id)
            .where(Assignment.machine_id == machine_int)
        ).all()
        for start_m, end_m in job_rows:
            if start_m is not None:
                readings.append(float(start_m))
            if end_m is not None:
                readings.append(float(end_m))
        return max(readings) if readings else None

    def list_tools(
        self,
        status: Optional[ToolStatus] = None,
        category: Optional[str] = None,
    ) -> list[ToolRecord]:
        stmt = select(ToolORM).order_by(ToolORM.id.asc())
        if status is not None:
            stmt = stmt.where(ToolORM.status == status.value)
        if category is not None:
            stmt = stmt.where(func.lower(ToolORM.category) == category.lower())
        tools = self._db.scalars(stmt).all()
        return [self._to_tool_record(t) for t in tools]

    def get_tool(self, tool_id: str) -> Optional[ToolRecord]:
        tool_int = _parse_int_id(tool_id)
        if tool_int is None:
            return None
        stmt = select(ToolORM).where(ToolORM.id == tool_int)
        if self._db.bind is not None and self._db.bind.dialect.name != "sqlite":
            stmt = stmt.with_for_update()
        tool = self._db.scalar(stmt)
        return self._to_tool_record(tool) if tool else None

    def save_tool(self, tool: ToolRecord) -> ToolRecord:
        tool_int = _parse_int_id(tool.id)
        if tool_int is None:
            raise ValueError(f"Invalid tool id '{tool.id}'")
        orm = self._db.scalar(select(ToolORM).where(ToolORM.id == tool_int))
        if orm is None:
            raise ValueError(f"Tool '{tool.id}' not found")

        orm.status = tool.status.value
        orm.current_condition = tool.current_condition.value
        orm.checked_out_by_operator_id = (
            _parse_int_id(tool.checked_out_by_operator_id)
            if tool.checked_out_by_operator_id
            else None
        )
        orm.checked_out_at = tool.checked_out_at
        orm.active_job_id = _parse_int_id(tool.active_job_id) if tool.active_job_id else None
        orm.notes = tool.notes
        self._db.flush()
        return self._to_tool_record(orm)

    def get_open_tool_transaction(self, tool_id: str) -> Optional[ToolTransactionRecord]:
        tool_int = _parse_int_id(tool_id)
        if tool_int is None:
            return None
        tx = self._db.scalar(
            select(ToolTransactionORM).where(
                ToolTransactionORM.tool_id == tool_int,
                ToolTransactionORM.status == ToolTransactionStatus.OPEN.value,
            )
        )
        return self._to_tool_transaction_record(tx) if tx else None

    def create_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord:
        tool_int = _parse_int_id(tx.tool_id)
        operator_int = _parse_int_id(tx.operator_id)
        if tool_int is None or operator_int is None:
            raise ValueError("Invalid tool_id or operator_id")
        orm = ToolTransactionORM(
            tool_id=tool_int,
            operator_id=operator_int,
            job_id=_parse_int_id(tx.job_id) if tx.job_id else None,
            status=tx.status.value,
            checked_out_at=tx.checked_out_at,
            returned_at=tx.returned_at,
            condition_on_checkout=tx.condition_on_checkout.value,
            condition_on_return=tx.condition_on_return.value if tx.condition_on_return else None,
            checkout_notes=tx.checkout_notes,
            return_notes=tx.return_notes,
        )
        self._db.add(orm)
        self._db.flush()
        return self._to_tool_transaction_record(orm)

    def save_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord:
        tx_int = _parse_int_id(tx.id)
        if tx_int is None:
            raise ValueError(f"Invalid transaction id '{tx.id}'")
        orm = self._db.scalar(select(ToolTransactionORM).where(ToolTransactionORM.id == tx_int))
        if orm is None:
            raise ValueError(f"ToolTransaction '{tx.id}' not found")
        orm.status = tx.status.value
        orm.returned_at = tx.returned_at
        orm.condition_on_return = tx.condition_on_return.value if tx.condition_on_return else None
        orm.return_notes = tx.return_notes
        self._db.flush()
        return self._to_tool_transaction_record(orm)

    def _build_job_record(
        self,
        job_orm: Job,
        assignment: Assignment,
        booking: Booking,
        machine: Machine,
        field: Field,
        farmer: Farmer,
        village: Village,
    ) -> JobRecord:
        meta = self._db.scalar(
            select(JobExecutionMetaORM).where(JobExecutionMetaORM.job_id == job_orm.id)
        )
        hm_rows = self._db.scalars(
            select(HourMeterRecordORM)
            .where(HourMeterRecordORM.job_id == job_orm.id)
            .order_by(HourMeterRecordORM.recorded_at.asc(), HourMeterRecordORM.id.asc())
        ).all()
        fuel_rows = self._db.scalars(
            select(FuelLogORM)
            .where(FuelLogORM.job_id == job_orm.id)
            .order_by(FuelLogORM.logged_at.asc(), FuelLogORM.id.asc())
        ).all()

        # Infer baseline job status from shared Booking/Job if meta row doesn't exist yet
        if booking.status == BookingStatus.CANCELLED:
            status = JobStatus.CANCELLED
        elif meta is not None:
            status = JobStatus(meta.status)
        elif job_orm.completed_at is not None or booking.status == BookingStatus.COMPLETED:
            status = JobStatus.COMPLETED
        elif booking.status == BookingStatus.IN_PROGRESS:
            status = JobStatus.IN_PROGRESS
        else:
            status = JobStatus.ASSIGNED

        start_meter = _to_float(job_orm.start_hour_meter)
        end_meter = _to_float(job_orm.end_hour_meter)
        elapsed_hours = (
            round(end_meter - start_meter, 2)
            if start_meter is not None and end_meter is not None
            else None
        )

        evidence_refs: list[str] = []
        if meta and meta.evidence_refs_json:
            evidence_refs = json.loads(meta.evidence_refs_json)

        last_machine_meter = self._db.scalar(
            select(func.max(HourMeterRecordORM.reading_value)).where(
                HourMeterRecordORM.machine_id == machine.id,
                HourMeterRecordORM.job_id != job_orm.id,
            )
        )

        return JobRecord(
            id=str(job_orm.id),
            assignment_id=str(assignment.id),
            booking_id=str(booking.id),
            operator_id=str(assignment.operator_id),
            service_type=booking.service_type.value,
            scheduled_date=assignment.scheduled_start.date().isoformat(),
            status=status,
            machine=MachineSummary(
                id=str(machine.id),
                name=machine.name,
                machine_type=machine.service_type.value.lower(),
                registration_no=machine.code,
                hour_meter_required=(machine.service_type == ServiceType.TRACTOR_ROTAVATOR),
                last_hour_meter=_to_float(last_machine_meter),
            ),
            farmer=FarmerSummary(
                id=str(farmer.id),
                name=farmer.name,
                phone=farmer.phone,
            ),
            field=FieldSummary(
                id=str(field.id),
                village_name=village.name,
                area=float(field.area_acres),
                area_unit="acre",
            ),
            started_at=_ensure_utc(meta.started_at) if meta else None,
            completed_at=_ensure_utc(job_orm.completed_at),
            completed_area=_to_float(job_orm.completed_area_acres),
            area_unit=(meta.area_unit if meta and meta.area_unit else "acre"),
            start_hour_meter=start_meter,
            end_hour_meter=end_meter,
            elapsed_hours=elapsed_hours,
            machine_condition_start=(
                EquipmentCondition(meta.machine_condition_start)
                if meta and meta.machine_condition_start
                else None
            ),
            machine_condition_end=(
                EquipmentCondition(meta.machine_condition_end)
                if meta and meta.machine_condition_end
                else None
            ),
            farmer_confirmed=job_orm.farmer_confirmed if status == JobStatus.COMPLETED else None,
            farmer_confirmation_note=meta.farmer_confirmation_note if meta else None,
            evidence_refs=evidence_refs,
            notes=meta.notes if meta else booking.notes,
            hour_meter_records=[
                HourMeterRecord(
                    id=str(hm.id),
                    job_id=str(hm.job_id),
                    machine_id=str(hm.machine_id),
                    recorded_by_user_id=str(hm.recorded_by_user_id),
                    reading_type=HourMeterReadingType(hm.reading_type),
                    reading_value=float(hm.reading_value),
                    recorded_at=_ensure_utc(hm.recorded_at) or hm.recorded_at,
                    notes=hm.notes,
                )
                for hm in hm_rows
            ],
            fuel_logs=[
                FuelLogRecord(
                    id=str(fl.id),
                    job_id=str(fl.job_id),
                    machine_id=str(fl.machine_id),
                    recorded_by_user_id=str(fl.recorded_by_user_id),
                    liters=float(fl.liters),
                    hour_meter_at_refuel=_to_float(fl.hour_meter_at_refuel),
                    logged_at=_ensure_utc(fl.logged_at) or fl.logged_at,
                    notes=fl.notes,
                )
                for fl in fuel_rows
            ],
        )

    @staticmethod
    def _to_machine_catalog_record(m: Machine) -> MachineCatalogRecord:
        category_map = {
            ServiceType.TRACTOR_ROTAVATOR: "tractor",
            ServiceType.SEED_DRILL: "seed_drill",
            ServiceType.COMBINE_HARVESTER: "combine_harvester",
            ServiceType.STRAW_REAPER: "straw_reaper",
            ServiceType.SMALL_TOOLS: "small_tools",
        }
        return MachineCatalogRecord(
            id=str(m.id),
            asset_code=m.code,
            name=m.name,
            category=category_map.get(m.service_type, m.service_type.value.lower()),
            service_type=m.service_type.value,
            status="available" if m.is_active else "inactive",
            is_active=m.is_active,
            hour_meter_required=(m.service_type == ServiceType.TRACTOR_ROTAVATOR),
        )

    @staticmethod
    def _to_tool_record(orm: ToolORM) -> ToolRecord:
        return ToolRecord(
            id=str(orm.id),
            tool_code=orm.tool_code,
            name=orm.name,
            category=orm.category,
            status=ToolStatus(orm.status),
            current_condition=EquipmentCondition(orm.current_condition),
            checked_out_by_operator_id=(
                str(orm.checked_out_by_operator_id)
                if orm.checked_out_by_operator_id is not None
                else None
            ),
            checked_out_at=_ensure_utc(orm.checked_out_at),
            active_job_id=str(orm.active_job_id) if orm.active_job_id is not None else None,
            notes=orm.notes,
        )

    @staticmethod
    def _to_tool_transaction_record(orm: ToolTransactionORM) -> ToolTransactionRecord:
        return ToolTransactionRecord(
            id=str(orm.id),
            tool_id=str(orm.tool_id),
            operator_id=str(orm.operator_id),
            job_id=str(orm.job_id) if orm.job_id is not None else None,
            status=ToolTransactionStatus(orm.status),
            checked_out_at=_ensure_utc(orm.checked_out_at) or orm.checked_out_at,
            returned_at=_ensure_utc(orm.returned_at),
            condition_on_checkout=EquipmentCondition(orm.condition_on_checkout),
            condition_on_return=(
                EquipmentCondition(orm.condition_on_return) if orm.condition_on_return else None
            ),
            checkout_notes=orm.checkout_notes,
            return_notes=orm.return_notes,
        )
