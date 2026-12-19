"""Shared Pydantic v2 schemas and API response envelopes for Dharti MVP."""

from datetime import datetime
from decimal import Decimal
from typing import Any, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from app.models import PaymentMethod, RateUnit, ServiceType, UserRole

T = TypeVar("T")


class ErrorDetail(BaseModel):
    code: str
    message: str


class APIResponse(BaseModel, Generic[T]):
    success: bool = True
    data: T | None = None
    message: str = "Operation completed"


class APIErrorResponse(BaseModel):
    success: bool = False
    error: ErrorDetail


class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: str
    phone: str | None = None
    role: UserRole
    is_active: bool


class AuthTokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: UserOut


class RateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    service_type: ServiceType
    unit_type: RateUnit
    unit_rate: Decimal
    is_provisional: bool
    is_active: bool
    effective_from: datetime


class RateCreateOrUpdate(BaseModel):
    service_type: ServiceType
    unit_type: RateUnit
    unit_rate: Decimal = Field(gt=Decimal("0"))
    is_provisional: bool = True


class ChargeCalculationOut(BaseModel):
    booking_id: int
    job_id: int | None
    service_type: ServiceType
    unit_type: RateUnit
    quantity: Decimal
    unit_rate: Decimal
    calculated_charge: Decimal
    is_provisional_rate: bool


class PaymentCreate(BaseModel):
    booking_id: int = Field(gt=0)
    job_id: int | None = Field(default=None, gt=0)
    amount: Decimal = Field(gt=Decimal("0"))
    payment_method: PaymentMethod
    idempotency_key: str = Field(min_length=4, max_length=100)
    reference_note: str | None = Field(default=None, max_length=255)


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    farmer_id: int
    booking_id: int
    job_id: int | None
    amount: Decimal
    payment_method: PaymentMethod
    idempotency_key: str
    reference_note: str | None
    recorded_by: int
    created_at: datetime


class VillageDuesOut(BaseModel):
    village_id: int
    village_name: str
    total_billed: Decimal
    total_paid: Decimal
    outstanding_dues: Decimal


class MachineSummaryOut(BaseModel):
    machine_id: int
    machine_code: str
    machine_name: str
    service_type: ServiceType
    jobs_completed: int
    total_revenue: Decimal
    total_fuel_cost: Decimal


class FinanceSummaryOut(BaseModel):
    total_billed: Decimal
    total_collected: Decimal
    outstanding_dues: Decimal
    total_fuel_cost: Decimal
    payment_count: int
    by_method: dict[str, Decimal]
    by_village: list[VillageDuesOut]
    by_machine: list[MachineSummaryOut]


class TransactionItemOut(BaseModel):
    payment_id: int
    booking_id: int
    job_id: int | None
    farmer_id: int
    farmer_name: str
    village_name: str
    service_type: ServiceType
    amount: Decimal
    payment_method: PaymentMethod
    reference_note: str | None
    created_at: datetime


def ok(data: Any = None, message: str = "Operation completed") -> dict[str, Any]:
    """Return canonical success envelope."""
    return {"success": True, "data": data, "message": message}
