"""C3-scoped SQLAlchemy ORM staging models.

Shared `backend/app/models.py` already defines `User`, `Village`, `Farmer`,
`Field`, `Machine`, `Operator`, `Booking`, `Assignment`, and `Job`.
These C3-owned ORM models provide persistence for `HourMeterRecord`, `FuelLog`,
`Tool`, `ToolTransaction`, and extra execution metadata (`JobExecutionMeta`)
without modifying shared `backend/app/models.py` prior to team-lead Alembic
coordination.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class JobExecutionMetaORM(Base):
    """Stores C3-specific job lifecycle state not yet present on shared `jobs`."""

    __tablename__ = "c3_job_execution_meta"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("jobs.id"), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), default="assigned", nullable=False, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    area_unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    machine_condition_start: Mapped[str | None] = mapped_column(String(32), nullable=True)
    machine_condition_end: Mapped[str | None] = mapped_column(String(32), nullable=True)
    farmer_confirmation_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    evidence_refs_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class HourMeterRecordORM(Base):
    __tablename__ = "c3_hour_meter_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("jobs.id"), nullable=False, index=True)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id"), nullable=False, index=True)
    recorded_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    reading_type: Mapped[str] = mapped_column(String(16), nullable=False)
    reading_value: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class FuelLogORM(Base):
    __tablename__ = "c3_fuel_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("jobs.id"), nullable=True, index=True)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id"), nullable=False, index=True)
    recorded_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    liters: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    hour_meter_at_refuel: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    cost_inr: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class ToolORM(Base):
    __tablename__ = "c3_tools"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tool_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), default="available", nullable=False, index=True)
    current_condition: Mapped[str] = mapped_column(String(32), default="good", nullable=False)
    checked_out_by_operator_id: Mapped[int | None] = mapped_column(
        ForeignKey("operators.id"), nullable=True
    )
    checked_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active_job_id: Mapped[int | None] = mapped_column(ForeignKey("jobs.id"), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class ToolTransactionORM(Base):
    __tablename__ = "c3_tool_transactions"
    __table_args__ = (
        Index(
            "uq_c3_open_tool_checkout",
            "tool_id",
            unique=True,
            sqlite_where=text("status = 'open'"),
            postgresql_where=text("status = 'open'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tool_id: Mapped[int] = mapped_column(ForeignKey("c3_tools.id"), nullable=False, index=True)
    operator_id: Mapped[int] = mapped_column(ForeignKey("operators.id"), nullable=False, index=True)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("jobs.id"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False, index=True)
    checked_out_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    condition_on_checkout: Mapped[str] = mapped_column(String(32), nullable=False)
    condition_on_return: Mapped[str | None] = mapped_column(String(32), nullable=True)
    checkout_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    return_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
