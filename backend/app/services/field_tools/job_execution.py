"""Job execution service for C3 Field Operations & Tools."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .exceptions import ConflictError, DomainValidationError, FeatureDisabledError, ForbiddenError
from .hour_meter import HourMeterService
from .repository import FieldToolsRepository
from .schemas import (
    ActorContext,
    FieldJobCompleteRequest,
    FieldJobCompleteResponse,
    FieldToolsConfig,
    HourMeterReadingType,
    JobCompleteRequest,
    JobLogPlaceholder,
    JobRecord,
    JobStartRequest,
    JobStatus,
)
from .validators import (
    READ_DASHBOARD_ROLES,
    TOOL_VIEW_ROLES,
    get_authorized_job,
    normalize_utc,
    validate_finite_number,
)


class JobExecutionService:
    """Manages operator job retrieval, job start, and job completion."""

    def __init__(
        self,
        repo: FieldToolsRepository,
        hour_meter_service: HourMeterService,
        config: Optional[FieldToolsConfig] = None,
    ) -> None:
        self._repo = repo
        self._hour_meter = hour_meter_service
        self._config = config or FieldToolsConfig()

    def list_operator_jobs(
        self,
        actor: ActorContext,
        *,
        operator_id: Optional[str] = None,
        status: Optional[JobStatus] = None,
        scheduled_date: Optional[str] = None,
    ) -> list[JobRecord]:
        if actor.role not in READ_DASHBOARD_ROLES:
            raise ForbiddenError("Role is not permitted to view operator jobs")

        target_operator_id = operator_id
        if actor.role == "operator":
            if not actor.operator_id:
                raise ForbiddenError("Operator identity is missing from auth context")
            if operator_id and operator_id != actor.operator_id:
                raise ForbiddenError("Operators can only view their own assigned jobs")
            target_operator_id = actor.operator_id

        return self._repo.list_jobs(
            operator_id=target_operator_id,
            status=status,
            scheduled_date=scheduled_date,
        )

    def get_job_log_for_booking(self, booking_id: str, actor: ActorContext) -> JobLogPlaceholder:
        """Read-only Sprint 1 JobLog lookup returning pending state when unstarted."""
        if actor.role not in TOOL_VIEW_ROLES:
            raise ForbiddenError("Role is not permitted to view job log status")

        job = self._repo.get_job_by_booking_id(booking_id)
        if job is None:
            return JobLogPlaceholder(
                booking_id=booking_id,
                status="pending",
                message="No field operation started yet",
            )
        raw_hours: Optional[Decimal] = None
        if job.start_hour_meter is not None and job.end_hour_meter is not None:
            raw_hours = Decimal(str(round(job.end_hour_meter - job.start_hour_meter, 2))).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        billable_hours: Optional[Decimal] = (
            Decimal(str(job.elapsed_hours)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if job.elapsed_hours is not None
            else raw_hours
        )
        stuck_mins = 0
        if raw_hours is not None and billable_hours is not None and raw_hours > billable_hours:
            stuck_mins = int(((raw_hours - billable_hours) * Decimal("60")).to_integral_value(rounding=ROUND_HALF_UP))
        total_fuel: Optional[Decimal] = None
        if job.fuel_logs:
            total_fuel = sum(
                (Decimal(str(fl.liters)) for fl in job.fuel_logs),
                Decimal("0.00"),
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        return JobLogPlaceholder(
            booking_id=booking_id,
            job_id=job.id,
            assignment_id=job.assignment_id,
            status=job.status.value,
            message=f"Job is currently {job.status.value}",
            started_at=job.started_at,
            completed_at=job.completed_at,
            completed_area=job.completed_area,
            area_unit=job.area_unit,
            raw_hours=raw_hours,
            stuck_in_soil_minutes=stuck_mins,
            billable_hours=billable_hours,
            fuel_liters=total_fuel,
            evidence_ref=job.evidence_refs[0] if job.evidence_refs else None,
            farmer_confirmed=job.farmer_confirmed,
        )

    def start_job(
        self,
        job_id: str,
        payload: JobStartRequest,
        actor: ActorContext,
    ) -> JobRecord:
        with self._repo.atomic():
            job = get_authorized_job(self._repo, job_id, actor)

            if job.status == JobStatus.IN_PROGRESS:
                raise ConflictError("Job is already in progress", code="JOB_ALREADY_STARTED")
            if job.status == JobStatus.COMPLETED:
                raise ConflictError("Completed job cannot be restarted", code="JOB_ALREADY_COMPLETED")
            if job.status == JobStatus.CANCELLED:
                raise ConflictError("Cancelled job cannot be started", code="JOB_CANCELLED")

            if job.machine.hour_meter_required and payload.start_hour_meter is None:
                raise DomainValidationError(
                    "start_hour_meter is required for this machine",
                    code="HOUR_METER_REQUIRED",
                )

            started_at = normalize_utc(payload.started_at)
            if payload.start_hour_meter is not None:
                self._hour_meter.validate_reading_for_job(
                    job,
                    HourMeterReadingType.START,
                    payload.start_hour_meter,
                )

            job.status = JobStatus.IN_PROGRESS
            job.started_at = started_at
            if payload.machine_condition is not None:
                job.machine_condition_start = payload.machine_condition
            if payload.notes:
                job.notes = payload.notes

            if payload.start_hour_meter is not None:
                record = self._hour_meter.build_record(
                    job=job,
                    actor=actor,
                    reading_type=HourMeterReadingType.START,
                    reading_value=payload.start_hour_meter,
                    recorded_at=started_at,
                    notes=payload.notes,
                )
                self._repo.save_job(job)
                self._repo.add_hour_meter_record(record)
                job.start_hour_meter = record.reading_value
                job.hour_meter_records.append(record)
                return self._repo.save_job(job)

            return self._repo.save_job(job)

    def complete_job(
        self,
        job_id: str,
        payload: JobCompleteRequest,
        actor: ActorContext,
    ) -> JobRecord:
        with self._repo.atomic():
            job = get_authorized_job(self._repo, job_id, actor)

            if job.status == JobStatus.COMPLETED:
                raise ConflictError("Job has already been completed", code="JOB_ALREADY_COMPLETED")
            if job.status == JobStatus.CANCELLED:
                raise ConflictError("Cancelled job cannot be completed", code="JOB_CANCELLED")
            if job.status != JobStatus.IN_PROGRESS:
                raise ConflictError("Job must be started before completion", code="JOB_NOT_STARTED")

            if payload.farmer_confirmed is not None and not self._config.enable_farmer_confirmation:
                raise FeatureDisabledError(
                    "Farmer completion confirmation is not approved for this environment"
                )
            if payload.evidence_refs and not self._config.enable_evidence_refs:
                raise FeatureDisabledError(
                    "Operational evidence capture is not approved for this environment"
                )

            completed_area = validate_finite_number(
                payload.completed_area,
                "completed_area",
                allow_zero=False,
            )
            completed_at = normalize_utc(payload.completed_at)
            if job.started_at is not None and completed_at < normalize_utc(job.started_at):
                raise DomainValidationError("completed_at cannot be earlier than started_at")

            end_reading_value: Optional[float] = payload.end_hour_meter
            if end_reading_value is None and job.end_hour_meter is not None:
                end_reading_value = job.end_hour_meter

            if job.machine.hour_meter_required and end_reading_value is None:
                raise DomainValidationError(
                    "end_hour_meter is required to complete this job",
                    code="HOUR_METER_REQUIRED",
                )

            if payload.end_hour_meter is not None:
                validated_end = self._hour_meter.validate_reading_for_job(
                    job,
                    HourMeterReadingType.END,
                    payload.end_hour_meter,
                )
                end_record = self._hour_meter.build_record(
                    job=job,
                    actor=actor,
                    reading_type=HourMeterReadingType.END,
                    reading_value=validated_end,
                    recorded_at=completed_at,
                    notes=payload.notes,
                )
                self._repo.add_hour_meter_record(end_record)
                job.hour_meter_records.append(end_record)
                job.end_hour_meter = validated_end

            if job.start_hour_meter is not None and job.end_hour_meter is not None:
                if job.end_hour_meter < job.start_hour_meter:
                    raise DomainValidationError(
                        "end_hour_meter cannot be less than start_hour_meter",
                        code="INVALID_HOUR_METER",
                    )
                job.elapsed_hours = round(job.end_hour_meter - job.start_hour_meter, 2)

            job.status = JobStatus.COMPLETED
            job.completed_at = completed_at
            job.completed_area = completed_area
            job.area_unit = payload.area_unit or job.field.area_unit
            if payload.machine_condition is not None:
                job.machine_condition_end = payload.machine_condition
            if payload.farmer_confirmed is not None:
                job.farmer_confirmed = payload.farmer_confirmed
                job.farmer_confirmation_note = payload.farmer_confirmation_note
            if payload.evidence_refs:
                job.evidence_refs = list(payload.evidence_refs)
            if payload.notes:
                job.notes = payload.notes

            return self._repo.save_job(job)

    def complete_field_job(
        self,
        job_id: str,
        payload: FieldJobCompleteRequest,
        actor: ActorContext,
    ) -> FieldJobCompleteResponse:
        """Sprint 2 Task 1 completion with Decimal precision & STUCK_IN_SOIL exclusion."""
        with self._repo.atomic():
            job = get_authorized_job(self._repo, job_id, actor)

            if job.status == JobStatus.COMPLETED:
                raise ConflictError("Job has already been completed", code="JOB_ALREADY_COMPLETED")
            if job.status == JobStatus.CANCELLED:
                raise ConflictError("Cancelled job cannot be completed", code="JOB_CANCELLED")
            if job.status != JobStatus.IN_PROGRESS:
                raise ConflictError("Job must be in progress before completion", code="JOB_NOT_STARTED")

            if not payload.completed_area_acres.is_finite() or payload.completed_area_acres <= Decimal("0"):
                raise DomainValidationError("completed_area_acres must be greater than zero")
            area_dec = payload.completed_area_acres.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            completed_at = normalize_utc(payload.completed_at)
            if job.started_at is not None and completed_at < normalize_utc(job.started_at):
                raise DomainValidationError("completed_at cannot be earlier than started_at")

            # Resolve start and end hour-meter readings in Decimal
            start_dec: Optional[Decimal] = None
            if payload.start_hour_meter is not None:
                if not payload.start_hour_meter.is_finite() or payload.start_hour_meter < Decimal("0"):
                    raise DomainValidationError("start_hour_meter must be non-negative")
                start_dec = payload.start_hour_meter.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            elif job.start_hour_meter is not None:
                start_dec = Decimal(str(job.start_hour_meter)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            end_dec: Optional[Decimal] = None
            if payload.end_hour_meter is not None:
                if not payload.end_hour_meter.is_finite() or payload.end_hour_meter < Decimal("0"):
                    raise DomainValidationError("end_hour_meter must be non-negative")
                end_dec = payload.end_hour_meter.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            elif job.end_hour_meter is not None:
                end_dec = Decimal(str(job.end_hour_meter)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            if job.machine.hour_meter_required and (start_dec is None or end_dec is None):
                raise DomainValidationError(
                    "start_hour_meter and end_hour_meter are required for this machine",
                    code="HOUR_METER_REQUIRED",
                )

            if start_dec is not None and end_dec is not None and end_dec < start_dec:
                raise DomainValidationError(
                    "end_hour_meter cannot be less than start_hour_meter",
                    code="INVALID_HOUR_METER",
                )

            # Compute raw hours from hour-meter delta or elapsed timestamps
            if start_dec is not None and end_dec is not None:
                raw_hours = (end_dec - start_dec).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            elif job.started_at is not None:
                elapsed_seconds = Decimal(
                    str((completed_at - normalize_utc(job.started_at)).total_seconds())
                )
                raw_hours = (elapsed_seconds / Decimal("3600")).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
            else:
                raw_hours = Decimal("0.00")

            pause_minutes = payload.pause_minutes
            pause_reason = payload.pause_reason.strip().upper() if payload.pause_reason else None
            pause_hours = Decimal(pause_minutes) / Decimal("60")
            if pause_minutes > 0 and pause_hours > raw_hours:
                raise DomainValidationError(
                    "pause_minutes cannot exceed raw job duration",
                    code="INVALID_PAUSE_DURATION",
                )

            stuck_in_soil_minutes = pause_minutes if pause_reason == "STUCK_IN_SOIL" else 0
            excluded_hours = Decimal(stuck_in_soil_minutes) / Decimal("60")
            billable_hours = max(
                Decimal("0.00"),
                (raw_hours - excluded_hours).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            )

            # Persist readings & completion state
            if payload.start_hour_meter is not None and job.start_hour_meter is None:
                start_rec = self._hour_meter.build_record(
                    job=job,
                    actor=actor,
                    reading_type=HourMeterReadingType.START,
                    reading_value=float(start_dec),
                    recorded_at=normalize_utc(job.started_at) if job.started_at else completed_at,
                )
                self._repo.add_hour_meter_record(start_rec)
                job.hour_meter_records.append(start_rec)
                job.start_hour_meter = float(start_dec)

            if payload.end_hour_meter is not None:
                end_rec = self._hour_meter.build_record(
                    job=job,
                    actor=actor,
                    reading_type=HourMeterReadingType.END,
                    reading_value=float(end_dec),
                    recorded_at=completed_at,
                    notes=payload.notes,
                )
                self._repo.add_hour_meter_record(end_rec)
                job.hour_meter_records.append(end_rec)
                job.end_hour_meter = float(end_dec)

            job.status = JobStatus.COMPLETED
            job.completed_at = completed_at
            job.completed_area = float(area_dec)
            job.area_unit = "acre"
            job.elapsed_hours = float(billable_hours)
            if payload.farmer_confirmed is not None:
                job.farmer_confirmed = payload.farmer_confirmed
            if payload.evidence_ref:
                job.evidence_refs = [payload.evidence_ref.strip()]
            if payload.notes:
                job.notes = payload.notes

            self._repo.save_job(job)
            handoff_status = "COMPLETED" if payload.farmer_confirmed else "PENDING_SIGN_OFF"

            return FieldJobCompleteResponse(
                job_id=job.id,
                booking_id=job.booking_id,
                assignment_id=job.assignment_id,
                status=handoff_status,
                completed_at=completed_at,
                completed_area_acres=area_dec,
                start_hour_meter=start_dec,
                end_hour_meter=end_dec,
                raw_hours=raw_hours,
                pause_reason=pause_reason,
                pause_minutes=pause_minutes,
                stuck_in_soil_minutes=stuck_in_soil_minutes,
                billable_hours=billable_hours,
                evidence_ref=payload.evidence_ref.strip() if payload.evidence_ref else None,
                farmer_confirmed=bool(payload.farmer_confirmed),
                notes=payload.notes,
            )
