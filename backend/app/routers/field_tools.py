"""FastAPI router for C3 – Field Operations & Tools (`/api/v1`)."""

from __future__ import annotations

import os
from functools import lru_cache
from typing import Callable, Optional, TypeVar

from fastapi import APIRouter, Depends, FastAPI, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.services.field_tools.exceptions import FieldToolsError, UnauthorizedError
from app.services.field_tools.fuel_log import FuelLogService
from app.services.field_tools.hour_meter import HourMeterService
from app.services.field_tools.job_execution import JobExecutionService
from app.services.field_tools.repository import FieldToolsRepository, InMemoryFieldToolsRepository
from app.services.field_tools.schemas import (
    ActorContext,
    FieldToolsConfig,
    FuelLogCreateRequest,
    HourMeterCreateRequest,
    JobCompleteRequest,
    JobStartRequest,
    JobStatus,
    ToolCheckoutRequest,
    ToolReturnRequest,
    ToolStatus,
    make_error,
    make_success,
)
from app.services.field_tools.tool_tracking import ToolTrackingService


T = TypeVar("T")

router = APIRouter(tags=["Field Operations & Tools"])


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@lru_cache(maxsize=1)
def get_default_repository() -> InMemoryFieldToolsRepository:
    return InMemoryFieldToolsRepository(seed_defaults=True)


def get_repository() -> FieldToolsRepository:
    """Dependency hook; swap with SQLAlchemy repository once shared DB models are approved."""
    return get_default_repository()


def get_field_tools_config() -> FieldToolsConfig:
    return FieldToolsConfig(
        enable_fuel_logs=_env_bool("FIELD_TOOLS_ENABLE_FUEL_LOGS", False),
        enable_farmer_confirmation=_env_bool("FIELD_TOOLS_ENABLE_FARMER_CONFIRMATION", False),
        enable_evidence_refs=_env_bool("FIELD_TOOLS_ENABLE_EVIDENCE_REFS", False),
    )


def get_current_actor(
    x_mock_user_id: Optional[str] = Header(default=None, alias="X-Mock-User-Id"),
    x_mock_role: Optional[str] = Header(default=None, alias="X-Mock-Role"),
    x_mock_operator_id: Optional[str] = Header(default=None, alias="X-Mock-Operator-Id"),
) -> ActorContext:
    """Auth dependency placeholder until C4 `backend/app/auth.py` is integrated.

    Mock headers are accepted ONLY when `FIELD_TOOLS_ALLOW_MOCK_AUTH=true`.
    """
    if _env_bool("FIELD_TOOLS_ALLOW_MOCK_AUTH", False) and x_mock_user_id and x_mock_role:
        return ActorContext(
            user_id=x_mock_user_id,
            role=x_mock_role.strip().lower(),
            operator_id=x_mock_operator_id,
        )
    raise UnauthorizedError("Authentication required")


def _execute(fn: Callable[[], T], *, success_message: str, status_code: int = 200) -> JSONResponse:
    try:
        result = fn()
        return JSONResponse(
            status_code=status_code,
            content=make_success(jsonable_encoder(result), message=success_message),
        )
    except FieldToolsError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content=make_error(exc.code, exc.message),
        )


def register_field_tools_exception_handlers(app: FastAPI) -> None:
    """Optional helper to format FastAPI validation and C3 domain errors consistently."""

    @app.exception_handler(FieldToolsError)
    async def _field_tools_error_handler(_request: Request, exc: FieldToolsError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=make_error(exc.code, exc.message),
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        first_err = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(part) for part in first_err.get("loc", []))
        msg = first_err.get("msg", "Invalid input")
        detail = f"{loc}: {msg}" if loc else msg
        return JSONResponse(
            status_code=422,
            content=make_error("VALIDATION_ERROR", detail),
        )


def _job_service(repo: FieldToolsRepository, config: FieldToolsConfig) -> JobExecutionService:
    return JobExecutionService(repo=repo, hour_meter_service=HourMeterService(repo), config=config)


@router.get("/operator/jobs")
def list_operator_jobs(
    operator_id: Optional[str] = Query(default=None),
    status: Optional[JobStatus] = Query(default=None),
    date: Optional[str] = Query(default=None),
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: _job_service(repo, config).list_operator_jobs(
            actor,
            operator_id=operator_id,
            status=status,
            scheduled_date=date,
        ),
        success_message="Assigned jobs retrieved",
    )


@router.post("/jobs/{job_id}/start")
def start_job(
    job_id: str,
    payload: JobStartRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: _job_service(repo, config).start_job(job_id, payload, actor),
        success_message="Job started",
    )


@router.post("/jobs/{job_id}/complete")
def complete_job(
    job_id: str,
    payload: JobCompleteRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: _job_service(repo, config).complete_job(job_id, payload, actor),
        success_message="Job completed",
    )


@router.post("/jobs/{job_id}/hour-meter")
def record_hour_meter(
    job_id: str,
    payload: HourMeterCreateRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: HourMeterService(repo).record_reading(job_id, payload, actor),
        success_message="Hour-meter reading recorded",
        status_code=201,
    )


@router.post("/jobs/{job_id}/fuel-logs")
def record_fuel_log(
    job_id: str,
    payload: FuelLogCreateRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: FuelLogService(repo, config).record_fuel_log(job_id, payload, actor),
        success_message="Fuel log recorded",
        status_code=201,
    )


@router.get("/tools")
def list_tools(
    status: Optional[ToolStatus] = Query(default=None),
    category: Optional[str] = Query(default=None),
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).list_tools(actor, status=status, category=category),
        success_message="Tools retrieved",
    )


@router.post("/tools/{tool_id}/checkout")
def checkout_tool(
    tool_id: str,
    payload: ToolCheckoutRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).checkout_tool(tool_id, payload, actor),
        success_message="Tool checked out",
        status_code=201,
    )


@router.post("/tools/{tool_id}/return")
def return_tool(
    tool_id: str,
    payload: ToolReturnRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).return_tool(tool_id, payload, actor),
        success_message="Tool returned",
    )
