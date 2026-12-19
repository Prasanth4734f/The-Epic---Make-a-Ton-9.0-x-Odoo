"""C4 Authentication, RBAC, Rate Management, Payment & Summary Tests."""

from datetime import datetime, timezone
from decimal import Decimal
import os
import sys

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Ensure backend/ is importable
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.auth import hash_password
from app.db import Base, get_db
from app.main import app
from app.notifications import (
    build_booking_confirmation_hi,
    build_payment_receipt_hi,
    send_hindi_notification,
)
from app.models import (
    Assignment,
    Booking,
    BookingStatus,
    Farmer,
    Field,
    Job,
    Machine,
    Operator,
    Rate,
    RateUnit,
    ServiceType,
    User,
    UserRole,
    Village,
)


@pytest.fixture()
def client():
    """Create an isolated in-memory SQLite database and TestClient per test."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    owner = User(
        username="owner",
        full_name="Owner User",
        phone="9000000001",
        password_hash=hash_password("ownerpass"),
        role=UserRole.OWNER,
    )
    dispatcher = User(
        username="dispatcher",
        full_name="Dispatcher User",
        phone="9000000002",
        password_hash=hash_password("dispatchpass"),
        role=UserRole.DISPATCHER,
    )
    operator = User(
        username="operator",
        full_name="Operator User",
        phone="9000000003",
        password_hash=hash_password("operatorpass"),
        role=UserRole.OPERATOR,
    )
    db.add_all([owner, dispatcher, operator])
    db.flush()

    rates = [
        Rate(
            service_type=ServiceType.TRACTOR_ROTAVATOR,
            unit_type=RateUnit.HOUR,
            unit_rate=Decimal("1000.00"),
            is_provisional=True,
            is_active=True,
            updated_by=owner.id,
        ),
        Rate(
            service_type=ServiceType.SEED_DRILL,
            unit_type=RateUnit.ACRE,
            unit_rate=Decimal("900.00"),
            is_provisional=True,
            is_active=True,
            updated_by=owner.id,
        ),
        Rate(
            service_type=ServiceType.SMALL_TOOLS,
            unit_type=RateUnit.DAY,
            unit_rate=Decimal("300.00"),
            is_provisional=True,
            is_active=True,
            updated_by=owner.id,
        ),
    ]
    db.add_all(rates)

    v1 = Village(name="Sanwer", district="Indore")
    db.add(v1)
    db.flush()

    farmer = Farmer(name="Ramesh", phone="9826011111", village_id=v1.id)
    db.add(farmer)
    db.flush()

    field = Field(
        farmer_id=farmer.id,
        village_id=v1.id,
        label="East Plot",
        area_acres=Decimal("3.00"),
        crop="Soybean",
    )
    db.add(field)
    db.flush()

    m1 = Machine(code="TR-01", name="Tractor 01", service_type=ServiceType.TRACTOR_ROTAVATOR)
    op1 = Operator(name="Sai", phone="9000000003")
    db.add_all([m1, op1])
    db.flush()

    now = datetime.now(timezone.utc)
    b1 = Booking(
        farmer_id=farmer.id,
        field_id=field.id,
        service_type=ServiceType.TRACTOR_ROTAVATOR,
        status=BookingStatus.COMPLETED,
        requested_date=now,
    )
    b2 = Booking(
        farmer_id=farmer.id,
        field_id=field.id,
        service_type=ServiceType.SEED_DRILL,
        status=BookingStatus.COMPLETED,
        requested_date=now,
    )
    db.add_all([b1, b2])
    db.flush()

    a1 = Assignment(
        booking_id=b1.id,
        machine_id=m1.id,
        operator_id=op1.id,
        scheduled_start=now,
        scheduled_end=now,
    )
    db.add(a1)
    db.flush()

    j1 = Job(
        assignment_id=a1.id,
        booking_id=b1.id,
        start_hour_meter=Decimal("10.00"),
        end_hour_meter=Decimal("12.50"),
        completed_area_acres=Decimal("3.00"),
        fuel_liters=Decimal("10.00"),
        fuel_cost=Decimal("900.00"),
        farmer_confirmed=True,
        completed_at=now,
    )
    db.add(j1)
    db.commit()
    db.close()

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def _login(client: TestClient, username: str, password: str) -> str:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200
    return res.json()["data"]["access_token"]


def test_valid_login_and_me(client: TestClient):
    token = _login(client, "owner", "ownerpass")
    me_res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["data"]["role"] == "OWNER"


def test_invalid_login(client: TestClient):
    res = client.post("/api/v1/auth/login", json={"username": "owner", "password": "wrong"})
    assert res.status_code == 401
    assert res.json()["success"] is False
    assert res.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_unauthorized_requests_and_logout(client: TestClient):
    res = client.get("/api/v1/finance/summary")
    assert res.status_code == 401

    token = _login(client, "owner", "ownerpass")
    logout_res = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout_res.status_code == 200

    after_logout = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert after_logout.status_code == 401


def test_role_based_access(client: TestClient):
    op_token = _login(client, "operator", "operatorpass")
    disp_token = _login(client, "dispatcher", "dispatchpass")

    # Operator can read rates, cannot access finance summary or record payments
    assert client.get("/api/v1/rates", headers={"Authorization": f"Bearer {op_token}"}).status_code == 200
    assert client.get("/api/v1/finance/summary", headers={"Authorization": f"Bearer {op_token}"}).status_code == 403

    # Dispatcher cannot access owner-only summary or update rates
    assert client.get("/api/v1/finance/summary", headers={"Authorization": f"Bearer {disp_token}"}).status_code == 403
    rate_res = client.post(
        "/api/v1/rates",
        json={"service_type": "SEED_DRILL", "unit_type": "ACRE", "unit_rate": "950.00"},
        headers={"Authorization": f"Bearer {disp_token}"},
    )
    assert rate_res.status_code == 403


def test_invalid_service_rates(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    res = client.post(
        "/api/v1/rates",
        json={"service_type": "SEED_DRILL", "unit_type": "ACRE", "unit_rate": "-100"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_financial_calculations(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    # Booking 1: 2.5 hours * 1000 = 2500.00
    r1 = client.get("/api/v1/finance/charges/1", headers={"Authorization": f"Bearer {owner_token}"})
    assert r1.status_code == 200
    assert Decimal(r1.json()["data"]["calculated_charge"]) == Decimal("2500.00")

    # Booking 2: 3.0 acres * 900 = 2700.00
    r2 = client.get("/api/v1/finance/charges/2", headers={"Authorization": f"Bearer {owner_token}"})
    assert r2.status_code == 200
    assert Decimal(r2.json()["data"]["calculated_charge"]) == Decimal("2700.00")


def test_payment_creation_and_duplicate_submission(client: TestClient):
    disp_token = _login(client, "dispatcher", "dispatchpass")
    payload = {
        "booking_id": 1,
        "job_id": 1,
        "amount": "1500.00",
        "payment_method": "UPI",
        "idempotency_key": "pay-unique-001",
        "reference_note": "Part payment",
    }
    res1 = client.post("/api/v1/payments", json=payload, headers={"Authorization": f"Bearer {disp_token}"})
    assert res1.status_code == 201
    assert Decimal(res1.json()["data"]["amount"]) == Decimal("1500.00")

    res_dup = client.post("/api/v1/payments", json=payload, headers={"Authorization": f"Bearer {disp_token}"})
    assert res_dup.status_code == 409
    assert res_dup.json()["error"]["code"] == "DUPLICATE_PAYMENT"


def test_missing_booking_or_job_references(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    missing_booking = client.post(
        "/api/v1/payments",
        json={
            "booking_id": 999,
            "amount": "500.00",
            "payment_method": "CASH",
            "idempotency_key": "pay-missing-b",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert missing_booking.status_code == 404
    assert missing_booking.json()["error"]["code"] == "BOOKING_NOT_FOUND"

    mismatch_job = client.post(
        "/api/v1/payments",
        json={
            "booking_id": 2,
            "job_id": 1,
            "amount": "500.00",
            "payment_method": "CASH",
            "idempotency_key": "pay-mismatch-j",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert mismatch_job.status_code == 422
    assert mismatch_job.json()["error"]["code"] == "JOB_BOOKING_MISMATCH"


def test_financial_summary_accuracy(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    pay_res = client.post(
        "/api/v1/payments",
        json={
            "booking_id": 1,
            "job_id": 1,
            "amount": "2000.00",
            "payment_method": "CASH",
            "idempotency_key": "pay-summary-001",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert pay_res.status_code == 201

    sum_res = client.get("/api/v1/finance/summary", headers={"Authorization": f"Bearer {owner_token}"})
    assert sum_res.status_code == 200
    data = sum_res.json()["data"]
    # Total billed: 2500 (b1) + 2700 (b2) = 5200.00
    assert Decimal(data["total_billed"]) == Decimal("5200.00")
    assert Decimal(data["total_collected"]) == Decimal("2000.00")
    assert Decimal(data["outstanding_dues"]) == Decimal("3200.00")
    assert Decimal(data["total_fuel_cost"]) == Decimal("900.00")
    assert data["by_village"][0]["village_name"] == "Sanwer"
    assert Decimal(data["by_village"][0]["outstanding_dues"]) == Decimal("3200.00")

    week_res = client.get("/api/v1/finance/summary?period=week", headers={"Authorization": f"Bearer {owner_token}"})
    assert week_res.status_code == 200
    assert Decimal(week_res.json()["data"]["total_billed"]) == Decimal("5200.00")


def test_owner_rate_update_and_transactions(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    upd = client.post(
        "/api/v1/rates",
        json={
            "service_type": "SEED_DRILL",
            "unit_type": "ACRE",
            "unit_rate": "950.00",
            "is_provisional": False,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert upd.status_code == 201
    assert upd.json()["data"]["is_provisional"] is False

    rates_res = client.get("/api/v1/rates", headers={"Authorization": f"Bearer {owner_token}"})
    seed_rates = [r for r in rates_res.json()["data"] if r["service_type"] == "SEED_DRILL"]
    assert len(seed_rates) == 1
    assert Decimal(seed_rates[0]["unit_rate"]) == Decimal("950.00")

    client.post(
        "/api/v1/payments",
        json={
            "booking_id": 1,
            "job_id": 1,
            "amount": "1000.00",
            "payment_method": "UPI",
            "idempotency_key": "pay-tx-001",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    tx_res = client.get("/api/v1/finance/transactions", headers={"Authorization": f"Bearer {owner_token}"})
    assert tx_res.status_code == 200
    assert len(tx_res.json()["data"]) == 1
    assert tx_res.json()["data"][0]["village_name"] == "Sanwer"


def test_farmer_statement_and_notifications(client: TestClient):
    owner_token = _login(client, "owner", "ownerpass")
    stmt = client.get("/api/v1/finance/farmer-statement/1", headers={"Authorization": f"Bearer {owner_token}"})
    assert stmt.status_code == 200
    assert stmt.json()["data"]["farmer_name"] == "Ramesh"
    assert Decimal(stmt.json()["data"]["total_billed"]) == Decimal("5200.00")
    assert len(stmt.json()["data"]["bookings"]) == 2

    missing = client.get("/api/v1/finance/farmer-statement/999", headers={"Authorization": f"Bearer {owner_token}"})
    assert missing.status_code == 404

    msg = build_booking_confirmation_hi("रमेश", "रोटावेटर", 1)
    receipt = build_payment_receipt_hi("रमेश", Decimal("1500.00"), 1)
    res1 = send_hindi_notification("9826011111", msg)
    res2 = send_hindi_notification("9826011111", receipt)
    assert res1.delivered and res2.delivered
    assert "₹1500.00" in res2.message_hi
