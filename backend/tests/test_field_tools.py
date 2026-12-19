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
    assert [t["id"] for t in avail_sprayers.json()["data"]] == ["tool-01"]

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
