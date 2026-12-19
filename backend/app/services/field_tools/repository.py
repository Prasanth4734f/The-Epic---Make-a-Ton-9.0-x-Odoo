"""Repository protocol and isolated in-memory mock repository for C3.

When shared `backend/app/db.py` and `backend/app/models.py` are approved and
implemented, an SQLAlchemy repository implementing `FieldToolsRepository` can
replace `InMemoryFieldToolsRepository` without changing service or router logic.
"""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from threading import RLock
from typing import Iterator, Optional, Protocol
from uuid import uuid4

from .catalog import MACHINE_CATALOG_SPECS, TOOL_CATALOG_SPECS
from .schemas import (
    EquipmentCondition,
    FarmerSummary,
    FieldSummary,
    FuelLogRecord,
    HourMeterRecord,
    JobRecord,
    JobStatus,
    MachineCatalogRecord,
    MachineSummary,
    ToolRecord,
    ToolStatus,
    ToolTransactionRecord,
    ToolTransactionStatus,
)


class FieldToolsRepository(Protocol):
    """Data-access contract required by C3 services."""

    @contextmanager
    def atomic(self) -> Iterator[None]: ...

    def list_jobs(
        self,
        operator_id: Optional[str] = None,
        status: Optional[JobStatus] = None,
        scheduled_date: Optional[str] = None,
    ) -> list[JobRecord]: ...

    def get_job(self, job_id: str) -> Optional[JobRecord]: ...

    def get_job_by_booking_id(self, booking_id: str) -> Optional[JobRecord]: ...

    def save_job(self, job: JobRecord) -> JobRecord: ...

    def add_hour_meter_record(self, record: HourMeterRecord) -> HourMeterRecord: ...

    def add_fuel_log_record(self, record: FuelLogRecord) -> FuelLogRecord: ...

    def list_machines(
        self,
        category: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[MachineCatalogRecord]: ...

    def get_machine(self, machine_id: str) -> Optional[MachineCatalogRecord]: ...

    def get_latest_machine_hour_meter(self, machine_id: str) -> Optional[float]: ...

    def list_tools(
        self,
        status: Optional[ToolStatus] = None,
        category: Optional[str] = None,
    ) -> list[ToolRecord]: ...

    def get_tool(self, tool_id: str) -> Optional[ToolRecord]: ...

    def save_tool(self, tool: ToolRecord) -> ToolRecord: ...

    def get_open_tool_transaction(self, tool_id: str) -> Optional[ToolTransactionRecord]: ...

    def create_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord: ...

    def save_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord: ...

    def new_id(self, prefix: str) -> str: ...


class InMemoryFieldToolsRepository:
    """Thread-safe in-memory repository seeded with isolated mock assignments and tools."""

    def __init__(self, seed_defaults: bool = True) -> None:
        self._lock = RLock()
        self._jobs: dict[str, JobRecord] = {}
        self._machines: dict[str, MachineCatalogRecord] = {}
        self._tools: dict[str, ToolRecord] = {}
        self._transactions: dict[str, ToolTransactionRecord] = {}
        self._standalone_fuel_logs: list[FuelLogRecord] = []
        if seed_defaults:
            self._seed_mock_data()

    @contextmanager
    def atomic(self) -> Iterator[None]:
        with self._lock:
            yield

    def new_id(self, prefix: str) -> str:
        return f"{prefix}-{uuid4().hex[:8]}"

    def list_jobs(
        self,
        operator_id: Optional[str] = None,
        status: Optional[JobStatus] = None,
        scheduled_date: Optional[str] = None,
    ) -> list[JobRecord]:
        with self._lock:
            results = []
            for job in self._jobs.values():
                if operator_id is not None and job.operator_id != operator_id:
                    continue
                if status is not None and job.status != status:
                    continue
                if scheduled_date is not None and job.scheduled_date != scheduled_date:
                    continue
                results.append(job.model_copy(deep=True))
            return results

    def get_job(self, job_id: str) -> Optional[JobRecord]:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.model_copy(deep=True) if job else None

    def get_job_by_booking_id(self, booking_id: str) -> Optional[JobRecord]:
        with self._lock:
            for job in self._jobs.values():
                if job.booking_id == booking_id:
                    return job.model_copy(deep=True)
            return None

    def save_job(self, job: JobRecord) -> JobRecord:
        with self._lock:
            stored = job.model_copy(deep=True)
            self._jobs[stored.id] = stored
            return stored.model_copy(deep=True)

    def add_hour_meter_record(self, record: HourMeterRecord) -> HourMeterRecord:
        with self._lock:
            job = self._jobs[record.job_id]
            stored = record.model_copy(deep=True)
            job.hour_meter_records.append(stored)
            return stored.model_copy(deep=True)

    def add_fuel_log_record(self, record: FuelLogRecord) -> FuelLogRecord:
        with self._lock:
            stored = record.model_copy(deep=True)
            if stored.job_id is not None and stored.job_id in self._jobs:
                self._jobs[stored.job_id].fuel_logs.append(stored)
            else:
                self._standalone_fuel_logs.append(stored)
            return stored.model_copy(deep=True)

    def list_machines(
        self,
        category: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[MachineCatalogRecord]:
        with self._lock:
            results = []
            for machine in self._machines.values():
                if category is not None and machine.category.lower() != category.lower():
                    continue
                if status is not None and machine.status.lower() != status.lower():
                    continue
                results.append(machine.model_copy(deep=True))
            return results

    def get_machine(self, machine_id: str) -> Optional[MachineCatalogRecord]:
        with self._lock:
            machine = self._machines.get(machine_id)
            return machine.model_copy(deep=True) if machine else None

    def get_latest_machine_hour_meter(self, machine_id: str) -> Optional[float]:
        with self._lock:
            readings: list[float] = []
            for job in self._jobs.values():
                if job.machine.id != machine_id:
                    continue
                if job.machine.last_hour_meter is not None:
                    readings.append(job.machine.last_hour_meter)
                if job.start_hour_meter is not None:
                    readings.append(job.start_hour_meter)
                if job.end_hour_meter is not None:
                    readings.append(job.end_hour_meter)
                for hm in job.hour_meter_records:
                    readings.append(hm.reading_value)
                for fl in job.fuel_logs:
                    if fl.hour_meter_at_refuel is not None:
                        readings.append(fl.hour_meter_at_refuel)
            for fl in self._standalone_fuel_logs:
                if fl.machine_id == machine_id and fl.hour_meter_at_refuel is not None:
                    readings.append(fl.hour_meter_at_refuel)
            return max(readings) if readings else None

    def list_tools(
        self,
        status: Optional[ToolStatus] = None,
        category: Optional[str] = None,
    ) -> list[ToolRecord]:
        with self._lock:
            results = []
            for tool in self._tools.values():
                if status is not None and tool.status != status:
                    continue
                if category is not None and tool.category.lower() != category.lower():
                    continue
                results.append(tool.model_copy(deep=True))
            return results

    def get_tool(self, tool_id: str) -> Optional[ToolRecord]:
        with self._lock:
            tool = self._tools.get(tool_id)
            return tool.model_copy(deep=True) if tool else None

    def save_tool(self, tool: ToolRecord) -> ToolRecord:
        with self._lock:
            stored = tool.model_copy(deep=True)
            self._tools[stored.id] = stored
            return stored.model_copy(deep=True)

    def get_open_tool_transaction(self, tool_id: str) -> Optional[ToolTransactionRecord]:
        with self._lock:
            for tx in self._transactions.values():
                if tx.tool_id == tool_id and tx.status == ToolTransactionStatus.OPEN:
                    return tx.model_copy(deep=True)
            return None

    def create_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord:
        with self._lock:
            stored = tx.model_copy(deep=True)
            self._transactions[stored.id] = stored
            return stored.model_copy(deep=True)

    def save_tool_transaction(self, tx: ToolTransactionRecord) -> ToolTransactionRecord:
        with self._lock:
            stored = tx.model_copy(deep=True)
            self._transactions[stored.id] = stored
            return stored.model_copy(deep=True)

    def _seed_mock_data(self) -> None:
        now = datetime(2026, 12, 19, 7, 30, tzinfo=timezone.utc)
        jobs = [
            JobRecord(
                id="job-101",
                assignment_id="asg-101",
                booking_id="bkg-101",
                operator_id="op-1",
                service_type="Tractor rotavator",
                scheduled_date="2026-12-19",
                status=JobStatus.ASSIGNED,
                machine=MachineSummary(
                    id="mach-tr-01",
                    name="Mahindra 575 DI #1",
                    machine_type="tractor",
                    registration_no="AP-07-TR-101",
                    hour_meter_required=True,
                    last_hour_meter=1240.0,
                ),
                farmer=FarmerSummary(id="frm-01", name="Ramesh Rao", phone="9000000001"),
                field=FieldSummary(id="fld-01", village_name="Kothapalli", area=4.5, area_unit="acre"),
            ),
            JobRecord(
                id="job-102",
                assignment_id="asg-102",
                booking_id="bkg-102",
                operator_id="op-1",
                service_type="Seed drill",
                scheduled_date="2026-12-19",
                status=JobStatus.ASSIGNED,
                machine=MachineSummary(
                    id="mach-sd-02",
                    name="Seed Drill 9-Tyne #2",
                    machine_type="seed_drill",
                    hour_meter_required=False,
                ),
                farmer=FarmerSummary(id="frm-02", name="Sita Devi", phone="9000000002"),
                field=FieldSummary(id="fld-02", village_name="Madhavaram", area=3.0, area_unit="acre"),
            ),
            JobRecord(
                id="job-103",
                assignment_id="asg-103",
                booking_id="bkg-103",
                operator_id="op-2",
                service_type="Combine harvester",
                scheduled_date="2026-12-19",
                status=JobStatus.ASSIGNED,
                machine=MachineSummary(
                    id="mach-ch-01",
                    name="Combine Harvester #1",
                    machine_type="combine_harvester",
                    hour_meter_required=True,
                    last_hour_meter=615.5,
                ),
                farmer=FarmerSummary(id="frm-03", name="Venkat Reddy", phone="9000000003"),
                field=FieldSummary(id="fld-03", village_name="Nandigama", area=6.0, area_unit="acre"),
            ),
        ]
        for job in jobs:
            self._jobs[job.id] = job

        for spec in MACHINE_CATALOG_SPECS:
            self._machines[spec.id] = MachineCatalogRecord(
                id=spec.id,
                asset_code=spec.asset_code,
                name=spec.name,
                category=spec.category,
                service_type=spec.service_type.value,
                status="available",
                is_active=True,
                hour_meter_required=spec.hour_meter_required,
            )

        for t_spec in TOOL_CATALOG_SPECS:
            self._tools[t_spec.id] = ToolRecord(
                id=t_spec.id,
                tool_code=t_spec.asset_code,
                name=t_spec.name,
                category=t_spec.category,
                status=ToolStatus(t_spec.status),
                current_condition=EquipmentCondition(t_spec.current_condition),
                checked_out_by_operator_id="op-2" if t_spec.status == "checked_out" else None,
                checked_out_at=now if t_spec.status == "checked_out" else None,
                active_job_id="job-103" if t_spec.status == "checked_out" else None,
                notes=t_spec.notes,
            )

        self._transactions["tx-seed-01"] = ToolTransactionRecord(
            id="tx-seed-01",
            tool_id="tool-03",
            operator_id="op-2",
            job_id="job-103",
            status=ToolTransactionStatus.OPEN,
            checked_out_at=now,
            condition_on_checkout=EquipmentCondition.FAIR,
            checkout_notes="Taken for harvester field support",
        )
