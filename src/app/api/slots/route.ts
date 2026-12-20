import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

function toMinutes(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function parseBookingWindow(notes: string | null): { start: string; end: string; startMin: number; endMin: number } | null {
  const m = String(notes || "").match(/\[TIME:(\d{1,2}:\d{2})(?:-(\d{1,2}:\d{2}))?/);
  if (!m) return null;
  const start = m[1];
  const sMin = toMinutes(start);
  if (sMin == null) return null;
  const end = m[2] || `${String(Math.min(23, Math.floor((sMin + 120) / 60))).padStart(2, "0")}:${String((sMin + 120) % 60).padStart(2, "0")}`;
  const eMin = toMinutes(end) ?? (sMin + 120);
  // Add 30 min buffer when checking overlap
  return { start, end, startMin: sMin, endMin: eMin + 30 };
}

const STANDARD_SLOTS = [
  { id: "06:00-09:00", label: "06:00 AM – 09:00 AM", start: "06:00", end: "09:00", startMin: 360, endMin: 540 },
  { id: "09:00-12:00", label: "09:00 AM – 12:00 PM", start: "09:00", end: "12:00", startMin: 540, endMin: 720 },
  { id: "12:00-15:00", label: "12:00 PM – 03:00 PM", start: "12:00", end: "15:00", startMin: 720, endMin: 900 },
  { id: "15:00-18:00", label: "03:00 PM – 06:00 PM", start: "15:00", end: "18:00", startMin: 900, endMin: 1080 },
  { id: "18:00-21:00", label: "06:00 PM – 09:00 PM", start: "18:00", end: "21:00", startMin: 1080, endMin: 1260 },
];

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const categoryId = Number(searchParams.get("category_id"));
  const date = searchParams.get("date") || new Date().toISOString().slice(0, 10);

  if (!Number.isFinite(categoryId) || categoryId <= 0) {
    return NextResponse.json({ error: "category_id is required" }, { status: 400 });
  }

  const db = getDb();
  const machines = db.prepare(`
    SELECT id, asset_code, name, status
    FROM equipment
    WHERE category_id = ? AND status NOT IN ('BREAKDOWN','MAINTENANCE','RETIRED')
    ORDER BY asset_code ASC
  `).all(categoryId) as Array<{ id: number; asset_code: string; name: string; status: string }>;

  const bookings = db.prepare(`
    SELECT b.id, b.booking_code, b.status, b.preferred_date, b.notes,
           f.name as farmer_name, fl.field_name,
           ma.equipment_id, e.asset_code as allocated_asset_code
    FROM bookings b
    JOIN farmers f ON f.id = b.farmer_id
    JOIN fields fl ON fl.id = b.field_id
    LEFT JOIN machine_allocations ma ON ma.booking_id = b.id AND ma.status = 'ACTIVE'
    LEFT JOIN equipment e ON e.id = ma.equipment_id
    WHERE b.category_id = ? AND b.preferred_date = ? AND b.status NOT IN ('CANCELLED','COMPLETED')
    ORDER BY b.created_at ASC
  `).all(categoryId, date) as Array<{
    id: number; booking_code: string; status: string; preferred_date: string; notes: string | null;
    farmer_name: string; field_name: string; equipment_id: number | null; allocated_asset_code: string | null;
  }>;

  const totalMachines = Math.max(1, machines.length);

  const slots = STANDARD_SLOTS.map((slot) => {
    let allocatedCount = 0;
    let queuedCount = 0;
    for (const b of bookings) {
      const win = parseBookingWindow(b.notes);
      const overlaps = win ? (win.startMin < slot.endMin && win.endMin > slot.startMin) : true;
      if (overlaps) {
        if (b.equipment_id) allocatedCount += 1;
        else queuedCount += 1;
      }
    }
    const usedCount = allocatedCount + queuedCount;
    const remaining = Math.max(0, totalMachines - usedCount);
    return {
      ...slot,
      totalMachines,
      allocatedCount,
      queuedCount,
      remaining,
      status: remaining > 0 ? "AVAILABLE" : "OVER",
    };
  });

  const activeBookings = bookings.map((b) => {
    const win = parseBookingWindow(b.notes);
    return {
      id: b.id,
      booking_code: b.booking_code,
      status: b.status,
      allocated_asset_code: b.allocated_asset_code,
      start_time: win?.start || "Full Day",
      end_time: win?.end || "",
      field_name: b.field_name,
    };
  });

  return NextResponse.json({
    date,
    categoryId,
    totalMachines: machines.length,
    slots,
    activeBookings,
  });
}
