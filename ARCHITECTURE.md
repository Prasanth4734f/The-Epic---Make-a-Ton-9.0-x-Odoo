Dharti MVP – System Architecture

1. Architecture Overview

Dharti will use a modular frontend and backend architecture.

Proposed architecture:

Users
  |
  v
Next.js Frontend
  |
  v
FastAPI Backend
  |
  +---- Farmer Intake
  |
  +---- Dispatch & Scheduling
  |
  +---- Field Operations & Tools
  |
  +---- Finance & Access Control
  |
  v
PostgreSQL Database

The architecture is proposed and must be approved before implementation.

2. Frontend

Proposed technologies:

- Next.js
- TypeScript
- Tailwind CSS

Responsibilities:

- User interfaces.
- Forms and validation feedback.
- Dashboards.
- API communication.
- Loading and error states.
- Role-based navigation.

Feature code should be organized by module.

frontend/src/
├── app/
├── features/
│   ├── intake/
│   ├── dispatch/
│   ├── field-tools/
│   └── finance/
├── components/
│   ├── shared/
│   └── ui/
├── lib/
└── types/

3. Backend

Proposed technologies:

- Python
- FastAPI
- SQLAlchemy
- Pydantic
- Alembic

Responsibilities:

- API endpoints.
- Business logic.
- Authentication and authorization.
- Database operations.
- Input validation.
- Error handling.

backend/app/
├── main.py
├── core/
├── routers/
├── models/
├── schemas/
├── services/
├── db.py
└── notifications/

The final package structure must be agreed before files are generated.

4. Database

Proposed database: PostgreSQL.

The database must maintain consistent relationships between:

- Users
- Farmers
- Villages
- Fields
- Bookings
- Machines
- Operators
- Assignments
- Field jobs
- Tools
- Payments

The approved schema will be maintained in "DATABASE_SCHEMA.md".

5. API Communication

The frontend communicates with the backend through REST APIs.

API request and response formats must be documented in "API_CONTRACTS.md".

All modules must use the same identifier formats, error conventions and response conventions.

6. Authentication and Authorization

Authentication and RBAC are centrally coordinated.

The system must distinguish approved roles and enforce permissions on the backend.

Frontend route protection alone is not sufficient.

The exact roles and permissions must be approved before implementation.

7. Shared Development Rules

The following require coordinated changes:

- Database models
- Shared schemas
- Authentication interfaces
- API contracts
- Common frontend utilities
- Shared components
- Application entry points
- CI configuration

8. Integration Principles

- Each module should remain independently understandable.
- Modules must communicate through documented interfaces.
- Avoid circular dependencies.
- Avoid duplicated business logic.
- Use migrations for database changes.
- Review shared-file changes before merging.
- Run integration tests before release.

9. Deployment

Deployment provider and environment configuration are TBD.

Production secrets must be stored in the deployment platform, not in Git.

10. Architecture Change Policy

Any major change to the approved stack, database structure or module boundaries requires team discussion and documentation updates.