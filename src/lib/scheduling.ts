import type { DatabaseSync } from "node:sqlite";

export const TRAVEL_BUFFER_MINS = 30;

/**
 * Real-world field work rates (hours per acre) for Indore / Malwa soil conditions.
 * Single source of truth shared by UI duration estimator, /api/bookings/predict, and POST /api/bookings.
 */
export const HOURS_PER_ACRE: Record<string, number> = {
  TRACTOR: 1.5,       // Tractor + Rotavator (~0.67 ac/hr)
  SEED_DRILL: 1.0,    // Seed Drill (~1.0 ac/hr)
  HARVESTER: 0.75,    // Combine Harvester (~1.33 ac/hr)
  STRAW_REAPER: 1.0,  // Straw Reaper (~1.0 ac/hr)
};

export function getHoursPerAcre(categoryCode?: string | null): number {
  if (!categoryCode) return 1.0;
  return HOURS_PER_ACRE[categoryCode.toUpperCase()] ?? 1.0;
}

export function estimateDurationHours(categoryCode: string | null | undefined, areaAcres: number): number {
  const acres = Math.max(0.5, Number(areaAcres) || 1);
  const hrsPerAcre = getHoursPerAcre(categoryCode);
  return Math.max(0.5, Math.round(acres * hrsPerAcre * 2) / 2);
}

export function estimateDurationMins(categoryCode: string | null | undefined, areaAcres: number): number {
  return Math.max(30, Math.round(estimateDurationHours(categoryCode, areaAcres) * 60));
}

export function parseTimeToMins(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 8 * 60;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function minsToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function extractBookingWindow(
  notes: string | null | undefined,
  estimatedUnits: number = 2
): { startMins: number; endMins: number; startStr: string; endStr: string } {
  const m = String(notes || "").match(/\[Time:\s*(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
  if (m) {
    const startMins = parseTimeToMins(m[1]);
    let endMins = parseTimeToMins(m[2]);
    if (endMins <= startMins) endMins = Math.min(23 * 60 + 59, startMins + 90);
    return { startMins, endMins, startStr: m[1], endStr: m[2] };
  }
  const startMins = 8 * 60;
  const durMins = Math.max(60, Math.round((estimatedUnits || 2) * 60));
  const endMins = Math.min(22 * 60, startMins + durMins);
  return {
    startMins,
    endMins,
    startStr: minsToTime(startMins),
    endStr: minsToTime(endMins),
  };
}

export function windowsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
  bufferMins: number = 30
): boolean {
  return aStart < bEnd + bufferMins && bStart < aEnd + bufferMins;
}

export interface AvailabilityPrediction {
  availableNow: boolean;
  freeCount: number;
  totalCount: number;
  queueCount: number;
  expectedAvailableTime: string;
  expectedDate: string;
}

export function predictCategoryAvailability(
  db: DatabaseSync,
  params: {
    categoryId: number;
    preferredDate: string;
    startMins: number;
    durationMins: number;
    travelBufferMins?: number;
  }
): AvailabilityPrediction {
  const buffer = params.travelBufferMins ?? 30;
  const machines = db.prepare(`
    SELECT id FROM equipment
    WHERE category_id = ? AND status NOT IN ('BREAKDOWN', 'MAINTENANCE', 'RETIRED')
    ORDER BY id ASC
  `).all(params.categoryId) as Array<{ id: number }>;

  const totalCount = machines.length;
  if (totalCount === 0) {
    return {
      availableNow: false,
      freeCount: 0,
      totalCount: 0,
      queueCount: 0,
      expectedAvailableTime: "08:00",
      expectedDate: params.preferredDate,
    };
  }

  // Build per-machine busy intervals from ACTIVE allocations on preferredDate
  const machineBusy = new Map<number, Array<{ start: number; end: number; buffer: number }>>();
  for (const m of machines) machineBusy.set(m.id, []);

  const allocRows = db.prepare(`
    SELECT ma.equipment_id, ma.travel_time_mins, b.notes, b.estimated_units
    FROM machine_allocations ma
    JOIN bookings b ON b.id = ma.booking_id
    LEFT JOIN job_executions je ON je.booking_id = b.id
    WHERE b.category_id = ? AND ma.scheduled_date = ? AND ma.status = 'ACTIVE'
      AND (je.status IS NULL OR je.status NOT IN ('COMPLETED', 'VERIFIED', 'CANCELLED'))
  `).all(params.categoryId, params.preferredDate) as Array<{
    equipment_id: number; travel_time_mins: number; notes: string | null; estimated_units: number;
  }>;

  for (const row of allocRows) {
    const win = extractBookingWindow(row.notes, row.estimated_units);
    const list = machineBusy.get(row.equipment_id);
    if (list) list.push({ start: win.startMins, end: win.endMins, buffer: row.travel_time_mins || buffer });
  }

  // Simulate FIFO queued/waiting bookings on the same date onto the earliest-free machine
  const queuedRows = db.prepare(`
    SELECT b.id, b.notes, b.estimated_units
    FROM bookings b
    LEFT JOIN booking_queue q ON q.booking_id = b.id
    WHERE b.category_id = ? AND b.preferred_date = ? AND b.status IN ('QUEUED', 'WAITING')
    ORDER BY COALESCE(q.queue_position, 99999) ASC, b.created_at ASC
  `).all(params.categoryId, params.preferredDate) as Array<{
    id: number; notes: string | null; estimated_units: number;
  }>;

  for (const q of queuedRows) {
    const win = extractBookingWindow(q.notes, q.estimated_units);
    let placed = false;
    for (const m of machines) {
      const list = machineBusy.get(m.id)!;
      const conflict = list.some((b) => windowsOverlap(win.startMins, win.endMins, b.start, b.end, Math.max(buffer, b.buffer)));
      if (!conflict) {
        list.push({ start: win.startMins, end: win.endMins, buffer });
        placed = true;
        break;
      }
    }
    if (!placed) {
      // Push onto the machine that finishes earliest
      let bestMachine = machines[0].id;
      let earliestEnd = Infinity;
      for (const m of machines) {
        const list = machineBusy.get(m.id)!;
        const maxEnd = list.reduce((acc, b) => Math.max(acc, b.end + b.buffer), 8 * 60);
        if (maxEnd < earliestEnd) {
          earliestEnd = maxEnd;
          bestMachine = m.id;
        }
      }
      const dur = win.endMins - win.startMins;
      machineBusy.get(bestMachine)!.push({ start: earliestEnd, end: earliestEnd + dur, buffer });
    }
  }

  const reqStart = params.startMins;
  const reqEnd = params.startMins + Math.max(30, params.durationMins);

  let freeCount = 0;
  for (const m of machines) {
    const list = machineBusy.get(m.id)!;
    const conflict = list.some((b) => windowsOverlap(reqStart, reqEnd, b.start, b.end, Math.max(buffer, b.buffer)));
    if (!conflict) freeCount++;
  }

  if (freeCount > 0) {
    return {
      availableNow: true,
      freeCount,
      totalCount,
      queueCount: queuedRows.length,
      expectedAvailableTime: minsToTime(reqStart),
      expectedDate: params.preferredDate,
    };
  }

  // Predict earliest available slot on preferredDate
  let earliestFreeMins = Infinity;
  for (const m of machines) {
    const list = [...machineBusy.get(m.id)!].sort((a, b) => a.start - b.start);
    let candidate = Math.max(reqStart, 6 * 60);
    for (const b of list) {
      if (windowsOverlap(candidate, candidate + params.durationMins, b.start, b.end, Math.max(buffer, b.buffer))) {
        candidate = Math.max(candidate, b.end + Math.max(buffer, b.buffer));
      }
    }
    if (candidate < earliestFreeMins) earliestFreeMins = candidate;
  }

  if (earliestFreeMins <= 19 * 60) {
    return {
      availableNow: false,
      freeCount: 0,
      totalCount,
      queueCount: queuedRows.length,
      expectedAvailableTime: minsToTime(earliestFreeMins),
      expectedDate: params.preferredDate,
    };
  }

  // All slots full for preferredDate -> suggest next day 08:00
  const nextD = new Date(`${params.preferredDate}T00:00:00`);
  nextD.setDate(nextD.getDate() + 1);
  return {
    availableNow: false,
    freeCount: 0,
    totalCount,
    queueCount: queuedRows.length,
    expectedAvailableTime: "08:00",
    expectedDate: nextD.toISOString().slice(0, 10),
  };
}
