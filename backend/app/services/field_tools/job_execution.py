"""Job execution service for C3 Field Operations & Tools."""

from __future__ import annotations

from typing import Optional

from .exceptions import ConflictError, DomainValidationError, FeatureDisabledError, ForbiddenError
from .hour_meter import HourMeterService
from .repository import FieldToolsRepository
from .schemas import (
    ActorContext,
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
