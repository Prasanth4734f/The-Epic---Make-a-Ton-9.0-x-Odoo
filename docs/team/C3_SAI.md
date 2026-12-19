# C3 – Field Operations & Tools (`Sai`)

## 1. Ownership & Scope

Module owner: **C3 – Sai** (per `FILE_OWNERSHIP.md`).

### Owned Files
- Documentation: `docs/team/C3_SAI.md`
- Backend Router: `backend/app/routers/field_tools.py`
- Backend Services: `backend/app/services/field_tools/`
- Backend Tests: `backend/tests/test_field_tools.py`
- Frontend Route: `frontend/src/app/operator/`
- Frontend Feature Module: `frontend/src/features/field-tools/`

### Core Approved Capabilities
1. **Operator Job Dashboard & Assigned Job Details**: Display jobs assigned to the authenticated operator with farmer, village, field area, service type, and machine metadata.
2. **Job Execution Lifecycle**: Record job start and job completion timestamps and operational notes.
3. **Machine Hour-Meter Readings**: Capture `start`, `interim`, and `end` hour-meter readings where applicable.
4. **Completed Field Area Recording**: Record actual completed area and unit on job completion.
5. **Small-Tool Inventory & Tracking**: View small tools, check out available tools, and record returns.
6. **Equipment Condition Records**: Capture condition (`good`, `fair`, `damaged`) at job start/completion and tool checkout/return.

### Conditionally Gated Capabilities ("If Approved")
Controlled via explicit configuration flags (`FeatureFlags`) and disabled or optional until business/team approval is finalized:
- **Fuel Usage Recording** (`ENABLE_FUEL_LOGS`, default `false` in router unless explicitly enabled).
- **Farmer Completion Confirmation** (`farmer_confirmed`, optional boolean + note on job completion).
- **Supporting Operational Evidence** (`evidence_refs`, optional reference metadata list; storage backend is TBD per `REQUIREMENTS.md`).

### Explicit Non-Goals (Do Not Invent)
- No damage fees, late-return penalties, or tool deposits.
- No service rate lookup, charge calculation, or payment processing (owned by C4).
- No booking creation (owned by C1) or operator/machine scheduling (owned by C2).
- No district-specific bigha-to-acre conversion rules until approved.

---

## 2. Operational State Machines & Validation Rules

### Job Lifecycle
- States: `assigned` -> `in_progress` -> `completed` (also respects `cancelled` from C2).
- **Start (`POST /api/v1/jobs/{job_id}/start`)**:
  - Authenticated actor must have `operator` role (or approved supervisor/admin) and match `job.operator_id`.
  - Job must be in `assigned` status.
  - Optional `start_hour_meter` (or required when `job.hour_meter_required == true`) must be `>= 0` and `>= machine.last_hour_meter` if baseline is known.
- **Hour-Meter (`POST /api/v1/jobs/{job_id}/hour-meter`)**:
  - Job must be `assigned` or `in_progress` (not `completed` or `cancelled`).
  - `reading_value >= 0`.
  - An `end` or `interim` reading must be `>=` the latest recorded reading for that job.
- **Complete (`POST /api/v1/jobs/{job_id}/complete`)**:
  - Job must currently be `in_progress` (returns `409 JOB_NOT_STARTED` if `assigned`, or `409 JOB_ALREADY_COMPLETED` on duplicate submission).
  - `completed_area > 0`.
  - `completed_at >= started_at`.
  - If `hour_meter_required` (or `end_hour_meter` supplied), `end_hour_meter >= start_hour_meter`.

### Tool Checkout & Return Lifecycle
- States: `available` <-> `checked_out`, and `checked_out` -> `maintenance` when returned with condition `damaged`.
- **Checkout (`POST /api/v1/tools/{tool_id}/checkout`)**:
  - Tool must exist (`404 TOOL_NOT_FOUND`) and be `available` (`409 TOOL_NOT_AVAILABLE` if `checked_out` or `maintenance`).
  - Atomic lock ensures concurrent checkout requests cannot double-allocate the same tool.
  - If `job_id` is supplied, the job must exist and belong to the requesting operator.
- **Return (`POST /api/v1/tools/{tool_id}/return`)**:
  - Tool must exist and currently be `checked_out` (`409 TOOL_NOT_CHECKED_OUT`).
  - Only the operator who checked out the tool (or an authorized supervisor) may return it (`403 FORBIDDEN`).
  - `condition_on_return == "damaged"` transitions tool status to `maintenance` for inspection; no fees or penalties are computed.

---

## 3. API Contracts (`/api/v1`)

All responses use the envelope proposed in `API_CONTRACTS.md`:
- Success: `{"success": true, "data": ..., "message": "..."}`
- Error: `{"success": false, "error": {"code": "...", "message": "..."}}`

Endpoints implemented in `backend/app/routers/field_tools.py`:
- `GET /api/v1/operator/jobs`
- `POST /api/v1/jobs/{job_id}/start`
- `POST /api/v1/jobs/{job_id}/complete`
- `POST /api/v1/jobs/{job_id}/hour-meter`
- `POST /api/v1/jobs/{job_id}/fuel-logs` *(gated by `ENABLE_FUEL_LOGS`)*
- `GET /api/v1/tools`
- `POST /api/v1/tools/{tool_id}/checkout`
- `POST /api/v1/tools/{tool_id}/return`

---

## 4. Database Requirements Submitted for Central Schema Review

Shared `backend/app/models.py` already defines `Job` (`id: int`, `assignment_id`, `booking_id`, `start_hour_meter`, `end_hour_meter`, `completed_area_acres`, `rental_days`, `fuel_liters`, `fuel_cost`, `farmer_confirmed`, `completed_at`).

C3 provides `backend/app/services/field_tools/orm_models.py` and `sqlalchemy_repository.py` bridging shared `app.models` with C3 staging tables until C4 / Team Lead integrates these additions into `backend/app/models.py` via Alembic:
1. `Job` extensions (`c3_job_execution_meta`): `status`, `started_at`, `area_unit`, `machine_condition_start`, `machine_condition_end`, `farmer_confirmation_note`, `evidence_refs_json`, `notes`.
2. `HourMeterRecord` (`c3_hour_meter_records`): `id`, `job_id`, `machine_id`, `recorded_by_user_id`, `reading_type`, `reading_value`, `recorded_at`, `notes`.
3. `FuelLog` (`c3_fuel_logs`): `id`, `job_id`, `machine_id`, `recorded_by_user_id`, `liters`, `hour_meter_at_refuel`, `logged_at`, `notes` (syncs aggregate `Job.fuel_liters`).
4. `Tool` (`c3_tools`): `id`, `tool_code`, `name`, `category`, `status`, `current_condition`, `checked_out_by_operator_id`, `checked_out_at`, `active_job_id`, `notes`.
5. `ToolTransaction` (`c3_tool_transactions`): `id`, `tool_id`, `operator_id`, `job_id`, `status`, `checked_out_at`, `returned_at`, `condition_on_checkout`, `condition_on_return`, `checkout_notes`, `return_notes` with partial unique index on `(tool_id) WHERE status = 'open'`.

---

## 5. Independent Development & Integration Dependencies

- **Persistence & Mock Mode**:
  - `InMemoryFieldToolsRepository` provides isolated sample assignments/tools for standalone router tests.
  - `SQLAlchemyFieldToolsRepository` integrates directly with shared `app.models` (`Assignment`, `Booking`, `Machine`, `Operator`, `Field`, `Farmer`, `Village`, `Job`) and updates `Job` + `Booking.status` for C4 Finance.
  - Frontend uses `NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS` fallback in `fieldToolsService.ts` and includes unit tests in `frontend/src/features/field-tools/__tests__/fieldToolsService.test.ts`.
- **Blocked / Pending Shared Approvals**:
  - From **C1 (Harshitha)**: Agreed area units and bigha-to-acre conversion rules (if non-acre units are used).
  - From **C2 (Krishna)**: Confirmation on whether `Job` rows are pre-created when `Assignment` is created.
  - From **C4 (Prasanth)**: Merging `backend/app/auth.py` into `main`, integrating C3 ORM tables into `models.py` + Alembic migrations, and confirming `psycopg[binary]` + `alembic` setup.
