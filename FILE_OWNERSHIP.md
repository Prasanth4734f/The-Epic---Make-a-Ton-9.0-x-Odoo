Dharti MVP – File Ownership

1. Purpose

This document defines ownership boundaries to prevent merge conflicts and accidental overwriting of other developers' work.

2. Team Assignments

C1 – Harshitha: Farmer Intake

Backend:

backend/app/routers/intake.py

Frontend:

frontend/src/app/farmer/
frontend/src/features/intake/

Tests:

backend/tests/test_intake.py

Responsibilities:

- Farmer registration.
- Farmer search.
- Field registration.
- Booking request creation.
- Group booking interface, if included in approved scope.

C2 – Krishna: Dispatch & Scheduling

Backend:

backend/app/routers/dispatch.py

Frontend:

frontend/src/app/dispatch/
frontend/src/features/dispatch/

Tests:

backend/tests/test_dispatch.py

Responsibilities:

- Booking queue.
- Machine availability.
- Operator availability.
- Assignment.
- Rescheduling.
- Scheduling conflict prevention.

C3 – Sai: Field Operations & Tools

Backend:

backend/app/routers/field_tools.py

Frontend:

frontend/src/app/operator/
frontend/src/features/field-tools/

Tests:

backend/tests/test_field_tools.py

Responsibilities:

- Operator dashboard.
- Job execution.
- Hour-meter records.
- Field completion records.
- Fuel logs, if approved.
- Tool checkout and return.

C4 – Prasanth: Finance, Authentication & Integration

Backend:

backend/app/auth.py
backend/app/routers/finance.py
backend/app/notifications/

Frontend:

frontend/src/app/owner/
frontend/src/features/finance/

Tests:

backend/tests/test_finance.py

Responsibilities:

- Authentication.
- Role-based access control.
- Rate management.
- Payment records.
- Financial summaries.
- Shared integration coordination.

3. Shared Files

These files require coordination before modification.

README.md
.env.example

backend/app/main.py
backend/app/db.py
backend/app/models.py
backend/app/schemas.py
backend/app/seed.py

frontend/src/lib/api.ts
frontend/src/components/shared/

docs/
.github/

The team lead coordinates shared changes. Specific implementation tasks can be delegated through reviewed Pull Requests.

4. Rules

- Do not overwrite another developer's module.
- Do not modify shared files without discussion.
- Do not duplicate common models or API clients.
- Request shared contract changes through a Pull Request.
- Keep module tests within the assigned test files.
- Integration tests are coordinated centrally.

5. Pull Request Requirements

Every Pull Request must include:

- Summary of changes.
- Files modified.
- Tests executed.
- Screenshots for relevant UI changes.
- API or database changes.
- Known limitations.

6. Conflict Resolution

If two modules need the same shared file:

1. Discuss the change.
2. Agree on the interface.
3. Assign one person to implement the shared change.
4. Review it with affected module owners.
5. Merge before dependent work proceeds.