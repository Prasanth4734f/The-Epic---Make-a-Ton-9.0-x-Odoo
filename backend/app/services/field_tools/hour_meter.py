"""Hour-meter validation and recording service for C3."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from .exceptions import ConflictError, DomainValidationError
from .repository import FieldToolsRepository
from .schemas import (
    ActorContext,
    HourMeterCreateRequest,
    HourMeterReadingType,
    HourMeterRecord,
    JobRecord,
    JobStatus,
)
from .validators import get_authorized_job, normalize_utc, validate_finite_number


class HourMeterService:
    """Validates and persists machine hour-meter readings for assigned jobs."""

    def __init__(self, repo: FieldToolsRepository) -> None:
        self._repo = repo

    def validate_reading_for_job(
        self,
        job: JobRecord,
        reading_type: HourMeterReadingType,
        reading_value: float,
    ) -> float:
        value = validate_finite_number(reading_value, "reading_value", allow_zero=True)

        if job.machine.last_hour_meter is not None and value < job.machine.last_hour_meter:
            raise DomainValidationError(
                f"reading_value ({value}) cannot be less than machine's last recorded reading ({job.machine.last_hour_meter})",
                code="INVALID_HOUR_METER",
            )

        if reading_type == HourMeterReadingType.START and job.start_hour_meter is not None:
            raise ConflictError("Start hour-meter reading already recorded", code="DUPLICATE_START_READING")

        if reading_type in (HourMeterReadingType.INTERIM, HourMeterReadingType.END):
            latest = self._latest_reading_value(job)
            if latest is not None and value < latest:
                raise DomainValidationError(
                    f"reading_value ({value}) cannot be less than prior reading ({latest})",
                    code="INVALID_HOUR_METER",
                )

        return value

    def build_record(
        self,
        *,
        job: JobRecord,
        actor: ActorContext,
        reading_type: HourMeterReadingType,
        reading_value: float,
        recorded_at: Optional[datetime] = None,
        notes: Optional[str] = None,
    ) -> HourMeterRecord:
        return HourMeterRecord(
            id=self._repo.new_id("hm"),
            job_id=job.id,
            machine_id=job.machine.id,
            recorded_by_user_id=actor.user_id,
            reading_type=reading_type,
            reading_value=round(reading_value, 2),
            recorded_at=normalize_utc(recorded_at),
            notes=notes,
        )

    def record_reading(
        self,
        job_id: str,
        payload: HourMeterCreateRequest,
        actor: ActorContext,
    ) -> HourMeterRecord:
        with self._repo.atomic():
            job = get_authorized_job(self._repo, job_id, actor)

            if job.status in (JobStatus.COMPLETED, JobStatus.CANCELLED):
                raise ConflictError(
                    f"Cannot record hour-meter for job in '{job.status.value}' status",
                    code="INVALID_JOB_STATE",
                )

            value = self.validate_reading_for_job(job, payload.reading_type, payload.reading_value)
            record = self.build_record(
                job=job,
                actor=actor,
                reading_type=payload.reading_type,
                reading_value=value,
                recorded_at=payload.recorded_at,
                notes=payload.notes,
            )

            self._repo.add_hour_meter_record(record)
            if payload.reading_type == HourMeterReadingType.START:
                job.start_hour_meter = value
            elif payload.reading_type == HourMeterReadingType.END:
                job.end_hour_meter = value
                if job.start_hour_meter is not None:
                    job.elapsed_hours = round(value - job.start_hour_meter, 2)
            self._repo.save_job(job)
            return record

    @staticmethod
    def _latest_reading_value(job: JobRecord) -> Optional[float]:
        values: list[float] = []
        if job.start_hour_meter is not None:
            values.append(job.start_hour_meter)
        values.extend(r.reading_value for r in job.hour_meter_records)
        return max(values) if values else None
