export type JobStatus = "assigned" | "in_progress" | "completed" | "cancelled";

export type EquipmentCondition = "good" | "fair" | "damaged";

export type HourMeterReadingType = "start" | "interim" | "end";

export type ToolStatus = "available" | "checked_out" | "maintenance";

export type ToolTransactionStatus = "open" | "returned";

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  message: string;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

export interface FarmerSummary {
  id: string;
  name: string;
  phone?: string | null;
}

export interface FieldSummary {
  id: string;
  village_name: string;
  area: number;
  area_unit: string;
}

export interface MachineSummary {
  id: string;
  name: string;
  machine_type: string;
  registration_no?: string | null;
  hour_meter_required: boolean;
  last_hour_meter?: number | null;
}

export interface HourMeterRecord {
  id: string;
  job_id: string;
  machine_id: string;
  recorded_by_user_id: string;
  reading_type: HourMeterReadingType;
  reading_value: number;
  recorded_at: string;
  notes?: string | null;
}

export interface FuelLogRecord {
  id: string;
  job_id?: string | null;
  machine_id: string;
  recorded_by_user_id: string;
  liters: number;
  hour_meter_at_refuel?: number | null;
  cost_inr?: number | null;
  logged_at: string;
  notes?: string | null;
}

export interface AssignedJob {
  id: string;
  assignment_id: string;
  booking_id: string;
  operator_id: string;
  service_type: string;
  scheduled_date: string;
  status: JobStatus;
  machine: MachineSummary;
  farmer: FarmerSummary;
  field: FieldSummary;
  started_at?: string | null;
  completed_at?: string | null;
  completed_area?: number | null;
  area_unit?: string | null;
  start_hour_meter?: number | null;
  end_hour_meter?: number | null;
  elapsed_hours?: number | null;
  machine_condition_start?: EquipmentCondition | null;
  machine_condition_end?: EquipmentCondition | null;
  farmer_confirmed?: boolean | null;
  farmer_confirmation_note?: string | null;
  evidence_refs: string[];
  notes?: string | null;
  hour_meter_records: HourMeterRecord[];
  fuel_logs: FuelLogRecord[];
}

export interface JobStartRequest {
  started_at?: string;
  start_hour_meter?: number;
  machine_condition?: EquipmentCondition;
  notes?: string;
}

export interface JobCompleteRequest {
  completed_at?: string;
  completed_area: number;
  area_unit?: string;
  end_hour_meter?: number;
  machine_condition?: EquipmentCondition;
  farmer_confirmed?: boolean;
  farmer_confirmation_note?: string;
  evidence_refs?: string[];
  notes?: string;
}

export interface HourMeterCreateRequest {
  reading_type: HourMeterReadingType;
  reading_value: number;
  recorded_at?: string;
  notes?: string;
}

export interface FuelLogCreateRequest {
  liters: number;
  hour_meter_at_refuel?: number;
  logged_at?: string;
  notes?: string;
}

export interface ToolRecord {
  id: string;
  tool_code: string;
  name: string;
  category: string;
  status: ToolStatus;
  current_condition: EquipmentCondition;
  checked_out_by_operator_id?: string | null;
  checked_out_at?: string | null;
  active_job_id?: string | null;
  notes?: string | null;
}

export interface ToolTransactionRecord {
  id: string;
  tool_id: string;
  operator_id: string;
  job_id?: string | null;
  status: ToolTransactionStatus;
  checked_out_at: string;
  returned_at?: string | null;
  condition_on_checkout: EquipmentCondition;
  condition_on_return?: EquipmentCondition | null;
  checkout_notes?: string | null;
  return_notes?: string | null;
}

export interface ToolCheckoutRequest {
  job_id?: string;
  condition_on_checkout: EquipmentCondition;
  notes?: string;
}

export interface ToolReturnRequest {
  condition_on_return: EquipmentCondition;
  notes?: string;
}

export interface ToolActionResponse {
  tool: ToolRecord;
  transaction: ToolTransactionRecord;
}

export interface FieldToolsFeatureFlags {
  fuelLogsEnabled: boolean;
  farmerConfirmationEnabled: boolean;
  evidenceRefsEnabled: boolean;
  useMockData: boolean;
}

export interface JobLogPlaceholder {
  booking_id: string;
  job_id?: string | null;
  assignment_id?: string | null;
  status: string;
  message: string;
  started_at?: string | null;
  completed_at?: string | null;
  completed_area?: number | null;
  area_unit?: string | null;
  raw_hours?: string | null;
  stuck_in_soil_minutes?: number;
  billable_hours?: string | null;
  fuel_liters?: string | null;
  evidence_ref?: string | null;
  farmer_confirmed?: boolean | null;
}

export interface FieldJobCompleteRequest {
  completed_area_acres: number;
  start_hour_meter?: number;
  end_hour_meter?: number;
  pause_reason?: string;
  pause_minutes?: number;
  evidence_ref?: string;
  farmer_confirmed?: boolean;
  notes?: string;
  completed_at?: string;
}

export interface FieldJobCompleteResponse {
  job_id: string;
  booking_id: string;
  assignment_id: string;
  status: string;
  completed_at: string;
  completed_area_acres: string;
  start_hour_meter?: string | null;
  end_hour_meter?: string | null;
  raw_hours: string;
  pause_reason?: string | null;
  pause_minutes: number;
  stuck_in_soil_minutes: number;
  billable_hours: string;
  evidence_ref?: string | null;
  farmer_confirmed: boolean;
  notes?: string | null;
}

export interface FieldFuelCreateRequest {
  machine_id: string;
  job_id?: string | null;
  liters_filled: number;
  hour_meter_reading: number;
  cost_inr?: number | null;
  recorded_at?: string;
  notes?: string;
}

export interface FieldFuelResponse {
  fuel_log_id: string;
  machine_id: string;
  job_id?: string | null;
  liters_filled: string;
  hour_meter_reading: string;
  cost_inr?: string | null;
  recorded_at: string;
  recorded_by_user_id: string;
  notes?: string | null;
}
