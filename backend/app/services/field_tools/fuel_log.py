"""Conditional fuel usage logging service for C3."""

from __future__ import annotations

from typing import Optional

from .exceptions import ConflictError, FeatureDisabledError
from .repository import FieldToolsRepository
from .schemas import ActorContext, FieldToolsConfig, FuelLogCreateRequest, FuelLogRecord, JobStatus
from .validators import get_authorized_job, normalize_utc, validate_finite_number


class FuelLogService:
    """Records fuel usage for assigned jobs when explicitly approved via config."""

    def __init__(
        self,
        repo: FieldToolsRepository,
        config: Optional[FieldToolsConfig] = None,
    ) -> None:
        self._repo = repo
        self._config = config or FieldToolsConfig()

    def record_fuel_log(
        self,
        job_id: str,
        payload: FuelLogCreateRequest,
        actor: ActorContext,
    ) -> FuelLogRecord:
        if not self._config.enable_fuel_logs:
            raise FeatureDisabledError("Fuel usage recording is not enabled pending approval")

        with self._repo.atomic():
            job = get_authorized_job(self._repo, job_id, actor)
            if job.status == JobStatus.CANCELLED:
                raise ConflictError("Cannot log fuel on a cancelled job", code="JOB_CANCELLED")

            liters = validate_finite_number(payload.liters, "liters", allow_zero=False)
            hour_meter = (
                validate_finite_number(payload.hour_meter_at_refuel, "hour_meter_at_refuel", allow_zero=True)
                if payload.hour_meter_at_refuel is not None
                else None
            )

            record = FuelLogRecord(
                id=self._repo.new_id("fuel"),
                job_id=job.id,
                machine_id=job.machine.id,
                recorded_by_user_id=actor.user_id,
                liters=liters,
                hour_meter_at_refuel=hour_meter,
                logged_at=normalize_utc(payload.logged_at),
                notes=payload.notes,
            )
            return self._repo.add_fuel_log_record(record)
