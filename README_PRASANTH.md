Dharti MVP

1. Project Overview

Dharti is a digital platform for coordinating agricultural machinery, equipment, operators, farmer bookings, field operations, and payments.

The platform aims to simplify agricultural service management across farmers and villages while helping the owner monitor operations and finances.

2. Project Objectives

- Maintain farmer and field records.
- Manage agricultural machinery and equipment.
- Record and coordinate farmer service bookings.
- Assign machines and operators.
- Track field operations and job completion.
- Manage equipment checkout and returns.
- Maintain service rates and payment records.
- Provide operational and financial visibility to the owner.

3. Core Modules

Module| Responsibility| Owner
Farmer Intake| Farmer, field and booking registration| C1 – Harshitha
Dispatch & Scheduling| Booking queue, machine and operator assignment| C2 – Krishna
Field Operations & Tools| Job execution, usage records and tool tracking| C3 – Sai
Finance & Access Control| Payments, financial summaries, authentication and RBAC| C4 – Prasanth

4. Proposed Technology Stack

Subject to team approval:

- Frontend: Next.js, TypeScript and Tailwind CSS
- Backend: Python FastAPI
- Database: PostgreSQL
- ORM: SQLAlchemy
- Migrations: Alembic
- Validation: Pydantic
- Testing: Pytest, Vitest and Playwright
- API documentation: OpenAPI

Do not independently replace shared technologies.

5. Repository Structure

dharti-mvp/
├── README.md
├── .gitignore
├── .env.example
├── docs/
├── backend/
├── frontend/
└── .github/

See "docs/ARCHITECTURE.md" for the detailed structure.

6. Development Setup

Prerequisites:

- Git
- Python (version to be agreed)
- Node.js LTS (version to be agreed)
- npm
- PostgreSQL

Clone the repository:

git clone <GITHUB_REPOSITORY_URL>
cd dharti-mvp

Backend and frontend installation instructions will be added after the shared project skeleton is approved.

7. Environment Variables

Use ".env.example" as the reference.

Create local environment files for development. Never commit real passwords, API keys, database credentials or tokens.

8. Team Responsibilities

Each developer must work within their assigned module and ownership boundaries.

Shared files such as database models, schemas, authentication interfaces, API contracts and common frontend utilities require coordination before modification.

9. Git Workflow

1. Pull the latest "main" branch.
2. Create a feature branch.
3. Work only on assigned files unless a shared change is approved.
4. Run relevant tests.
5. Commit changes with meaningful messages.
6. Open a Pull Request.
7. Obtain review before merging into "main".

Suggested branch naming:

feature/farmer-intake
feature/dispatch
feature/field-operations
feature/finance-auth

10. Quality Rules

- Do not commit secrets.
- Do not bypass validation.
- Do not duplicate shared business logic.
- Do not independently change shared database contracts.
- Write tests for implemented features.
- Handle errors and loading states.
- Keep documentation updated.
- Do not merge untested code.

11. Project Status

Initial shared repository setup.

Implementation begins after the team approves the requirements, architecture, API contracts and database design.

12. Important Documents

- "docs/REQUIREMENTS.md"
- "docs/ARCHITECTURE.md"
- "docs/API_CONTRACTS.md"
- "docs/DATABASE_SCHEMA.md"
- "docs/FILE_OWNERSHIP.md"
- "docs/INTEGRATION_STATUS.md"