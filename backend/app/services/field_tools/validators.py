"""Shared validation and authorization helpers for C3 services."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Optional

from .exceptions import DomainValidationError, ForbiddenError, NotFoundError
from .repository import FieldToolsRepository
from .schemas import ActorContext, JobRecord


OPERATOR_EXECUTION_ROLES = {"operator", "supervisor", "admin"}
FUEL_LOG_ROLES = {"operator", "dispatcher", "owner", "supervisor", "admin"}
READ_DASHBOARD_ROLES = {"operator", "supervisor", "dispatcher", "owner", "admin"}
TOOL_VIEW_ROLES = {"operator", "supervisor", "dispatcher", "owner", "farmer", "admin"}
TOOL_CHECKOUT_ROLES = {"operator", "supervisor", "admin"}


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def normalize_utc(value: Optional[datetime]) -> datetime:
    if value is None:
        return utc_now()
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def validate_finite_number(value: float, field_name: str, *, allow_zero: bool = True) -> float:
    if not math.isfinite(value):
        raise DomainValidationError(f"{field_name} must be a finite number")
    if allow_zero:
        if value < 0:
            raise DomainValidationError(f"{field_name} cannot be negative")
    else:
        if value <= 0:
            raise DomainValidationError(f"{field_name} must be greater than zero")
    return round(value, 2)


def get_authorized_job(
    repo: FieldToolsRepository,
    job_id: str,
    actor: ActorContext,
) -> JobRecord:
    if actor.role not in OPERATOR_EXECUTION_ROLES:
        raise ForbiddenError("Role is not permitted to perform job operations")

    job = repo.get_job(job_id)
    if job is None:
        raise NotFoundError(f"Job '{job_id}' not found", code="JOB_NOT_FOUND")

    if actor.role == "operator":
        if not actor.operator_id or job.operator_id != actor.operator_id:
            raise ForbiddenError("Job is not assigned to the current operator", code="JOB_NOT_ASSIGNED")

    return job
