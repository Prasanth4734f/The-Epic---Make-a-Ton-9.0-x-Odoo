"""Sprint 1 Task 1: Idempotent Machine & Tool catalog seed definitions for C3.

Planning fleet (per REQUIREMENTS.md Section 2):
- 8 tractors (TRACTOR_ROTAVATOR)
- 5 seed drills (SEED_DRILL)
- 2 combine harvesters (COMBINE_HARVESTER)
- 2 straw reapers (STRAW_REAPER)
Plus small agricultural tools (battery sprayers, water pump, maintenance tools).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Machine, ServiceType

from .orm_models import ToolORM


@dataclass(frozen=True)
class MachineCatalogSpec:
    id: str
    asset_code: str
    name: str
    category: str
    service_type: ServiceType
    hour_meter_required: bool


@dataclass(frozen=True)
class ToolCatalogSpec:
    id: str
    asset_code: str
    name: str
    category: str
    status: str = "available"
    current_condition: str = "good"
    notes: str | None = None


def build_machine_catalog_specs() -> list[MachineCatalogSpec]:
    specs: list[MachineCatalogSpec] = []
    for i in range(1, 9):
        specs.append(
            MachineCatalogSpec(
                id=f"mach-tr-{i:02d}",
                asset_code=f"TR-{i:02d}",
                name=f"Tractor Rotavator #{i}",
                category="tractor",
                service_type=ServiceType.TRACTOR_ROTAVATOR,
                hour_meter_required=True,
            )
        )
    for i in range(1, 6):
        specs.append(
            MachineCatalogSpec(
                id=f"mach-sd-{i:02d}",
                asset_code=f"SD-{i:02d}",
                name=f"Seed Drill #{i}",
                category="seed_drill",
                service_type=ServiceType.SEED_DRILL,
                hour_meter_required=False,
            )
        )
    for i in range(1, 3):
        specs.append(
            MachineCatalogSpec(
                id=f"mach-ch-{i:02d}",
                asset_code=f"CH-{i:02d}",
                name=f"Combine Harvester #{i}",
                category="combine_harvester",
                service_type=ServiceType.COMBINE_HARVESTER,
                hour_meter_required=True,
            )
        )
    for i in range(1, 3):
        specs.append(
            MachineCatalogSpec(
                id=f"mach-sr-{i:02d}",
                asset_code=f"SR-{i:02d}",
                name=f"Straw Reaper #{i}",
                category="straw_reaper",
                service_type=ServiceType.STRAW_REAPER,
                hour_meter_required=False,
            )
        )
    return specs


MACHINE_CATALOG_SPECS: list[MachineCatalogSpec] = build_machine_catalog_specs()

TOOL_CATALOG_SPECS: list[ToolCatalogSpec] = [
    ToolCatalogSpec(
        id="tool-01",
        asset_code="ST-SPRAY-01",
        name="Battery Knapsack Sprayer 16L",
        category="sprayer",
        status="available",
        current_condition="good",
    ),
    ToolCatalogSpec(
        id="tool-02",
        asset_code="ST-PUMP-01",
        name="Portable Water Pump 2HP",
        category="water_pump",
        status="available",
        current_condition="good",
    ),
    ToolCatalogSpec(
        id="tool-03",
        asset_code="ST-GREASE-02",
        name="Heavy Duty Grease Gun",
        category="maintenance",
        status="checked_out",
        current_condition="fair",
    ),
    ToolCatalogSpec(
        id="tool-04",
        asset_code="ST-CHAIN-01",
        name="Tow Chain Heavy 5m",
        category="recovery",
        status="maintenance",
        current_condition="damaged",
        notes="Hook inspection pending",
    ),
    ToolCatalogSpec(
        id="tool-05",
        asset_code="ST-SPRAY-02",
        name="Battery Knapsack Sprayer 20L",
        category="sprayer",
        status="available",
        current_condition="good",
    ),
    ToolCatalogSpec(
        id="tool-06",
        asset_code="ST-JACK-01",
        name="Hydraulic Tractor Jack 10T",
        category="maintenance",
        status="available",
        current_condition="good",
    ),
]


def seed_catalog_sqlalchemy(
    db: Session,
    machines: Iterable[MachineCatalogSpec] = MACHINE_CATALOG_SPECS,
    tools: Iterable[ToolCatalogSpec] = TOOL_CATALOG_SPECS,
) -> tuple[list[Machine], list[ToolORM]]:
    """Idempotently seed Machines and Tools keyed by unique asset codes."""
    seeded_machines: list[Machine] = []
    for spec in machines:
        existing = db.scalar(select(Machine).where(Machine.code == spec.asset_code))
        if existing is None:
            existing = Machine(
                code=spec.asset_code,
                name=spec.name,
                service_type=spec.service_type,
                is_active=True,
            )
            db.add(existing)
            db.flush()
        seeded_machines.append(existing)

    seeded_tools: list[ToolORM] = []
    for spec in tools:
        existing_tool = db.scalar(select(ToolORM).where(ToolORM.tool_code == spec.asset_code))
        if existing_tool is None:
            existing_tool = ToolORM(
                tool_code=spec.asset_code,
                name=spec.name,
                category=spec.category,
                status=spec.status,
                current_condition=spec.current_condition,
                notes=spec.notes,
            )
            db.add(existing_tool)
            db.flush()
        seeded_tools.append(existing_tool)

    db.commit()
    return seeded_machines, seeded_tools
