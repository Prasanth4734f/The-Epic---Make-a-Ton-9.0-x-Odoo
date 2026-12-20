# DHARTI — Smart Agricultural Equipment Rental Management System

**Tagline:** *Empowering Farmers. Optimizing Machinery. Ensuring Fair Access.*

A complete, connected, real-database agricultural machinery rental management platform built for **Dharti Agri Rentals** (Indore region — 8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers, 9 small tools, 10 operators, 40 villages).

## Tech Stack

- **Frontend & Backend:** Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS
- **Database:** Built-in Node.js SQLite (`node:sqlite` `DatabaseSync`) with WAL mode, foreign keys, unique partial double-booking prevention indexes, and atomic ACID transactions (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`) — stored at `data/dharti.db`
- **Charts:** Recharts (daily, weekly, monthly, seasonal revenue + machine profitability + fleet utilization)
- **Exports:** Real PDF (`jspdf` + `jspdf-autotable`) and Excel (`.xlsx` via `xlsx`)
- **Authentication:** `crypto.scryptSync` hashed passwords + HMAC-SHA256 signed HTTP-only session cookies + role-based route authorization

## Running Locally

```bash
npm.cmd install
npm.cmd run dev
```

Open `http://localhost:3000`.

## Role Accounts (All share the same live SQLite database)

Default password for seeded accounts: `Dharti@2026`

- **Owner / Super Admin:** `owner@dharti.in` (`/owner`)
- **Rental Manager:** `manager@dharti.in` (`/manager`)
- **Equipment Operator (1–10):** `operator1@dharti.in` … `operator10@dharti.in` (`/operator`)
- **Farmer:** `farmer@dharti.in` (`/farmer`) — or register a brand-new farmer directly on the home screen!

> **Zero Fake Operational Records:** Only structural master catalogs (roles, 40 Indore villages, crops, equipment fleet, small tools, mechanics, spare parts, and initial login accounts) are seeded. All bookings, jobs, diesel logs, invoices, payments, revenue, dues, breakdowns, and rainfall readings start clean at `0` and update in real time across all four portals.

## Key Modules Implemented

1. **Module A — Smart Booking Management:** Unique farmer IDs (`FRM-XXXX`), permanent fields with configurable Bigha-to-Acre conversion, Portal/Telephone/Missed-Call/WhatsApp-Voice (manual workflow)/Sarpanch group bookings, Hindi booking confirmations.
2. **Module B — Fair Booking & Smart Allocation:** Chronological queue, audited priority overrides (original pos, new pos, reason, approver, timestamp), transactional allocation preventing double booking, travel-time estimation, 100 mm Soybean rainfall alert.
3. **Module C — Field Execution & Diesel Intelligence:** Full job lifecycle (`ASSIGNED` → `ACCEPTED` → `ON_THE_WAY` → `IN_PROGRESS` → `STUCK_IN_SOIL` → `PAUSED` → `COMPLETED` → `VERIFIED` / `DISPUTED`), offline queue sync for operators, stuck-in-soil separation, diesel anomaly flagging (>30% above expected L/hr), photo uploads to `public/uploads/`.
4. **Module D — Small-Tool Rentals & Deposits:** Checkout, return, ₹1,000 refundable deposit, damage deductions, late fees, exact refund calculation, missing-tool forfeiture.
5. **Module E — Maintenance & Breakdowns:** Engine-hour service intervals, breakdown alerts, mechanic assignment, alternative machine reallocation, spare parts IN/OUT inventory, straw reaper recommendation after combine harvester completes.
6. **Module F — Financial Management:** Automatic **GST ₹0 (Exempt)** invoices, Cash/UPI partial & full payments, farmer ledger, operator wages, loans & EMIs, 40% harvester subsidy claims (tracked separately from received income), PDF & Excel exports.
