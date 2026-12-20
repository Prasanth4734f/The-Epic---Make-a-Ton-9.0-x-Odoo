export const PRICING = {
  TRACTOR_HOURLY: 1000,
  SEED_DRILL_ACRE: 900,
  HARVESTER_ACRE: 2000,
  STRAW_REAPER_ACRE: 1200,
  SMALL_TOOL_DAILY: 300,
  SMALL_TOOL_DEPOSIT: 1000,
  LATE_FEE_DAILY: 100,
  GST_RATE: 0,
  RAINFALL_THRESHOLD_MM: 100,
  HARVESTER_SUBSIDY_PCT: 40,
} as const;

export const USER_ROLES = ["OWNER", "MANAGER", "OPERATOR", "MECHANIC", "FARMER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const JOB_STATUSES = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_THE_WAY",
  "IN_PROGRESS",
  "STUCK_IN_SOIL",
  "PAUSED",
  "COMPLETED",
  "VERIFIED",
  "DISPUTED",
  "CANCELLED",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const BOOKING_SOURCES = [
  "PORTAL",
  "TELEPHONE",
  "MISSED_CALL",
  "WHATSAPP_VOICE",
  "GROUP_SARPANCH",
] as const;

export function formatINR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function statusColor(status: string): string {
  switch (status) {
    case "VERIFIED":
    case "COMPLETED":
    case "PAID":
    case "AVAILABLE":
    case "RESOLVED":
    case "RETURNED":
    case "APPROVED":
    case "RECEIVED":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "IN_PROGRESS":
    case "ALLOCATED":
    case "ASSIGNED":
    case "ACCEPTED":
    case "ON_THE_WAY":
    case "RENTED":
    case "PARTIAL":
    case "CONFIRMED":
    case "RECOVERED":
      return "bg-lime-100 text-forest-800 border-lime-300";
    case "PENDING":
    case "QUEUED":
    case "WAITING":
    case "PAUSED":
    case "UNPAID":
    case "DUE":
    case "UPCOMING":
    case "CLAIMED":
    case "OPEN":
    case "SCHEDULED":
      return "bg-amber-100 text-amber-900 border-amber-200";
    case "STUCK_IN_SOIL":
    case "BREAKDOWN":
    case "DISPUTED":
    case "OVERDUE":
    case "CRITICAL":
    case "MISSING":
    case "CANCELLED":
    case "MAINTENANCE":
    case "CHECKED_IN":
      return "bg-red-100 text-red-800 border-red-200";
    default:
      return "bg-cream-200 text-charcoal-700 border-cream-300";
  }
}

export const EQUIPMENT_IMAGES: Record<string, string> = {
  TRACTOR: "/images/tractor.jpg",
  SEED_DRILL: "/images/seed-drill.jpg",
  HARVESTER: "/images/harvester.jpg",
  STRAW_REAPER: "/images/straw-reaper.jpg",
  SMALL_TOOLS: "/images/small-tools.jpg",
  BATTERY_SPRAYER: "/images/battery-sprayer.jpg",
  WATER_PUMP: "/images/water-pump.jpg",
  POWER_WEEDER: "/images/power-weeder.jpg",
  BRUSH_CUTTER: "/images/brush-cutter.jpg",
  HERO: "/images/hero-farm.jpg",
};

export const POSSIBLE_REPAIR_TYPES = [
  "Engine Overhaul / Oil Leak",
  "Hydraulic Pump / Hose Leak",
  "Clutch Plate & Pressure Plate",
  "Brake & Differential Repair",
  "PTO Shaft & Gearbox Repair",
  "Rotavator L-Blade Replacement",
  "Tire Puncture / Replacement",
  "Battery / Alternator / Starter Electrical",
  "Radiator / Cooling Overheat",
  "Fuel Injector / Diesel Filter",
  "Seed Drill Metering / Furrow Opener",
  "Harvester Cutter Bar / Thresher Belt",
  "Steering & Front Axle Repair",
  "General Scheduled Service",
] as const;

export const INDORE_VILLAGES = [
  "Sanwer", "Depalpur", "Hatod", "Mhow", "Rau", "Betma", "Manglia", "Kampel",
  "Kshipra", "Khudel", "Simrol", "Gautampura", "Harsola", "Pigdambe", "Kanadia",
  "Barlai Jagir", "Chandrawatiganj", "Palia", "Alwasa", "Baloda Lakha",
  "Dakachya", "Dharawara", "Ghasikhedi", "Gokulpur", "Hasalpur", "Jambudi Hapsi",
  "Kalmer", "Karadiya", "Kelod Kartal", "Khedi", "Kishanganj", "Lasudia Parmar",
  "Machal", "Men", "Mordod", "Nainod", "Palda", "Pivday", "Rangwasa", "Tillor Khurd",
];
