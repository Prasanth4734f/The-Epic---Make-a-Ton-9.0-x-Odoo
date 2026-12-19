Dharti MVP – Database Schema

1. Database

Proposed database: PostgreSQL.

Proposed ORM: SQLAlchemy 2.0.

Proposed migration tool: Alembic.

2. Core Entities

The following entities are expected in the initial system.

Entity| Purpose| Primary owner
User| Login and access information| C4
Farmer| Farmer information| C1
Village| Village information| C1
Field| Farmer field information| C1
Booking| Service requests| C1
Machine| Agricultural machinery| C2
Operator| Operator information| C2
Assignment| Machine and operator allocation| C2
Job| Actual field operation| C3
Tool| Small equipment inventory| C3
ToolTransaction| Tool checkout and return| C3
Rate| Approved service pricing| C4
Payment| Payment records| C4

3. Proposed Relationships

Farmer
  |
  +---- Fields
  |
  +---- Bookings
           |
           +---- Assignments
                    |
                    +---- Machine
                    |
                    +---- Operator
                    |
                    +---- Job
                             |
                             +---- Fuel Logs
                             |
                             +---- Hour Meter Records

Tool
  |
  +---- Tool Transactions

Booking / Job
  |
  +---- Payment

These relationships require technical review before implementation.

4. Common Identifier Rules

- Use consistent primary-key types across the application.
- Every related record must reference the correct parent record.
- Do not use farmer names or phone numbers as primary identifiers.
- Foreign keys must be enforced.
- Use appropriate indexes for frequently searched records.
- Store timestamps consistently, preferably in UTC.
- Display dates and times in the agreed local timezone.

The final identifier strategy must be approved centrally.

5. Data Integrity

- Prevent invalid foreign-key references.
- Validate required fields.
- Avoid duplicate assignments that violate scheduling rules.
- Maintain payment references and transaction status.
- Use database transactions for operations that must succeed or fail together.
- Protect sensitive user information.

6. Migration Rules

Every database structure change must use an Alembic migration.

Do not modify production database tables manually.

Before merging a migration:

1. Review the change.
2. Test upgrade.
3. Test downgrade where supported.
4. Verify existing data compatibility.
5. Coordinate with affected modules.

7. Decisions Pending

- Exact column definitions.
- Primary-key strategy.
- Booking and assignment lifecycle.
- Whether payments reference bookings, jobs or both.
- Historical rate handling.
- Soft deletion policy.
- Audit-log requirements.
- Field-area conversion rules.
- Tool deposit and damage records.

8. Ownership

C4 coordinates shared database design and integration.

Each module developer must submit schema requirements for their module.

No developer should independently alter shared models or migrations without coordination.

9. Status

This is an initial conceptual schema, not the final migration specification.

Final tables, columns, constraints and relationships must be approved before database implementation.