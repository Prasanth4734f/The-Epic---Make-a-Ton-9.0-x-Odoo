/**
 * Shared typed API client for Dharti MVP.
 * Follows API_CONTRACTS.md response and error envelopes.
 */

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000/api/v1";

export type UserRole = "OWNER" | "DISPATCHER" | "OPERATOR" | "FARMER";
export type ServiceType =
  | "TRACTOR_ROTAVATOR"
  | "SEED_DRILL"
  | "COMBINE_HARVESTER"
  | "SMALL_TOOLS"
  | "STRAW_REAPER";
export type RateUnit = "HOUR" | "ACRE" | "DAY";
export type PaymentMethod = "CASH" | "UPI" | "MANDI_CREDIT";

export interface UserProfile {
  id: number;
  username: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  user: UserProfile;
}

export interface RateItem {
  id: number;
  service_type: ServiceType;
  unit_type: RateUnit;
  unit_rate: string;
  is_provisional: boolean;
  is_active: boolean;
  effective_from: string;
}

export interface VillageDues {
  village_id: number;
  village_name: string;
  total_billed: string;
  total_paid: string;
  outstanding_dues: string;
}

export interface MachineSummary {
  machine_id: number;
  machine_code: string;
  machine_name: string;
  service_type: ServiceType;
  jobs_completed: number;
  total_revenue: string;
  total_fuel_cost: string;
}

export interface FinanceSummary {
  total_billed: string;
  total_collected: string;
  outstanding_dues: string;
  total_fuel_cost: string;
  payment_count: number;
  by_method: Record<string, string>;
  by_village: VillageDues[];
  by_machine: MachineSummary[];
}

export interface TransactionItem {
  payment_id: number;
  booking_id: number;
  job_id: number | null;
  farmer_id: number;
  farmer_name: string;
  village_name: string;
  service_type: ServiceType;
  amount: string;
  payment_method: PaymentMethod;
  reference_note: string | null;
  created_at: string;
}

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const TOKEN_STORAGE_KEY = "dharti_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const code = json?.error?.code ?? "HTTP_ERROR";
    const message = json?.error?.message ?? `Request failed (${res.status})`;
    if (res.status === 401) {
      setStoredToken(null);
    }
    throw new ApiError(code, message, res.status);
  }

  return json.data as T;
}
