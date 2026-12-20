import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { estimateDurationHours, parseTimeToMins, predictCategoryAvailability, TRAVEL_BUFFER_MINS } from "@/lib/scheduling";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const categoryId = Number(searchParams.get("category_id"));
  const preferredDate = searchParams.get("preferred_date") || new Date().toISOString().slice(0, 10);
  const startTime = searchParams.get("start_time") || "08:00";
  const areaAcres = Number(searchParams.get("area_acres") || 0);
  const rawDurationHrs = Number(searchParams.get("duration_hrs") || 0);

  if (!Number.isFinite(categoryId) || categoryId <= 0) {
    return NextResponse.json({ error: "category_id is required" }, { status: 400 });
  }

  const db = getDb();
  const cat = db.prepare("SELECT code FROM equipment_categories WHERE id = ?").get(categoryId) as { code: string } | undefined;
  const durationHrs = rawDurationHrs > 0
    ? rawDurationHrs
    : areaAcres > 0
      ? estimateDurationHours(cat?.code, areaAcres)
      : 1.5;

  const prediction = predictCategoryAvailability(db, {
    categoryId,
    preferredDate,
    startMins: parseTimeToMins(startTime),
    durationMins: Math.max(30, Math.round(durationHrs * 60)),
    travelBufferMins: TRAVEL_BUFFER_MINS,
  });

  return NextResponse.json({ prediction, durationHrs, bufferMins: TRAVEL_BUFFER_MINS });
}
