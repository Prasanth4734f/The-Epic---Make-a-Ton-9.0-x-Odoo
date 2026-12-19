import {
  INITIAL_MOCK_JOBS,
  INITIAL_MOCK_TOOLS,
  MOCK_CURRENT_OPERATOR_ID,
} from "./mockData";
import type {
  ApiEnvelope,
  AssignedJob,
  FieldFuelCreateRequest,
  FieldFuelResponse,
  FieldJobCompleteRequest,
  FieldJobCompleteResponse,
  FieldToolsFeatureFlags,
  FuelLogCreateRequest,
  FuelLogRecord,
  HourMeterCreateRequest,
  HourMeterRecord,
  JobCompleteRequest,
  JobLogPlaceholder,
  JobStartRequest,
  ToolActionResponse,
  ToolCheckoutRequest,
  ToolRecord,
  ToolReturnRequest,
  ToolTransactionRecord,
} from "../types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ??
  "http://localhost:8000/api/v1";

let runtimeMockOverride: boolean | null = null;

export function setMockModeOverride(enabled: boolean | null): void {
  runtimeMockOverride = enabled;
}

export function getFieldToolsFeatureFlags(): FieldToolsFeatureFlags {
  return {
    fuelLogsEnabled: process.env.NEXT_PUBLIC_ENABLE_FUEL_LOGS !== "false",
    farmerConfirmationEnabled:
      process.env.NEXT_PUBLIC_ENABLE_FARMER_CONFIRMATION !== "false",
    evidenceRefsEnabled: process.env.NEXT_PUBLIC_ENABLE_EVIDENCE_REFS === "true",
    // Default to isolated mock mode when Dispatch/Auth backend is not wired yet
    useMockData:
      runtimeMockOverride !== null
        ? runtimeMockOverride
        : process.env.NEXT_PUBLIC_USE_MOCK_FIELD_TOOLS !== "false",
  };
}

export class FieldToolsApiError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "FieldToolsApiError";
    this.code = code;
  }
}

function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage.getItem("dharti_token");
  } catch {
    return null;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredAuthToken();
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  const payload = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !payload.success) {
    const err =
      "error" in payload
        ? payload.error
        : { code: "HTTP_ERROR", message: `Request failed with status ${response.status}` };
    throw new FieldToolsApiError(err.code, err.message);
  }
  return payload.data;
}

class MockFieldToolsStore {
  private jobs: AssignedJob[] = structuredClone(INITIAL_MOCK_JOBS);
  private tools: ToolRecord[] = structuredClone(INITIAL_MOCK_TOOLS);

  listJobs(): AssignedJob[] {
    return structuredClone(this.jobs);
  }

  getBookingJobLog(bookingId: string): JobLogPlaceholder {
    const job = this.jobs.find((item) => item.booking_id === bookingId);
    if (!job) {
      return {
        booking_id: bookingId,
        job_id: null,
        assignment_id: null,
        status: "pending",
        message: "No field operation started yet",
      };
    }
    return {
      booking_id: bookingId,
      job_id: job.id,
      assignment_id: job.assignment_id,
      status: job.status,
      message: `Job is currently ${job.status}`,
      started_at: job.started_at ?? null,
      completed_at: job.completed_at ?? null,
      completed_area: job.completed_area ?? null,
      area_unit: job.area_unit ?? null,
      farmer_confirmed: job.farmer_confirmed ?? null,
    };
  }

  startJob(jobId: string, payload: JobStartRequest): AssignedJob {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) {
      throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${jobId}' not found`);
    }
    if (job.status !== "assigned") {
      throw new FieldToolsApiError("INVALID_JOB_STATE", "Job is not in assigned state");
    }
    if (job.machine.hour_meter_required && payload.start_hour_meter === undefined) {
      throw new FieldToolsApiError("HOUR_METER_REQUIRED", "Start hour-meter reading is required");
    }
    if (
      payload.start_hour_meter !== undefined &&
      job.machine.last_hour_meter !== undefined &&
      job.machine.last_hour_meter !== null &&
      payload.start_hour_meter < job.machine.last_hour_meter
    ) {
      throw new FieldToolsApiError(
        "INVALID_HOUR_METER",
        `Start reading cannot be below ${job.machine.last_hour_meter}`
      );
    }

    const startedAt = payload.started_at ?? new Date().toISOString();
    job.status = "in_progress";
    job.started_at = startedAt;
    job.machine_condition_start = payload.machine_condition ?? job.machine_condition_start;
    if (payload.notes) {
      job.notes = payload.notes;
    }
    if (payload.start_hour_meter !== undefined) {
      job.start_hour_meter = payload.start_hour_meter;
      job.hour_meter_records.push({
        id: `hm-${Date.now()}`,
        job_id: job.id,
        machine_id: job.machine.id,
        recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
        reading_type: "start",
        reading_value: payload.start_hour_meter,
        recorded_at: startedAt,
        notes: payload.notes,
      });
    }
    return structuredClone(job);
  }

  completeJob(jobId: string, payload: JobCompleteRequest): AssignedJob {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) {
      throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${jobId}' not found`);
    }
    if (job.status === "completed") {
      throw new FieldToolsApiError("JOB_ALREADY_COMPLETED", "Job has already been completed");
    }
    if (job.status !== "in_progress") {
      throw new FieldToolsApiError("JOB_NOT_STARTED", "Job must be started before completion");
    }
    if (payload.completed_area <= 0) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "Completed area must be greater than zero");
    }
    if (job.machine.hour_meter_required && payload.end_hour_meter === undefined) {
      throw new FieldToolsApiError("HOUR_METER_REQUIRED", "End hour-meter reading is required");
    }
    if (
      payload.end_hour_meter !== undefined &&
      job.start_hour_meter !== undefined &&
      job.start_hour_meter !== null &&
      payload.end_hour_meter < job.start_hour_meter
    ) {
      throw new FieldToolsApiError(
        "INVALID_HOUR_METER",
        "End hour-meter cannot be less than start reading"
      );
    }

    const completedAt = payload.completed_at ?? new Date().toISOString();
    job.status = "completed";
    job.completed_at = completedAt;
    job.completed_area = payload.completed_area;
    job.area_unit = payload.area_unit ?? job.field.area_unit;
    job.machine_condition_end = payload.machine_condition ?? job.machine_condition_end;
    if (payload.end_hour_meter !== undefined) {
      job.end_hour_meter = payload.end_hour_meter;
      if (job.start_hour_meter !== undefined && job.start_hour_meter !== null) {
        job.elapsed_hours = Number((payload.end_hour_meter - job.start_hour_meter).toFixed(2));
      }
      job.hour_meter_records.push({
        id: `hm-${Date.now()}`,
        job_id: job.id,
        machine_id: job.machine.id,
        recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
        reading_type: "end",
        reading_value: payload.end_hour_meter,
        recorded_at: completedAt,
        notes: payload.notes,
      });
    }
    if (payload.farmer_confirmed !== undefined) {
      job.farmer_confirmed = payload.farmer_confirmed;
      job.farmer_confirmation_note = payload.farmer_confirmation_note;
    }
    if (payload.evidence_refs) {
      job.evidence_refs = payload.evidence_refs;
    }
    if (payload.notes) {
      job.notes = payload.notes;
    }
    return structuredClone(job);
  }

  completeFieldJob(
    jobId: string,
    payload: FieldJobCompleteRequest
  ): FieldJobCompleteResponse {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) {
      throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${jobId}' not found`);
    }
    if (job.status === "completed") {
      throw new FieldToolsApiError("JOB_ALREADY_COMPLETED", "Job has already been completed");
    }
    if (job.status !== "in_progress") {
      throw new FieldToolsApiError("JOB_NOT_STARTED", "Job must be in progress before completion");
    }
    if (!Number.isFinite(payload.completed_area_acres) || payload.completed_area_acres <= 0) {
      throw new FieldToolsApiError(
        "VALIDATION_ERROR",
        "completed_area_acres must be greater than zero"
      );
    }

    const startMeter =
      payload.start_hour_meter !== undefined ? payload.start_hour_meter : job.start_hour_meter;
    const endMeter =
      payload.end_hour_meter !== undefined ? payload.end_hour_meter : job.end_hour_meter;

    if (
      job.machine.hour_meter_required &&
      (startMeter === undefined || startMeter === null || endMeter === undefined || endMeter === null)
    ) {
      throw new FieldToolsApiError(
        "HOUR_METER_REQUIRED",
        "start_hour_meter and end_hour_meter are required for this machine"
      );
    }
    if (
      startMeter !== undefined &&
      startMeter !== null &&
      endMeter !== undefined &&
      endMeter !== null &&
      endMeter < startMeter
    ) {
      throw new FieldToolsApiError(
        "INVALID_HOUR_METER",
        "end_hour_meter cannot be less than start_hour_meter"
      );
    }

    const completedAt = payload.completed_at ?? new Date().toISOString();
    // Compute in integer cents/hundredths of an hour to avoid float drift
    let rawHundredths = 0;
    if (
      startMeter !== undefined &&
      startMeter !== null &&
      endMeter !== undefined &&
      endMeter !== null
    ) {
      rawHundredths = Math.round((endMeter - startMeter) * 100);
    } else if (job.started_at) {
      const secs = Math.max(
        0,
        (new Date(completedAt).getTime() - new Date(job.started_at).getTime()) / 1000
      );
      rawHundredths = Math.round((secs / 3600) * 100);
    }

    const pauseMinutes = payload.pause_minutes ?? 0;
    if (pauseMinutes < 0) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "pause_minutes cannot be negative");
    }
    const pauseHundredths = Math.round((pauseMinutes / 60) * 100);
    if (pauseMinutes > 0 && pauseHundredths > rawHundredths) {
      throw new FieldToolsApiError(
        "INVALID_PAUSE_DURATION",
        "pause_minutes cannot exceed raw job duration"
      );
    }

    const pauseReason = payload.pause_reason ? payload.pause_reason.trim().toUpperCase() : null;
    const stuckMinutes = pauseReason === "STUCK_IN_SOIL" ? pauseMinutes : 0;
    const excludedHundredths = Math.round((stuckMinutes / 60) * 100);
    const billableHundredths = Math.max(0, rawHundredths - excludedHundredths);

    job.status = "completed";
    job.completed_at = completedAt;
    job.completed_area = Number(payload.completed_area_acres.toFixed(2));
    job.area_unit = "acre";
    if (startMeter !== undefined && startMeter !== null) {
      job.start_hour_meter = Number(startMeter.toFixed(2));
    }
    if (endMeter !== undefined && endMeter !== null) {
      job.end_hour_meter = Number(endMeter.toFixed(2));
    }
    job.elapsed_hours = Number((billableHundredths / 100).toFixed(2));
    if (payload.farmer_confirmed !== undefined) {
      job.farmer_confirmed = payload.farmer_confirmed;
    }
    if (payload.evidence_ref) {
      job.evidence_refs = [payload.evidence_ref.trim()];
    }
    if (payload.notes) {
      job.notes = payload.notes;
    }

    return {
      job_id: job.id,
      booking_id: job.booking_id,
      assignment_id: job.assignment_id,
      status: payload.farmer_confirmed ? "COMPLETED" : "PENDING_SIGN_OFF",
      completed_at: completedAt,
      completed_area_acres: payload.completed_area_acres.toFixed(2),
      start_hour_meter:
        startMeter !== undefined && startMeter !== null ? startMeter.toFixed(2) : null,
      end_hour_meter:
        endMeter !== undefined && endMeter !== null ? endMeter.toFixed(2) : null,
      raw_hours: (rawHundredths / 100).toFixed(2),
      pause_reason: pauseReason,
      pause_minutes: pauseMinutes,
      stuck_in_soil_minutes: stuckMinutes,
      billable_hours: (billableHundredths / 100).toFixed(2),
      evidence_ref: payload.evidence_ref?.trim() || null,
      farmer_confirmed: Boolean(payload.farmer_confirmed),
      notes: payload.notes ?? null,
    };
  }

  recordHourMeter(jobId: string, payload: HourMeterCreateRequest): HourMeterRecord {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) {
      throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${jobId}' not found`);
    }
    if (job.status === "completed" || job.status === "cancelled") {
      throw new FieldToolsApiError("INVALID_JOB_STATE", "Cannot add readings to closed job");
    }
    if (payload.reading_value < 0) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "Hour-meter reading cannot be negative");
    }
    const priorValues = job.hour_meter_records.map((r) => r.reading_value);
    const maxPrior = priorValues.length > 0 ? Math.max(...priorValues) : job.machine.last_hour_meter ?? 0;
    if (payload.reading_value < maxPrior) {
      throw new FieldToolsApiError(
        "INVALID_HOUR_METER",
        `Reading (${payload.reading_value}) cannot be less than prior reading (${maxPrior})`
      );
    }

    const record: HourMeterRecord = {
      id: `hm-${Date.now()}`,
      job_id: job.id,
      machine_id: job.machine.id,
      recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
      reading_type: payload.reading_type,
      reading_value: payload.reading_value,
      recorded_at: payload.recorded_at ?? new Date().toISOString(),
      notes: payload.notes,
    };
    job.hour_meter_records.push(record);
    if (payload.reading_type === "start") {
      job.start_hour_meter = payload.reading_value;
    } else if (payload.reading_type === "end") {
      job.end_hour_meter = payload.reading_value;
    }
    return structuredClone(record);
  }

  recordFuelLog(jobId: string, payload: FuelLogCreateRequest): FuelLogRecord {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) {
      throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${jobId}' not found`);
    }
    if (payload.liters <= 0) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "Fuel liters must be greater than zero");
    }
    const record: FuelLogRecord = {
      id: `fuel-${Date.now()}`,
      job_id: job.id,
      machine_id: job.machine.id,
      recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
      liters: payload.liters,
      hour_meter_at_refuel: payload.hour_meter_at_refuel,
      logged_at: payload.logged_at ?? new Date().toISOString(),
      notes: payload.notes,
    };
    job.fuel_logs.push(record);
    return structuredClone(record);
  }

  recordFieldFuel(payload: FieldFuelCreateRequest): FieldFuelResponse {
    if (!Number.isFinite(payload.liters_filled) || payload.liters_filled <= 0) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "liters_filled must be greater than zero");
    }
    if (!Number.isFinite(payload.hour_meter_reading) || payload.hour_meter_reading < 0) {
      throw new FieldToolsApiError(
        "INVALID_METER_READING",
        "hour_meter_reading cannot be negative"
      );
    }
    if (
      payload.cost_inr !== undefined &&
      payload.cost_inr !== null &&
      (!Number.isFinite(payload.cost_inr) || payload.cost_inr < 0)
    ) {
      throw new FieldToolsApiError("VALIDATION_ERROR", "cost_inr cannot be negative");
    }

    const matchingJobs = this.jobs.filter((j) => j.machine.id === payload.machine_id);
    if (matchingJobs.length === 0) {
      throw new FieldToolsApiError(
        "MACHINE_NOT_FOUND",
        `Machine '${payload.machine_id}' not found`
      );
    }

    let linkedJob: AssignedJob | undefined;
    if (payload.job_id) {
      linkedJob = this.jobs.find((j) => j.id === payload.job_id);
      if (!linkedJob) {
        throw new FieldToolsApiError("JOB_NOT_FOUND", `Job '${payload.job_id}' not found`);
      }
      if (linkedJob.machine.id !== payload.machine_id) {
        throw new FieldToolsApiError(
          "VALIDATION_ERROR",
          "job_id does not belong to the specified machine_id"
        );
      }
    }

    const readings: number[] = [];
    for (const j of matchingJobs) {
      if (j.machine.last_hour_meter !== undefined && j.machine.last_hour_meter !== null) {
        readings.push(j.machine.last_hour_meter);
      }
      if (j.start_hour_meter !== undefined && j.start_hour_meter !== null) {
        readings.push(j.start_hour_meter);
      }
      if (j.end_hour_meter !== undefined && j.end_hour_meter !== null) {
        readings.push(j.end_hour_meter);
      }
      for (const fl of j.fuel_logs) {
        if (fl.hour_meter_at_refuel !== undefined && fl.hour_meter_at_refuel !== null) {
          readings.push(fl.hour_meter_at_refuel);
        }
      }
    }
    const maxMeter = readings.length > 0 ? Math.max(...readings) : null;
    if (maxMeter !== null && payload.hour_meter_reading < maxMeter) {
      throw new FieldToolsApiError(
        "INVALID_METER_READING",
        `hour_meter_reading (${payload.hour_meter_reading.toFixed(2)}) cannot be less than previous reading (${maxMeter.toFixed(2)})`
      );
    }

    const loggedAt = payload.recorded_at ?? new Date().toISOString();
    const logId = `fuel-${Date.now()}`;
    if (linkedJob) {
      linkedJob.fuel_logs.push({
        id: logId,
        job_id: linkedJob.id,
        machine_id: payload.machine_id,
        recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
        liters: Number(payload.liters_filled.toFixed(2)),
        hour_meter_at_refuel: Number(payload.hour_meter_reading.toFixed(2)),
        cost_inr:
          payload.cost_inr !== undefined && payload.cost_inr !== null
            ? Number(payload.cost_inr.toFixed(2))
            : null,
        logged_at: loggedAt,
        notes: payload.notes ?? null,
      });
    }

    return {
      fuel_log_id: logId,
      machine_id: payload.machine_id,
      job_id: payload.job_id ?? null,
      liters_filled: payload.liters_filled.toFixed(2),
      hour_meter_reading: payload.hour_meter_reading.toFixed(2),
      cost_inr:
        payload.cost_inr !== undefined && payload.cost_inr !== null
          ? payload.cost_inr.toFixed(2)
          : null,
      recorded_at: loggedAt,
      recorded_by_user_id: MOCK_CURRENT_OPERATOR_ID,
      notes: payload.notes ?? null,
    };
  }

  listTools(): ToolRecord[] {
    return structuredClone(this.tools);
  }

  checkoutTool(toolId: string, payload: ToolCheckoutRequest): ToolActionResponse {
    const tool = this.tools.find((item) => item.id === toolId);
    if (!tool) {
      throw new FieldToolsApiError("TOOL_NOT_FOUND", `Tool '${toolId}' not found`);
    }
    if (tool.status !== "available") {
      throw new FieldToolsApiError("TOOL_NOT_AVAILABLE", "Tool is not available for checkout");
    }
    const now = new Date().toISOString();
    tool.status = "checked_out";
    tool.current_condition = payload.condition_on_checkout;
    tool.checked_out_by_operator_id = MOCK_CURRENT_OPERATOR_ID;
    tool.checked_out_at = now;
    tool.active_job_id = payload.job_id ?? null;

    const tx: ToolTransactionRecord = {
      id: `tx-${Date.now()}`,
      tool_id: tool.id,
      operator_id: MOCK_CURRENT_OPERATOR_ID,
      job_id: payload.job_id ?? null,
      status: "open",
      checked_out_at: now,
      condition_on_checkout: payload.condition_on_checkout,
      checkout_notes: payload.notes,
    };
    return { tool: structuredClone(tool), transaction: tx };
  }

  returnTool(toolId: string, payload: ToolReturnRequest): ToolActionResponse {
    const tool = this.tools.find((item) => item.id === toolId);
    if (!tool) {
      throw new FieldToolsApiError("TOOL_NOT_FOUND", `Tool '${toolId}' not found`);
    }
    if (tool.status !== "checked_out") {
      throw new FieldToolsApiError("TOOL_NOT_CHECKED_OUT", "Tool is not checked out");
    }
    if (tool.checked_out_by_operator_id !== MOCK_CURRENT_OPERATOR_ID) {
      throw new FieldToolsApiError(
        "TOOL_CHECKED_OUT_BY_OTHER",
        "Tool was checked out by another operator"
      );
    }

    const now = new Date().toISOString();
    const checkoutTime = tool.checked_out_at ?? now;
    const checkoutCondition = tool.current_condition;
    tool.current_condition = payload.condition_on_return;
    tool.status = payload.condition_on_return === "damaged" ? "maintenance" : "available";
    tool.checked_out_by_operator_id = null;
    tool.checked_out_at = null;
    tool.active_job_id = null;
    if (payload.notes) {
      tool.notes = payload.notes;
    }

    const tx: ToolTransactionRecord = {
      id: `tx-${Date.now()}`,
      tool_id: tool.id,
      operator_id: MOCK_CURRENT_OPERATOR_ID,
      status: "returned",
      checked_out_at: checkoutTime,
      returned_at: now,
      condition_on_checkout: checkoutCondition,
      condition_on_return: payload.condition_on_return,
      return_notes: payload.notes,
    };
    return { tool: structuredClone(tool), transaction: tx };
  }
}

const mockStore = new MockFieldToolsStore();

export const fieldToolsService = {
  async getOperatorJobs(): Promise<AssignedJob[]> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.listJobs();
    }
    return requestJson<AssignedJob[]>("/operator/jobs");
  },

  async getBookingJobLog(bookingId: string): Promise<JobLogPlaceholder> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.getBookingJobLog(bookingId);
    }
    return requestJson<JobLogPlaceholder>(`/bookings/${bookingId}/job-log`);
  },

  async startJob(jobId: string, payload: JobStartRequest): Promise<AssignedJob> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.startJob(jobId, payload);
    }
    return requestJson<AssignedJob>(`/jobs/${jobId}/start`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async completeJob(jobId: string, payload: JobCompleteRequest): Promise<AssignedJob> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.completeJob(jobId, payload);
    }
    return requestJson<AssignedJob>(`/jobs/${jobId}/complete`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async completeFieldJob(
    jobId: string,
    payload: FieldJobCompleteRequest
  ): Promise<FieldJobCompleteResponse> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.completeFieldJob(jobId, payload);
    }
    return requestJson<FieldJobCompleteResponse>(`/field/jobs/${jobId}/complete`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async recordHourMeter(
    jobId: string,
    payload: HourMeterCreateRequest
  ): Promise<HourMeterRecord> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.recordHourMeter(jobId, payload);
    }
    return requestJson<HourMeterRecord>(`/jobs/${jobId}/hour-meter`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async recordFuelLog(
    jobId: string,
    payload: FuelLogCreateRequest
  ): Promise<FuelLogRecord> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.recordFuelLog(jobId, payload);
    }
    return requestJson<FuelLogRecord>(`/jobs/${jobId}/fuel-logs`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async recordFieldFuel(payload: FieldFuelCreateRequest): Promise<FieldFuelResponse> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.recordFieldFuel(payload);
    }
    return requestJson<FieldFuelResponse>("/field/fuel", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getTools(): Promise<ToolRecord[]> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.listTools();
    }
    return requestJson<ToolRecord[]>("/tools");
  },

  async checkoutTool(
    toolId: string,
    payload: ToolCheckoutRequest
  ): Promise<ToolActionResponse> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.checkoutTool(toolId, payload);
    }
    return requestJson<ToolActionResponse>(`/tools/${toolId}/checkout`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async returnTool(
    toolId: string,
    payload: ToolReturnRequest
  ): Promise<ToolActionResponse> {
    if (getFieldToolsFeatureFlags().useMockData) {
      return mockStore.returnTool(toolId, payload);
    }
    return requestJson<ToolActionResponse>(`/tools/${toolId}/return`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
