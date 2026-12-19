"""Conditional fuel usage logging service for C3."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .exceptions import (
    ConflictError,
    DomainValidationError,
    FeatureDisabledError,
    ForbiddenError,
    NotFoundError,
)
from .repository import FieldToolsRepository
from .schemas import (
    ActorContext,
    FieldFuelCreateRequest,
    FieldFuelResponse,
    FieldToolsConfig,
    FuelLogCreateRequest,
    FuelLogRecord,
    JobStatus,
)
from .validators import FUEL_LOG_ROLES, get_authorized_job, normalize_utc, validate_finite_number


class FuelLogService:
    """Records fuel usage for assigned jobs and machine-level diesel attribution."""

    def __init__(
        self,
        repo: FieldToolsRepository,
        config: Optional[FieldToolsConfig] = None,
    ) -> None:
        self._repo = repo
        self._config = config or FieldToolsConfig()

    def record_field_fuel(
        self,
        payload: FieldFuelCreateRequest,
        actor: ActorContext,
    ) -> FieldFuelResponse:
        """Sprint 2 Task 2: Diesel/fuel attribution with positive-quantity and meter continuity."""
        if actor.role not in FUEL_LOG_ROLES:
            raise ForbiddenError("Role is not permitted to record fuel logs")

        if not payload.liters_filled.is_finite() or payload.liters_filled <= Decimal("0"):
            raise DomainValidationError("liters_filled must be greater than zero")
        liters_dec = payload.liters_filled.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        if not payload.hour_meter_reading.is_finite() or payload.hour_meter_reading < Decimal("0"):
            raise DomainValidationError(
                "hour_meter_reading cannot be negative",
                code="INVALID_METER_READING",
            )
        meter_dec = payload.hour_meter_reading.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        cost_dec: Optional[Decimal] = None
        if payload.cost_inr is not None:
            if not payload.cost_inr.is_finite() or payload.cost_inr < Decimal("0"):
                raise DomainValidationError("cost_inr cannot be negative")
            cost_dec = payload.cost_inr.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        with self._repo.atomic():
            machine = self._repo.get_machine(payload.machine_id)
            if machine is None:
                raise NotFoundError(
                    f"Machine '{payload.machine_id}' not found",
                    code="MACHINE_NOT_FOUND",
                )

            if payload.job_id is not None:
                job = self._repo.get_job(payload.job_id)
                if job is None:
                    raise NotFoundError(
                        f"Job '{payload.job_id}' not found",
                        code="JOB_NOT_FOUND",
                    )
                if actor.role == "operator" and (
                    not actor.operator_id or job.operator_id != actor.operator_id
                ):
                    raise ForbiddenError(
                        "Job is not assigned to the current operator",
                        code="JOB_NOT_ASSIGNED",
                    )
                if job.machine.id != payload.machine_id:
                    raise DomainValidationError(
                        "job_id does not belong to the specified machine_id"
                    )
                if job.status == JobStatus.CANCELLED:
                    raise ConflictError("Cannot log fuel on a cancelled job", code="JOB_CANCELLED")

            latest_meter = self._repo.get_latest_machine_hour_meter(payload.machine_id)
            if latest_meter is not None:
                latest_dec = Decimal(str(latest_meter)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
                if meter_dec < latest_dec:
                    raise DomainValidationError(
                        f"hour_meter_reading ({meter_dec}) cannot be less than previous reading ({latest_dec})",
                        code="INVALID_METER_READING",
                    )

            logged_at = normalize_utc(payload.recorded_at)
            saved = self._repo.add_fuel_log_record(
                FuelLogRecord(
                    id=self._repo.new_id("fuel"),
                    job_id=payload.job_id,
                    machine_id=payload.machine_id,
                    recorded_by_user_id=actor.user_id,
                    liters=float(liters_dec),
                    hour_meter_at_refuel=float(meter_dec),
                    cost_inr=float(cost_dec) if cost_dec is not None else None,
                    logged_at=logged_at,
                    notes=payload.notes,
                )
            )
            return FieldFuelResponse(
                fuel_log_id=saved.id,
                machine_id=saved.machine_id,
                job_id=saved.job_id,
                liters_filled=liters_dec,
                hour_meter_reading=meter_dec,
                cost_inr=cost_dec,
                recorded_at=saved.logged_at,
                recorded_by_user_id=saved.recorded_by_user_id,
                notes=saved.notes,
            )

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
