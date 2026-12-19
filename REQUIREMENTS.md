Dharti MVP – Requirements

1. Purpose

This document defines the functional scope and shared requirements of the Dharti MVP.

All developers must use this document as the common reference when implementing their modules.

2. Business Context

The platform is intended to support agricultural service operations involving farmers, villages, machinery, operators and equipment.

The initial project context describes approximately:

- 1,200 farmers
- 40 villages
- 8 tractors
- 5 seed drills
- 2 combine harvesters
- 2 straw reapers
- 10 operators

These are planning figures and should be verified before production use.

3. Functional Requirements

3.1 Farmer Intake – C1

- Register farmers.
- Store farmer contact information.
- Register village and field details.
- Record field area.
- Support agreed area units and conversions.
- Create individual and group booking requests.
- Maintain booking information.
- Support booking capture through approved communication channels.

3.2 Dispatch & Scheduling – C2

- View booking requests.
- Maintain booking queues.
- View machine availability.
- View operator availability.
- Assign machines and operators.
- Prevent conflicting assignments.
- Support rescheduling and cancellation.
- Record relevant scheduling information.

3.3 Field Operations & Tools – C3

- Display assigned jobs to operators.
- Record job start and completion.
- Record machine hour-meter readings where applicable.
- Record completed field area.
- Record fuel usage where required.
- Track small-tool checkout and return.
- Record equipment condition and relevant evidence.

3.4 Finance & Access Control – C4

- Maintain approved service rates.
- Generate service charge calculations.
- Record payments.
- Support approved payment methods.
- Display financial summaries.
- Implement authentication.
- Enforce role-based access control.
- Support owner-level financial visibility.

4. Shared Requirements

- All modules must use consistent farmer, booking, machine and operator identifiers.
- All modules must follow approved API contracts.
- Database changes must use migrations.
- User input must be validated.
- Important operations must handle errors safely.
- Access to protected operations must be authorized.
- Financial and operational records must be traceable.

5. Initial Rate Information

The following rates appear in the initial project assessment and must be confirmed by the business owner before production use.

Service| Reported rate
Tractor rotavator| ₹1,000/hour
Seed drill| ₹900/acre
Combine harvester| ₹2,000/acre
Small tools| ₹300/day
Straw reaper| TBD

Do not treat unconfirmed rates as final billing rules.

6. Decisions Requiring Confirmation

- District-specific bigha-to-acre conversion.
- Straw reaper service rate.
- Billing policy for incomplete or difficult field jobs.
- Tax and invoice treatment.
- Booking queue priority and fairness.
- Whether tractor and implement assignment must be atomic.
- Travel-time calculation and scheduling buffer.
- Photo and voice evidence storage.
- Tool deposit, late-return and damage policies.
- Exact payment reconciliation rules.

7. Scope Control

A requirement must not be treated as approved merely because it appears in a proposed design or assessment report.

New requirements and changes must be documented and approved by the team lead and relevant stakeholders.

8. Acceptance Criteria

A feature is ready for integration only when:

- Its agreed functionality is implemented.
- Input validation is present.
- Authorization is enforced where applicable.
- Relevant tests pass.
- API contracts are followed.
- Errors are handled.
- Documentation is updated.
- The feature is reviewed through a Pull Request.