"""FastAPI router for C3 – Field Operations & Tools (`/api/v1`)."""

from __future__ import annotations

import os
from decimal import Decimal
from functools import lru_cache
from typing import Callable, Generator, Optional, TypeVar

from fastapi import APIRouter, Cookie, Depends, FastAPI, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine, get_db
from app.models import Operator
from app.services.field_tools.exceptions import FieldToolsError, UnauthorizedError
from app.services.field_tools.fuel_log import FuelLogService
from app.services.field_tools.hour_meter import HourMeterService
from app.services.field_tools.job_execution import JobExecutionService
from app.services.field_tools.orm_models import (  # noqa: F401
    FuelLogORM,
    HourMeterRecordORM,
    JobExecutionMetaORM,
    ToolORM,
    ToolTransactionORM,
)
from app.services.field_tools.repository import FieldToolsRepository, InMemoryFieldToolsRepository
from app.services.field_tools.sqlalchemy_repository import SQLAlchemyFieldToolsRepository
from app.services.field_tools.schemas import (
    ActorContext,
    FieldFuelCreateRequest,
    FieldJobCompleteRequest,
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


@lru_cache(maxsize=1)
def _ensure_c3_tables_once() -> None:
    from app.db import Base

    Base.metadata.create_all(bind=engine)


def get_repository(db: Session = Depends(get_db)) -> Generator[FieldToolsRepository, None, None]:
    """Use SQLAlchemy persistence when enabled or when C4 `app.auth` is integrated."""
    use_sql = _env_bool("FIELD_TOOLS_USE_SQLALCHEMY", False)
    if not use_sql:
        try:
            import app.auth  # noqa: F401

            use_sql = True
        except ImportError:
            use_sql = False

    if use_sql:
        _ensure_c3_tables_once()
        yield SQLAlchemyFieldToolsRepository(db)
    else:
        yield get_default_repository()


def get_field_tools_config() -> FieldToolsConfig:
    return FieldToolsConfig(
        enable_fuel_logs=_env_bool("FIELD_TOOLS_ENABLE_FUEL_LOGS", True),
        enable_farmer_confirmation=_env_bool("FIELD_TOOLS_ENABLE_FARMER_CONFIRMATION", True),
        enable_evidence_refs=_env_bool("FIELD_TOOLS_ENABLE_EVIDENCE_REFS", False),
    )


def get_current_actor(
    authorization: Optional[str] = Header(default=None),
    cookie_token: Optional[str] = Cookie(default=None, alias="dharti_access_token"),
    x_mock_user_id: Optional[str] = Header(default=None, alias="X-Mock-User-Id"),
    x_mock_role: Optional[str] = Header(default=None, alias="X-Mock-Role"),
    x_mock_operator_id: Optional[str] = Header(default=None, alias="X-Mock-Operator-Id"),
    db: Session = Depends(get_db),
) -> ActorContext:
    """Resolve authenticated actor from C4 `app.auth` when present, or mock headers in dev."""
    try:
        from app.auth import get_current_user  # type: ignore[import-not-found]
    except ImportError:
        get_current_user = None

    if get_current_user is not None:
        token: Optional[str] = None
        if authorization and authorization.lower().startswith("bearer "):
            token = authorization.split(" ", 1)[1].strip()
        elif cookie_token:
            token = cookie_token

        if token:
            user = get_current_user(token=token, db=db)
            op = db.scalar(select(Operator).where(Operator.user_id == user.id))
            return ActorContext(
                user_id=str(user.id),
                role=user.role.value.lower(),
                operator_id=str(op.id) if op is not None else None,
                name=user.full_name,
            )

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
            content=make_success(
                jsonable_encoder(result, custom_encoder={Decimal: str}),
                message=success_message,
            ),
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


@router.get("/bookings/{booking_id}/job-log")
def get_booking_job_log(
    booking_id: str,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: _job_service(repo, config).get_job_log_for_booking(booking_id, actor),
        success_message="Job log status retrieved",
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


@router.post("/field/jobs/{job_id}/complete")
def complete_field_job(
    job_id: str,
    payload: FieldJobCompleteRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: _job_service(repo, config).complete_field_job(job_id, payload, actor),
        success_message="Field job completed",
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


@router.post("/field/fuel")
def record_field_fuel(
    payload: FieldFuelCreateRequest,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
    config: FieldToolsConfig = Depends(get_field_tools_config),
) -> JSONResponse:
    return _execute(
        lambda: FuelLogService(repo, config).record_field_fuel(payload, actor),
        success_message="Diesel fill recorded",
        status_code=201,
    )


@router.get("/machines")
def list_machines(
    category: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).list_machines(actor, category=category, status=status),
        success_message="Machines retrieved",
    )


@router.get("/machines/{machine_id}")
def get_machine(
    machine_id: str,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).get_machine(machine_id, actor),
        success_message="Machine retrieved",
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


@router.get("/tools/{tool_id}")
def get_tool(
    tool_id: str,
    actor: ActorContext = Depends(get_current_actor),
    repo: FieldToolsRepository = Depends(get_repository),
) -> JSONResponse:
    return _execute(
        lambda: ToolTrackingService(repo).get_tool(tool_id, actor),
        success_message="Tool retrieved",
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
