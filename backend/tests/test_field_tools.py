"""Automated tests for C3 – Field Operations & Tools."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Optional

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers.field_tools import (  # noqa: E402
    get_current_actor,
    get_field_tools_config,
    get_repository,
    register_field_tools_exception_handlers,
    router,
)
from app.services.field_tools.repository import InMemoryFieldToolsRepository  # noqa: E402
from app.services.field_tools.schemas import ActorContext, FieldToolsConfig  # noqa: E402


OP_1 = ActorContext(user_id="user-op-1", role="operator", operator_id="op-1", name="Sai Operator 1")
OP_2 = ActorContext(user_id="user-op-2", role="operator", operator_id="op-2", name="Ravi Operator 2")
FARMER = ActorContext(user_id="user-frm-1", role="farmer", operator_id=None, name="Ramesh Farmer")
SUPERVISOR = ActorContext(user_id="user-sup-1", role="supervisor", operator_id=None, name="Field Supervisor")


class ActorHolder:
    def __init__(self, actor: Optional[ActorContext]) -> None:
        self.actor = actor


@pytest.fixture()
def test_context():
    repo = InMemoryFieldToolsRepository(seed_defaults=True)
    actor_holder = ActorHolder(OP_1)
    config = FieldToolsConfig(
        enable_fuel_logs=False,
        enable_farmer_confirmation=False,
        enable_evidence_refs=False,
    )

    app = FastAPI()
    register_field_tools_exception_handlers(app)
    app.include_router(router, prefix="/api/v1")

    def _override_repo():
        return repo

    def _override_config():
        return config

    def _override_actor():
        if actor_holder.actor is None:
            from app.services.field_tools.exceptions import UnauthorizedError

            raise UnauthorizedError("Authentication required")
        return actor_holder.actor

    app.dependency_overrides[get_repository] = _override_repo
    app.dependency_overrides[get_field_tools_config] = _override_config
    app.dependency_overrides[get_current_actor] = _override_actor

    client = TestClient(app)
    return client, repo, actor_holder, config


def test_list_operator_jobs_returns_only_assigned_jobs(test_context):
    client, _repo, _actor, _config = test_context
    res = client.get("/api/v1/operator/jobs")
    assert res.status_code == 200
    body = res.json()
    assert body["success"] is True
    job_ids = {j["id"] for j in body["data"]}
    assert job_ids == {"job-101", "job-102"}
    assert "job-103" not in job_ids


def test_start_assigned_job_success(test_context):
    client, _repo, _actor, _config = test_context
    res = client.post(
        "/api/v1/jobs/job-101/start",
        json={
            "started_at": "2026-12-19T08:00:00Z",
            "start_hour_meter": 1242.5,
            "machine_condition": "good",
            "notes": "Started rotavator pass",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["success"] is True
    assert body["data"]["status"] == "in_progress"
    assert body["data"]["start_hour_meter"] == 1242.5
    assert body["data"]["machine_condition_start"] == "good"
    assert len(body["data"]["hour_meter_records"]) == 1


def test_start_unassigned_or_unknown_job_fails(test_context):
    client, _repo, _actor, _config = test_context

    # op-1 trying to start op-2's job-103
    res_other = client.post("/api/v1/jobs/job-103/start", json={"start_hour_meter": 620.0})
    assert res_other.status_code == 403
    assert res_other.json()["error"]["code"] == "JOB_NOT_ASSIGNED"

    # Unknown job
    res_missing = client.post("/api/v1/jobs/job-999/start", json={})
    assert res_missing.status_code == 404
    assert res_missing.json()["error"]["code"] == "JOB_NOT_FOUND"


def test_invalid_hour_meter_values_rejected(test_context):
    client, _repo, _actor, _config = test_context

    # Start reading below machine last_hour_meter (1240.0)
    res_below_machine = client.post(
        "/api/v1/jobs/job-101/start",
        json={"start_hour_meter": 1235.0},
    )
    assert res_below_machine.status_code == 422
    assert res_below_machine.json()["error"]["code"] == "INVALID_HOUR_METER"

    # Missing required start_hour_meter for tractor
    res_missing_meter = client.post("/api/v1/jobs/job-101/start", json={})
    assert res_missing_meter.status_code == 422
    assert res_missing_meter.json()["error"]["code"] == "HOUR_METER_REQUIRED"

    # Start validly, then try negative & decreasing hour-meter readings
    assert (
        client.post("/api/v1/jobs/job-101/start", json={"start_hour_meter": 1242.5}).status_code == 200
    )

    res_negative = client.post(
        "/api/v1/jobs/job-101/hour-meter",
        json={"reading_type": "interim", "reading_value": -5.0},
    )
    assert res_negative.status_code == 422

    res_decreasing = client.post(
        "/api/v1/jobs/job-101/hour-meter",
        json={"reading_type": "end", "reading_value": 1241.0},
    )
    assert res_decreasing.status_code == 422
    assert res_decreasing.json()["error"]["code"] == "INVALID_HOUR_METER"

    # Decreasing end_hour_meter during completion
    res_complete_bad_meter = client.post(
        "/api/v1/jobs/job-101/complete",
        json={"completed_area": 4.0, "end_hour_meter": 1240.5},
    )
    assert res_complete_bad_meter.status_code == 422


def test_job_completion_and_duplicate_completion(test_context):
    client, _repo, _actor, _config = test_context

    # Cannot complete before starting
    res_not_started = client.post(
        "/api/v1/jobs/job-101/complete",
        json={"completed_area": 4.2, "end_hour_meter": 1246.0},
    )
    assert res_not_started.status_code == 409
    assert res_not_started.json()["error"]["code"] == "JOB_NOT_STARTED"

    # Start job-101
    assert (
        client.post(
            "/api/v1/jobs/job-101/start",
            json={"started_at": "2026-12-19T08:00:00Z", "start_hour_meter": 1242.5},
        ).status_code
        == 200
    )

    # Zero area rejected
    res_zero_area = client.post(
        "/api/v1/jobs/job-101/complete",
        json={"completed_area": 0, "end_hour_meter": 1246.0},
    )
    assert res_zero_area.status_code == 422

    # Valid completion
    res_complete = client.post(
        "/api/v1/jobs/job-101/complete",
        json={
            "completed_at": "2026-12-19T11:30:00Z",
            "completed_area": 4.2,
            "area_unit": "acre",
            "end_hour_meter": 1246.0,
            "machine_condition": "good",
            "notes": "Finished field",
        },
    )
    assert res_complete.status_code == 200
    data = res_complete.json()["data"]
    assert data["status"] == "completed"
    assert data["completed_area"] == 4.2
    assert data["elapsed_hours"] == 3.5

    # Duplicate completion blocked with 409 and data preserved
    res_dup = client.post(
        "/api/v1/jobs/job-101/complete",
        json={
            "completed_area": 9.9,
            "end_hour_meter": 1250.0,
        },
    )
    assert res_dup.status_code == 409
    assert res_dup.json()["error"]["code"] == "JOB_ALREADY_COMPLETED"

    jobs = client.get("/api/v1/operator/jobs").json()["data"]
    job_101 = next(j for j in jobs if j["id"] == "job-101")
    assert job_101["completed_area"] == 4.2
    assert job_101["end_hour_meter"] == 1246.0


def test_seed_drill_area_only_job_completes_without_hour_meter(test_context):
    client, _repo, _actor, _config = test_context
    assert client.post("/api/v1/jobs/job-102/start", json={}).status_code == 200
    res = client.post(
        "/api/v1/jobs/job-102/complete",
        json={"completed_area": 3.0, "machine_condition": "good"},
    )
    assert res.status_code == 200
    assert res.json()["data"]["status"] == "completed"
    assert res.json()["data"]["completed_area"] == 3.0


def test_conditional_fuel_logs_and_farmer_confirmation_gating(test_context):
    client, _repo, _actor, config = test_context
    assert (
        client.post("/api/v1/jobs/job-101/start", json={"start_hour_meter": 1242.5}).status_code == 200
    )

    # Disabled by default
    res_disabled = client.post("/api/v1/jobs/job-101/fuel-logs", json={"liters": 15.0})
    assert res_disabled.status_code == 501
    assert res_disabled.json()["error"]["code"] == "FEATURE_NOT_ENABLED"

    # Enable fuel logs + farmer confirmation
    config.enable_fuel_logs = True
    config.enable_farmer_confirmation = True

    res_bad_liters = client.post("/api/v1/jobs/job-101/fuel-logs", json={"liters": 0})
    assert res_bad_liters.status_code == 422

    res_fuel = client.post(
        "/api/v1/jobs/job-101/fuel-logs",
        json={"liters": 18.5, "hour_meter_at_refuel": 1244.0, "notes": "Mid-day top up"},
    )
    assert res_fuel.status_code == 201
    assert res_fuel.json()["data"]["liters"] == 18.5

    res_complete = client.post(
        "/api/v1/jobs/job-101/complete",
        json={
            "completed_area": 4.5,
            "end_hour_meter": 1246.5,
            "farmer_confirmed": True,
            "farmer_confirmation_note": "Farmer verified field edges",
        },
    )
    assert res_complete.status_code == 200
    assert res_complete.json()["data"]["farmer_confirmed"] is True


def test_tool_checkout_conflict_and_return_lifecycle(test_context):
    client, _repo, actor_holder, _config = test_context

    # Inventory check
    tools_res = client.get("/api/v1/tools")
    assert tools_res.status_code == 200
    assert len(tools_res.json()["data"]) >= 4

    # Operator 1 checks out tool-01
    checkout_res = client.post(
        "/api/v1/tools/tool-01/checkout",
        json={"job_id": "job-101", "condition_on_checkout": "good", "notes": "Morning shift"},
    )
    assert checkout_res.status_code == 201
    assert checkout_res.json()["data"]["tool"]["status"] == "checked_out"
    assert checkout_res.json()["data"]["transaction"]["status"] == "open"

    # Operator 2 tries to check out the same tool -> 409 conflict
    actor_holder.actor = OP_2
    conflict_res = client.post(
        "/api/v1/tools/tool-01/checkout",
        json={"condition_on_checkout": "good"},
    )
    assert conflict_res.status_code == 409
    assert conflict_res.json()["error"]["code"] == "TOOL_NOT_AVAILABLE"

    # Operator 2 cannot return Operator 1's checked-out tool -> 403
    wrong_return = client.post(
        "/api/v1/tools/tool-01/return",
        json={"condition_on_return": "good"},
    )
    assert wrong_return.status_code == 403
    assert wrong_return.json()["error"]["code"] == "TOOL_CHECKED_OUT_BY_OTHER"

    # Maintenance tool cannot be checked out -> 409
    maint_res = client.post(
        "/api/v1/tools/tool-04/checkout",
        json={"condition_on_checkout": "good"},
    )
    assert maint_res.status_code == 409
    assert maint_res.json()["error"]["code"] == "TOOL_IN_MAINTENANCE"

    # Operator 1 returns tool-01 in good condition -> available
    actor_holder.actor = OP_1
    return_res = client.post(
        "/api/v1/tools/tool-01/return",
        json={"condition_on_return": "good", "notes": "Cleaned"},
    )
    assert return_res.status_code == 200
    assert return_res.json()["data"]["tool"]["status"] == "available"
    assert return_res.json()["data"]["transaction"]["status"] == "returned"

    # Returning again fails -> 409
    dup_return = client.post(
        "/api/v1/tools/tool-01/return",
        json={"condition_on_return": "good"},
    )
    assert dup_return.status_code == 409
    assert dup_return.json()["error"]["code"] == "TOOL_NOT_CHECKED_OUT"

    # Damaged return transitions tool to maintenance without fees
    assert (
        client.post("/api/v1/tools/tool-02/checkout", json={"condition_on_checkout": "good"}).status_code
        == 201
    )
    damaged_return = client.post(
        "/api/v1/tools/tool-02/return",
        json={"condition_on_return": "damaged", "notes": "Seal leaking"},
    )
    assert damaged_return.status_code == 200
    assert damaged_return.json()["data"]["tool"]["status"] == "maintenance"
    assert damaged_return.json()["data"]["tool"]["current_condition"] == "damaged"


def test_invalid_tool_references_rejected(test_context):
    client, _repo, _actor, _config = test_context

    res_checkout = client.post(
        "/api/v1/tools/tool-does-not-exist/checkout",
        json={"condition_on_checkout": "good"},
    )
    assert res_checkout.status_code == 404
    assert res_checkout.json()["error"]["code"] == "TOOL_NOT_FOUND"

    res_return = client.post(
        "/api/v1/tools/tool-does-not-exist/return",
        json={"condition_on_return": "good"},
    )
    assert res_return.status_code == 404
    assert res_return.json()["error"]["code"] == "TOOL_NOT_FOUND"

    res_bad_condition = client.post(
        "/api/v1/tools/tool-01/checkout",
        json={"condition_on_checkout": "broken_beyond_enum"},
    )
    assert res_bad_condition.status_code == 422
    assert res_bad_condition.json()["error"]["code"] == "VALIDATION_ERROR"


def test_unauthorized_and_forbidden_access(test_context):
    client, _repo, actor_holder, _config = test_context

    # Unauthenticated -> 401
    actor_holder.actor = None
    assert client.get("/api/v1/operator/jobs").status_code == 401
    assert client.get("/api/v1/tools").status_code == 401
    assert client.post("/api/v1/jobs/job-101/start", json={}).status_code == 401

    # Non-operator (farmer) -> 403
    actor_holder.actor = FARMER
    assert client.get("/api/v1/operator/jobs").status_code == 403
    assert client.post("/api/v1/jobs/job-101/start", json={"start_hour_meter": 1242.5}).status_code == 403
    assert client.post("/api/v1/tools/tool-01/checkout", json={"condition_on_checkout": "good"}).status_code == 403

    # Supervisor can view all operator jobs and tools
    actor_holder.actor = SUPERVISOR
    all_jobs = client.get("/api/v1/operator/jobs")
    assert all_jobs.status_code == 200
    assert len(all_jobs.json()["data"]) == 3


def test_query_filters_completion_timestamp_and_evidence_gating(test_context):
    client, _repo, _actor, config = test_context

    # Filter tools by status & category
    avail_sprayers = client.get("/api/v1/tools?status=available&category=Sprayer")
    assert avail_sprayers.status_code == 200
    assert [t["id"] for t in avail_sprayers.json()["data"]] == ["tool-01", "tool-05"]

    # Start job-102 at 08:00 UTC
    assert (
        client.post(
            "/api/v1/jobs/job-102/start",
            json={"started_at": "2026-12-19T08:00:00Z"},
        ).status_code
        == 200
    )

    # Filter jobs by status=in_progress
    in_prog = client.get("/api/v1/operator/jobs?status=in_progress")
    assert in_prog.status_code == 200
    assert [j["id"] for j in in_prog.json()["data"]] == ["job-102"]

    # Completion earlier than started_at rejected
    res_early = client.post(
        "/api/v1/jobs/job-102/complete",
        json={"completed_at": "2026-12-19T07:00:00Z", "completed_area": 3.0},
    )
    assert res_early.status_code == 422

    # Evidence refs gated when disabled
    res_ev_disabled = client.post(
        "/api/v1/jobs/job-102/complete",
        json={"completed_area": 3.0, "evidence_refs": ["photo-1.jpg"]},
    )
    assert res_ev_disabled.status_code == 501

    # Enable evidence refs and complete validly
    config.enable_evidence_refs = True
    res_ev_enabled = client.post(
        "/api/v1/jobs/job-102/complete",
        json={
            "completed_at": "2026-12-19T09:30:00Z",
            "completed_area": 3.0,
            "evidence_refs": ["photo-1.jpg"],
        },
    )
    assert res_ev_enabled.status_code == 200
    assert res_ev_enabled.json()["data"]["evidence_refs"] == ["photo-1.jpg"]


def test_cancelled_job_blocks_operations(test_context):
    client, repo, _actor, _config = test_context
    from app.services.field_tools.schemas import JobStatus

    job = repo.get_job("job-101")
    assert job is not None
    job.status = JobStatus.CANCELLED
    repo.save_job(job)

    assert client.post("/api/v1/jobs/job-101/start", json={"start_hour_meter": 1242.0}).status_code == 409
    assert client.post("/api/v1/jobs/job-101/complete", json={"completed_area": 2.0}).status_code == 409
    assert (
        client.post(
            "/api/v1/jobs/job-101/hour-meter",
            json={"reading_type": "start", "reading_value": 1242.0},
        ).status_code
        == 409
    )


def test_supervisor_can_return_checked_out_tool(test_context):
    client, _repo, actor_holder, _config = test_context
    actor_holder.actor = SUPERVISOR

    res = client.post(
        "/api/v1/tools/tool-03/return",
        json={"condition_on_return": "fair", "notes": "Supervisor logged end-of-day return"},
    )
    assert res.status_code == 200
    assert res.json()["data"]["tool"]["status"] == "available"
    assert res.json()["data"]["transaction"]["status"] == "returned"


def test_sqlalchemy_repository_end_to_end_with_shared_models():
    """Verify C3 services and router work against shared `app.models` in SQLite."""
    from datetime import datetime, timedelta, timezone
    from decimal import Decimal
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app.db import Base
    from app.models import (
        Assignment,
        Booking,
        BookingStatus,
        Farmer,
        Field,
        Job,
        Machine,
        Operator,
        ServiceType,
        User,
        UserRole,
        Village,
    )
    from app.services.field_tools.orm_models import ToolORM  # noqa: F401
    from app.services.field_tools.sqlalchemy_repository import SQLAlchemyFieldToolsRepository

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = SessionLocal()

    try:
        user_op = User(
            username="op_sai",
            full_name="Sai Operator",
            phone="9800000010",
            password_hash="hashed",
            role=UserRole.OPERATOR,
        )
        village = Village(name="Sanwer", district="Indore")
        db.add_all([user_op, village])
        db.flush()

        farmer = Farmer(name="Ramesh Patel", phone="9826011111", village_id=village.id)
        db.add(farmer)
        db.flush()

        field = Field(
            farmer_id=farmer.id,
            village_id=village.id,
            label="North Plot",
            area_acres=Decimal("4.50"),
            crop="Soybean",
        )
        machine = Machine(
            code="TR-01",
            name="Swaraj 744 + Rotavator",
            service_type=ServiceType.TRACTOR_ROTAVATOR,
        )
        operator = Operator(user_id=user_op.id, name="Sai Operator", phone="9800000010")
        db.add_all([field, machine, operator])
        db.flush()

        now = datetime(2026, 12, 19, 7, 0, tzinfo=timezone.utc)
        booking = Booking(
            farmer_id=farmer.id,
            field_id=field.id,
            service_type=ServiceType.TRACTOR_ROTAVATOR,
            status=BookingStatus.ASSIGNED,
            requested_date=now,
        )
        db.add(booking)
        db.flush()

        assignment = Assignment(
            booking_id=booking.id,
            machine_id=machine.id,
            operator_id=operator.id,
            scheduled_start=now,
            scheduled_end=now + timedelta(hours=3),
        )
        db.add(assignment)
        db.flush()

        shared_job = Job(assignment_id=assignment.id, booking_id=booking.id)
        tool = ToolORM(
            tool_code="ST-SPRAY-01",
            name="Knapsack Sprayer 16L",
            category="Sprayer",
            status="available",
            current_condition="good",
        )
        db.add_all([shared_job, tool])
        db.commit()

        repo = SQLAlchemyFieldToolsRepository(db)
        actor = ActorContext(
            user_id=str(user_op.id),
            role="operator",
            operator_id=str(operator.id),
            name=user_op.full_name,
        )
        config = FieldToolsConfig(
            enable_fuel_logs=True,
            enable_farmer_confirmation=True,
            enable_evidence_refs=True,
        )

        app = FastAPI()
        register_field_tools_exception_handlers(app)
        app.include_router(router, prefix="/api/v1")
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_field_tools_config] = lambda: config
        app.dependency_overrides[get_current_actor] = lambda: actor

        client = TestClient(app)

        # List jobs via SQLAlchemy join
        jobs_res = client.get("/api/v1/operator/jobs")
        assert jobs_res.status_code == 200
        assert len(jobs_res.json()["data"]) == 1
        job_id = jobs_res.json()["data"][0]["id"]

        # Checkout tool, start job, log fuel, complete job, return tool
        tool_id = str(tool.id)
        assert (
            client.post(
                f"/api/v1/tools/{tool_id}/checkout",
                json={"job_id": job_id, "condition_on_checkout": "good"},
            ).status_code
            == 201
        )
        assert (
            client.post(
                f"/api/v1/jobs/{job_id}/start",
                json={
                    "started_at": "2026-12-19T07:05:00Z",
                    "start_hour_meter": 100.0,
                    "machine_condition": "good",
                },
            ).status_code
            == 200
        )
        assert (
            client.post(
                f"/api/v1/jobs/{job_id}/fuel-logs",
                json={"liters": 12.5, "hour_meter_at_refuel": 102.0},
            ).status_code
            == 201
        )
        complete_res = client.post(
            f"/api/v1/jobs/{job_id}/complete",
            json={
                "completed_at": "2026-12-19T10:35:00Z",
                "completed_area": 4.5,
                "end_hour_meter": 103.5,
                "machine_condition": "good",
                "farmer_confirmed": True,
                "evidence_refs": ["field-done.jpg"],
            },
        )
        assert complete_res.status_code == 200
        assert complete_res.json()["data"]["elapsed_hours"] == 3.5

        assert (
            client.post(
                f"/api/v1/tools/{tool_id}/return",
                json={"condition_on_return": "good"},
            ).status_code
            == 200
        )

        # Verify shared Job & Booking rows updated for C4 Finance
        db.expire_all()
        persisted_job = db.scalar(select(Job).where(Job.id == shared_job.id))
        persisted_booking = db.scalar(select(Booking).where(Booking.id == booking.id))
        assert persisted_job is not None
        assert persisted_job.start_hour_meter == Decimal("100.00")
        assert persisted_job.end_hour_meter == Decimal("103.50")
        assert persisted_job.completed_area_acres == Decimal("4.50")
        assert persisted_job.fuel_liters == Decimal("12.50")
        assert persisted_job.farmer_confirmed is True
        assert persisted_job.completed_at is not None
        assert persisted_booking is not None
        assert persisted_booking.status == BookingStatus.COMPLETED
    finally:
        db.close()


def test_sprint1_router_config_defaults(monkeypatch):
    monkeypatch.delenv("FIELD_TOOLS_ENABLE_FUEL_LOGS", raising=False)
    monkeypatch.delenv("FIELD_TOOLS_ENABLE_FARMER_CONFIRMATION", raising=False)
    monkeypatch.delenv("FIELD_TOOLS_ENABLE_EVIDENCE_REFS", raising=False)

    cfg = get_field_tools_config()
    assert cfg.enable_fuel_logs is True
    assert cfg.enable_farmer_confirmation is True
    assert cfg.enable_evidence_refs is False


def test_sprint1_task1_machine_and_tool_catalog_endpoints(test_context):
    client, _repo, actor_holder, _config = test_context
    actor_holder.actor = FARMER  # Farmer Intake / Farmer can read equipment catalog

    machines_res = client.get("/api/v1/machines")
    assert machines_res.status_code == 200
    machines_body = machines_res.json()
    assert machines_body["success"] is True
    machines = machines_body["data"]
    assert len(machines) == 17

    by_category: dict[str, int] = {}
    asset_codes: list[str] = []
    for m in machines:
        by_category[m["category"]] = by_category.get(m["category"], 0) + 1
        asset_codes.append(m["asset_code"])

    assert by_category == {
        "tractor": 8,
        "seed_drill": 5,
        "combine_harvester": 2,
        "straw_reaper": 2,
    }
    assert len(set(asset_codes)) == 17

    tractors_res = client.get("/api/v1/machines?category=tractor&status=available")
    assert tractors_res.status_code == 200
    assert len(tractors_res.json()["data"]) == 8

    detail_res = client.get("/api/v1/machines/mach-tr-01")
    assert detail_res.status_code == 200
    assert detail_res.json()["data"]["asset_code"] == "TR-01"

    missing_machine = client.get("/api/v1/machines/mach-missing")
    assert missing_machine.status_code == 404
    assert missing_machine.json()["success"] is False
    assert missing_machine.json()["error"]["code"] == "MACHINE_NOT_FOUND"

    tools_res = client.get("/api/v1/tools?category=water_pump")
    assert tools_res.status_code == 200
    assert [t["tool_code"] for t in tools_res.json()["data"]] == ["ST-PUMP-01"]

    tool_detail = client.get("/api/v1/tools/tool-01")
    assert tool_detail.status_code == 200
    assert tool_detail.json()["data"]["tool_code"] == "ST-SPRAY-01"

    missing_tool = client.get("/api/v1/tools/tool-missing")
    assert missing_tool.status_code == 404
    assert missing_tool.json()["error"]["code"] == "TOOL_NOT_FOUND"


def test_sprint1_task1_sqlalchemy_catalog_seed_idempotency():
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app.db import Base
    from app.models import Machine
    from app.services.field_tools.catalog import seed_catalog_sqlalchemy
    from app.services.field_tools.orm_models import ToolORM

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = SessionLocal()

    try:
        machines_1, tools_1 = seed_catalog_sqlalchemy(db)
        first_machine_ids = [m.id for m in machines_1]
        first_tool_ids = [t.id for t in tools_1]

        # Run seed a second time — must be idempotent
        machines_2, tools_2 = seed_catalog_sqlalchemy(db)
        assert [m.id for m in machines_2] == first_machine_ids
        assert [t.id for t in tools_2] == first_tool_ids

        all_machines = db.scalars(select(Machine)).all()
        all_tools = db.scalars(select(ToolORM)).all()
        assert len(all_machines) == 17
        assert len({m.code for m in all_machines}) == 17
        assert len(all_tools) == 6
        assert len({t.tool_code for t in all_tools}) == 6
    finally:
        db.close()


def test_sprint1_task2_job_log_placeholder_for_booking(test_context):
    client, _repo, actor_holder, _config = test_context

    # Unauthenticated -> 401
    actor_holder.actor = None
    unauth = client.get("/api/v1/bookings/bkg-unassigned-999/job-log")
    assert unauth.status_code == 401

    # Farmer looking up a booking with no job yet -> pending placeholder
    actor_holder.actor = FARMER
    pending_res = client.get("/api/v1/bookings/bkg-unassigned-999/job-log")
    assert pending_res.status_code == 200
    pending_body = pending_res.json()
    assert pending_body["success"] is True
    assert pending_body["data"]["booking_id"] == "bkg-unassigned-999"
    assert pending_body["data"]["job_id"] is None
    assert pending_body["data"]["status"] == "pending"

    # Farmer looking up a booking with an assigned job -> returns current status
    assigned_res = client.get("/api/v1/bookings/bkg-101/job-log")
    assert assigned_res.status_code == 200
    assigned_body = assigned_res.json()
    assert assigned_body["success"] is True
    assert assigned_body["data"]["job_id"] == "job-101"
    assert assigned_body["data"]["status"] == "assigned"


def test_sprint2_task1_field_complete_with_stuck_in_soil_pause(test_context):
    client, _repo, _actor, _config = test_context

    # Start job-101 at 1242.50
    assert (
        client.post(
            "/api/v1/jobs/job-101/start",
            json={"started_at": "2026-12-19T08:00:00Z", "start_hour_meter": 1242.5},
        ).status_code
        == 200
    )

    # Complete with 3.50 raw hours and 30 mins STUCK_IN_SOIL pause -> 3.00 billable_hours
    res = client.post(
        "/api/v1/field/jobs/job-101/complete",
        json={
            "completed_at": "2026-12-19T11:30:00Z",
            "completed_area_acres": "4.50",
            "start_hour_meter": "1242.50",
            "end_hour_meter": "1246.00",
            "pause_reason": "STUCK_IN_SOIL",
            "pause_minutes": 30,
            "evidence_ref": "photo-soil-01.jpg",
            "farmer_confirmed": False,
            "notes": "Tractor stuck near canal bund for 30m",
        },
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["raw_hours"] == "3.50"
    assert data["stuck_in_soil_minutes"] == 30
    assert data["billable_hours"] == "3.00"
    assert data["completed_area_acres"] == "4.50"
    assert data["status"] == "PENDING_SIGN_OFF"
    assert data["evidence_ref"] == "photo-soil-01.jpg"

    # Duplicate completion -> 409 CONFLICT
    dup_res = client.post(
        "/api/v1/field/jobs/job-101/complete",
        json={
            "completed_area_acres": "4.50",
            "start_hour_meter": "1242.50",
            "end_hour_meter": "1246.00",
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "JOB_ALREADY_COMPLETED"

    # C1 sign-off / C4 draft-billing read DTO via booking job-log
    handoff = client.get("/api/v1/bookings/bkg-101/job-log")
    assert handoff.status_code == 200
    h_data = handoff.json()["data"]
    assert h_data["raw_hours"] == "3.50"
    assert h_data["stuck_in_soil_minutes"] == 30
    assert h_data["billable_hours"] == "3.00"
    assert h_data["evidence_ref"] == "photo-soil-01.jpg"


def test_sprint2_task1_field_complete_zero_pause_and_validation_errors(test_context):
    client, _repo, actor_holder, _config = test_context

    # Unauthenticated -> 401
    actor_holder.actor = None
    assert (
        client.post(
            "/api/v1/field/jobs/job-101/complete",
            json={"completed_area_acres": "3.00"},
        ).status_code
        == 401
    )

    # Unassigned operator (op-2 on op-1's job-101) -> 403
    actor_holder.actor = OP_2
    assert (
        client.post(
            "/api/v1/field/jobs/job-101/complete",
            json={"completed_area_acres": "3.00", "start_hour_meter": "1242.5", "end_hour_meter": "1244.0"},
        ).status_code
        == 403
    )

    # Start job-101 as OP_1
    actor_holder.actor = OP_1
    assert (
        client.post(
            "/api/v1/jobs/job-101/start",
            json={"started_at": "2026-12-19T08:00:00Z", "start_hour_meter": 1242.5},
        ).status_code
        == 200
    )

    # Invalid hour meter (end < start) -> 422
    bad_meter = client.post(
        "/api/v1/field/jobs/job-101/complete",
        json={
            "completed_area_acres": "4.00",
            "start_hour_meter": "1242.50",
            "end_hour_meter": "1241.00",
        },
    )
    assert bad_meter.status_code == 422
    assert bad_meter.json()["error"]["code"] == "INVALID_HOUR_METER"

    # Pause exceeding raw duration (240 mins > 2.00 hrs) -> 422
    bad_pause = client.post(
        "/api/v1/field/jobs/job-101/complete",
        json={
            "completed_area_acres": "4.00",
            "start_hour_meter": "1242.50",
            "end_hour_meter": "1244.50",
            "pause_reason": "STUCK_IN_SOIL",
            "pause_minutes": 240,
        },
    )
    assert bad_pause.status_code == 422
    assert bad_pause.json()["error"]["code"] == "INVALID_PAUSE_DURATION"

    # Happy path with zero pause time
    ok_res = client.post(
        "/api/v1/field/jobs/job-101/complete",
        json={
            "completed_at": "2026-12-19T10:00:00Z",
            "completed_area_acres": "4.00",
            "start_hour_meter": "1242.50",
            "end_hour_meter": "1244.50",
            "pause_minutes": 0,
            "farmer_confirmed": True,
        },
    )
    assert ok_res.status_code == 200
    data = ok_res.json()["data"]
    assert data["raw_hours"] == "2.00"
    assert data["stuck_in_soil_minutes"] == 0
    assert data["billable_hours"] == "2.00"
    assert data["status"] == "COMPLETED"


def test_sprint2_task2_field_fuel_happy_path_and_meter_continuity(test_context):
    client, _repo, _actor, _config = test_context

    # Happy-path fuel fill linked to both machine_id and job_id
    res = client.post(
        "/api/v1/field/fuel",
        json={
            "machine_id": "mach-tr-01",
            "job_id": "job-101",
            "liters_filled": "20.50",
            "hour_meter_reading": "1245.00",
            "cost_inr": "1845.00",
            "recorded_at": "2026-12-19T09:15:00Z",
            "notes": "Morning diesel top-up",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["success"] is True
    data = body["data"]
    assert data["machine_id"] == "mach-tr-01"
    assert data["job_id"] == "job-101"
    assert data["liters_filled"] == "20.50"
    assert data["hour_meter_reading"] == "1245.00"
    assert data["cost_inr"] == "1845.00"
    assert data["recorded_by_user_id"] == OP_1.user_id

    # Hour-meter regression below 1245.00 -> 422 INVALID_METER_READING
    regress_res = client.post(
        "/api/v1/field/fuel",
        json={
            "machine_id": "mach-tr-01",
            "job_id": "job-101",
            "liters_filled": "10.00",
            "hour_meter_reading": "1244.00",
        },
    )
    assert regress_res.status_code == 422
    assert regress_res.json()["error"]["code"] == "INVALID_METER_READING"


def test_sprint2_task2_field_fuel_validations_and_auth(test_context):
    client, _repo, actor_holder, _config = test_context

    # Unauthenticated -> 401
    actor_holder.actor = None
    assert (
        client.post(
            "/api/v1/field/fuel",
            json={
                "machine_id": "mach-tr-01",
                "job_id": "job-101",
                "liters_filled": "10.00",
                "hour_meter_reading": "1245.00",
            },
        ).status_code
        == 401
    )

    # Farmer role -> 403
    actor_holder.actor = FARMER
    assert (
        client.post(
            "/api/v1/field/fuel",
            json={
                "machine_id": "mach-tr-01",
                "job_id": "job-101",
                "liters_filled": "10.00",
                "hour_meter_reading": "1245.00",
            },
        ).status_code
        == 403
    )

    actor_holder.actor = OP_1

    # Zero or negative liters_filled -> 422
    assert (
        client.post(
            "/api/v1/field/fuel",
            json={
                "machine_id": "mach-tr-01",
                "job_id": "job-101",
                "liters_filled": "0",
                "hour_meter_reading": "1245.00",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/field/fuel",
            json={
                "machine_id": "mach-tr-01",
                "job_id": "job-101",
                "liters_filled": "-5.00",
                "hour_meter_reading": "1245.00",
            },
        ).status_code
        == 422
    )

    # Negative cost_inr -> 422
    assert (
        client.post(
            "/api/v1/field/fuel",
            json={
                "machine_id": "mach-tr-01",
                "job_id": "job-101",
                "liters_filled": "12.00",
                "hour_meter_reading": "1245.00",
                "cost_inr": "-100.00",
            },
        ).status_code
        == 422
    )

    # Unknown machine_id -> 404
    missing_m = client.post(
        "/api/v1/field/fuel",
        json={
            "machine_id": "mach-unknown",
            "job_id": "job-101",
            "liters_filled": "12.00",
            "hour_meter_reading": "1245.00",
        },
    )
    assert missing_m.status_code == 404
    assert missing_m.json()["error"]["code"] == "MACHINE_NOT_FOUND"

    # Unknown job_id -> 404
    missing_j = client.post(
        "/api/v1/field/fuel",
        json={
            "machine_id": "mach-tr-01",
            "job_id": "job-unknown",
            "liters_filled": "12.00",
            "hour_meter_reading": "1245.00",
        },
    )
    assert missing_j.status_code == 404
    assert missing_j.json()["error"]["code"] == "JOB_NOT_FOUND"
