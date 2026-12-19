Dharti MVP – API Contracts

1. Purpose

This document defines how the frontend and backend modules communicate.

No developer should independently invent shared API formats.

2. API Conventions

Proposed base path:

/api/v1

HTTP methods:

Method| Purpose
GET| Retrieve records
POST| Create records
PUT| Replace a record
PATCH| Update selected fields
DELETE| Delete a record where permitted

JSON is the default request and response format.

3. Common Response Convention

Proposed successful response:

{
  "success": true,
  "data": {},
  "message": "Operation completed"
}

Proposed error response:

{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input"
  }
}

The team must approve the final response convention before endpoint implementation.

4. Farmer Intake – C1

Proposed endpoints:

POST   /api/v1/farmers
GET    /api/v1/farmers
GET    /api/v1/farmers/{farmer_id}
PATCH  /api/v1/farmers/{farmer_id}

POST   /api/v1/fields
GET    /api/v1/farmers/{farmer_id}/fields

POST   /api/v1/bookings
GET    /api/v1/bookings/{booking_id}

5. Dispatch & Scheduling – C2

Proposed endpoints:

GET    /api/v1/dispatch/queue
GET    /api/v1/machines
GET    /api/v1/operators

POST   /api/v1/assignments
PATCH  /api/v1/assignments/{assignment_id}
POST   /api/v1/bookings/{booking_id}/reschedule
POST   /api/v1/bookings/{booking_id}/cancel

6. Field Operations & Tools – C3

Proposed endpoints:

GET    /api/v1/operator/jobs
POST   /api/v1/jobs/{job_id}/start
POST   /api/v1/jobs/{job_id}/complete

POST   /api/v1/jobs/{job_id}/hour-meter
POST   /api/v1/jobs/{job_id}/fuel-logs

GET    /api/v1/tools
POST   /api/v1/tools/{tool_id}/checkout
POST   /api/v1/tools/{tool_id}/return

7. Finance & Access Control – C4

Proposed endpoints:

POST   /api/v1/auth/login
POST   /api/v1/auth/logout
GET    /api/v1/auth/me

GET    /api/v1/rates
POST   /api/v1/payments
GET    /api/v1/payments

GET    /api/v1/finance/summary
GET    /api/v1/finance/transactions

8. Contract Rules

Before implementing an endpoint, its owner must document:

- Endpoint and HTTP method.
- Authentication requirement.
- Required permissions.
- Request fields and types.
- Validation rules.
- Success response.
- Error responses.
- Expected database effects.
- Relevant tests.

9. Important

These endpoints are proposed interface definitions, not implemented or approved APIs.

Changes to shared identifiers, request fields, response formats or booking lifecycle must be discussed before implementation.

Update this document whenever an API contract is approved or changed.