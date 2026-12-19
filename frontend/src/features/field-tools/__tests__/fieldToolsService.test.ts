import assert from "node:assert/strict";
import test from "node:test";

import {
  FieldToolsApiError,
  fieldToolsService,
  getFieldToolsFeatureFlags,
} from "../services/fieldToolsService";

test("Sprint 1 feature flags enable fuel logs and farmer confirmation by default", () => {
  const flags = getFieldToolsFeatureFlags();
  assert.equal(flags.fuelLogsEnabled, true);
  assert.equal(flags.farmerConfirmationEnabled, true);
  assert.equal(flags.evidenceRefsEnabled, false);
});

test("mock mode lists assigned jobs and completes start -> complete lifecycle", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";

  const jobs = await fieldToolsService.getOperatorJobs();
  assert.ok(jobs.length >= 2);
  const target = jobs.find((j) => j.id === "job-101");
  assert.ok(target);
  assert.equal(target.status, "assigned");

  const started = await fieldToolsService.startJob("job-101", {
    start_hour_meter: 1242.5,
    machine_condition: "good",
  });
  assert.equal(started.status, "in_progress");

  await assert.rejects(
    () =>
      fieldToolsService.completeJob("job-101", {
        completed_area: 4.5,
        end_hour_meter: 1240.0,
      }),
    (err: unknown) => err instanceof FieldToolsApiError && err.code === "INVALID_HOUR_METER"
  );

  const completed = await fieldToolsService.completeJob("job-101", {
    completed_area: 4.5,
    end_hour_meter: 1246.0,
    machine_condition: "good",
  });
  assert.equal(completed.status, "completed");
  assert.equal(completed.elapsed_hours, 3.5);

  await assert.rejects(
    () =>
      fieldToolsService.completeJob("job-101", {
        completed_area: 5.0,
        end_hour_meter: 1247.0,
      }),
    (err: unknown) => err instanceof FieldToolsApiError && err.code === "JOB_ALREADY_COMPLETED"
  );
});

test("mock mode enforces tool checkout conflicts and damaged returns", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";

  const checkout = await fieldToolsService.checkoutTool("tool-01", {
    condition_on_checkout: "good",
  });
  assert.equal(checkout.tool.status, "checked_out");

  await assert.rejects(
    () =>
      fieldToolsService.checkoutTool("tool-01", {
        condition_on_checkout: "good",
      }),
    (err: unknown) => err instanceof FieldToolsApiError && err.code === "TOOL_NOT_AVAILABLE"
  );

  const returned = await fieldToolsService.returnTool("tool-01", {
    condition_on_return: "damaged",
    notes: "Nozzle cracked",
  });
  assert.equal(returned.tool.status, "maintenance");
  assert.equal(returned.transaction.status, "returned");
});

test("live API mode sends dharti_token Bearer header and surfaces error envelope", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "false";
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;
  let capturedAuthHeader: string | null = null;

  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => (key === "dharti_token" ? "jwt-test-token" : null),
    },
  };

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    capturedAuthHeader = headers.get("Authorization");
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: "JOB_NOT_ASSIGNED",
          message: "Job is not assigned to the current operator",
        },
      }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => fieldToolsService.startJob("999", { start_hour_meter: 100 }),
      (err: unknown) => err instanceof FieldToolsApiError && err.code === "JOB_NOT_ASSIGNED"
    );
    assert.equal(capturedAuthHeader, "Bearer jwt-test-token");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";
  }
});

test("Sprint 1 Task 2: booking job-log placeholder returns pending or active job status", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";

  const pending = await fieldToolsService.getBookingJobLog("bkg-unstarted-999");
  assert.equal(pending.booking_id, "bkg-unstarted-999");
  assert.equal(pending.job_id, null);
  assert.equal(pending.status, "pending");

  const active = await fieldToolsService.getBookingJobLog("bkg-102");
  assert.equal(active.booking_id, "bkg-102");
  assert.equal(active.job_id, "job-102");
  assert.equal(active.status, "in_progress");
});

test("Sprint 2 Task 1: completeFieldJob excludes STUCK_IN_SOIL pause and blocks duplicates", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";

  // job-102 is seeded as in_progress in mockData
  const res = await fieldToolsService.completeFieldJob("job-102", {
    completed_area_acres: 3.0,
    start_hour_meter: 100.0,
    end_hour_meter: 103.5,
    pause_reason: "STUCK_IN_SOIL",
    pause_minutes: 30,
    evidence_ref: "photo-102.jpg",
    farmer_confirmed: false,
  });

  assert.equal(res.raw_hours, "3.50");
  assert.equal(res.stuck_in_soil_minutes, 30);
  assert.equal(res.billable_hours, "3.00");
  assert.equal(res.status, "PENDING_SIGN_OFF");

  await assert.rejects(
    () =>
      fieldToolsService.completeFieldJob("job-102", {
        completed_area_acres: 3.0,
        start_hour_meter: 100.0,
        end_hour_meter: 103.5,
      }),
    (err: unknown) => err instanceof FieldToolsApiError && err.code === "JOB_ALREADY_COMPLETED"
  );
});

test("Sprint 2 Task 2: recordFieldFuel validates positive liters and meter continuity", async () => {
  process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS = "true";

  const saved = await fieldToolsService.recordFieldFuel({
    machine_id: "mach-tr-01",
    job_id: "job-101",
    liters_filled: 15.5,
    hour_meter_reading: 1247.0,
    cost_inr: 1400.0,
  });
  assert.equal(saved.liters_filled, "15.50");
  assert.equal(saved.hour_meter_reading, "1247.00");
  assert.equal(saved.cost_inr, "1400.00");

  await assert.rejects(
    () =>
      fieldToolsService.recordFieldFuel({
        machine_id: "mach-tr-01",
        job_id: "job-101",
        liters_filled: 10,
        hour_meter_reading: 1246.5,
      }),
    (err: unknown) => err instanceof FieldToolsApiError && err.code === "INVALID_METER_READING"
  );
});
