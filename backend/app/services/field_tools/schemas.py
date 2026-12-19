"""Pydantic schemas and domain models for C3 Field Operations & Tools.

These schemas are scoped to C3 until shared models/schemas are finalized in
`backend/app/schemas.py` by C4 and the team lead.
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Generic, Optional, TypeVar

from pydantic import BaseModel, ConfigDict, Field


T = TypeVar("T")


class JobStatus(str, Enum):
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class EquipmentCondition(str, Enum):
    GOOD = "good"
    FAIR = "fair"
    DAMAGED = "damaged"


class HourMeterReadingType(str, Enum):
    START = "start"
    INTERIM = "interim"
    END = "end"


class ToolStatus(str, Enum):
    AVAILABLE = "available"
    CHECKED_OUT = "checked_out"
    MAINTENANCE = "maintenance"


class ToolTransactionStatus(str, Enum):
    OPEN = "open"
    RETURNED = "returned"


class ActorContext(BaseModel):
    """Authenticated caller identity injected by C4 auth (or mock dev adapter)."""

    user_id: str
    role: str
    operator_id: Optional[str] = None
    name: Optional[str] = None


class FieldToolsConfig(BaseModel):
    """Feature gates for conditionally approved C3 capabilities."""

    enable_fuel_logs: bool = False
    enable_farmer_confirmation: bool = False
    enable_evidence_refs: bool = False


class ApiErrorDetail(BaseModel):
    code: str
    message: str


class ApiSuccessResponse(BaseModel, Generic[T]):
    success: bool = True
    data: T
    message: str = "Operation completed"


class ApiErrorResponse(BaseModel):
    success: bool = False
    error: ApiErrorDetail


class FarmerSummary(BaseModel):
    id: str
    name: str
    phone: Optional[str] = None


class FieldSummary(BaseModel):
    id: str
    village_name: str
    area: float
    area_unit: str


class MachineSummary(BaseModel):
    id: str
    name: str
    machine_type: str
    registration_no: Optional[str] = None
    hour_meter_required: bool = False
    last_hour_meter: Optional[float] = None


class MachineCatalogRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    asset_code: str
    name: str
    category: str
    service_type: str
    status: str = "available"
    is_active: bool = True
    hour_meter_required: bool = False


class HourMeterRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    job_id: str
    machine_id: str
    recorded_by_user_id: str
    reading_type: HourMeterReadingType
    reading_value: float
    recorded_at: datetime
    notes: Optional[str] = None


class FuelLogRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    job_id: str
    machine_id: str
    recorded_by_user_id: str
    liters: float
    hour_meter_at_refuel: Optional[float] = None
    logged_at: datetime
    notes: Optional[str] = None


class JobRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    assignment_id: str
    booking_id: str
    operator_id: str
    service_type: str
    scheduled_date: str
    status: JobStatus = JobStatus.ASSIGNED
    machine: MachineSummary
    farmer: FarmerSummary
    field: FieldSummary
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    completed_area: Optional[float] = None
    area_unit: Optional[str] = None
    start_hour_meter: Optional[float] = None
    end_hour_meter: Optional[float] = None
    elapsed_hours: Optional[float] = None
    machine_condition_start: Optional[EquipmentCondition] = None
    machine_condition_end: Optional[EquipmentCondition] = None
    farmer_confirmed: Optional[bool] = None
    farmer_confirmation_note: Optional[str] = None
    evidence_refs: list[str] = Field(default_factory=list)
    notes: Optional[str] = None
    hour_meter_records: list[HourMeterRecord] = Field(default_factory=list)
    fuel_logs: list[FuelLogRecord] = Field(default_factory=list)


class JobLogPlaceholder(BaseModel):
    """Read-only Sprint 1 JobLog status contract for farmer booking lookups."""

    booking_id: str
    job_id: Optional[str] = None
    assignment_id: Optional[str] = None
    status: str = "pending"
    message: str = "No field operation started yet"
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    completed_area: Optional[float] = None
    area_unit: Optional[str] = None
    farmer_confirmed: Optional[bool] = None


class JobStartRequest(BaseModel):
    started_at: Optional[datetime] = None
    start_hour_meter: Optional[float] = None
    machine_condition: Optional[EquipmentCondition] = None
    notes: Optional[str] = Field(default=None, max_length=500)


class JobCompleteRequest(BaseModel):
    completed_at: Optional[datetime] = None
    completed_area: float
    area_unit: Optional[str] = Field(default=None, max_length=32)
    end_hour_meter: Optional[float] = None
    machine_condition: Optional[EquipmentCondition] = None
    farmer_confirmed: Optional[bool] = None
    farmer_confirmation_note: Optional[str] = Field(default=None, max_length=500)
    evidence_refs: list[str] = Field(default_factory=list)
    notes: Optional[str] = Field(default=None, max_length=500)


class HourMeterCreateRequest(BaseModel):
    reading_type: HourMeterReadingType
    reading_value: float
    recorded_at: Optional[datetime] = None
    notes: Optional[str] = Field(default=None, max_length=500)


class FuelLogCreateRequest(BaseModel):
    liters: float
    hour_meter_at_refuel: Optional[float] = None
    logged_at: Optional[datetime] = None
    notes: Optional[str] = Field(default=None, max_length=500)


class ToolRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    tool_code: str
    name: str
    category: str
    status: ToolStatus = ToolStatus.AVAILABLE
    current_condition: EquipmentCondition = EquipmentCondition.GOOD
    checked_out_by_operator_id: Optional[str] = None
    checked_out_at: Optional[datetime] = None
    active_job_id: Optional[str] = None
    notes: Optional[str] = None


class ToolTransactionRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    tool_id: str
    operator_id: str
    job_id: Optional[str] = None
    status: ToolTransactionStatus
    checked_out_at: datetime
    returned_at: Optional[datetime] = None
    condition_on_checkout: EquipmentCondition
    condition_on_return: Optional[EquipmentCondition] = None
    checkout_notes: Optional[str] = None
    return_notes: Optional[str] = None


class ToolCheckoutRequest(BaseModel):
    job_id: Optional[str] = None
    condition_on_checkout: EquipmentCondition = EquipmentCondition.GOOD
    notes: Optional[str] = Field(default=None, max_length=500)


class ToolReturnRequest(BaseModel):
    condition_on_return: EquipmentCondition
    notes: Optional[str] = Field(default=None, max_length=500)


class ToolActionResponse(BaseModel):
    tool: ToolRecord
    transaction: ToolTransactionRecord


def make_success(data: Any, message: str = "Operation completed") -> dict[str, Any]:
    return {"success": True, "data": data, "message": message}


def make_error(code: str, message: str) -> dict[str, Any]:
    return {"success": False, "error": {"code": code, "message": message}}
