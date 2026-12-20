import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const records = db.prepare(`
    SELECT r.*, v.name as village_name, u.name as recorded_by_name
    FROM rainfall_records r
    LEFT JOIN villages v ON v.id = r.village_id
    LEFT JOIN users u ON u.id = r.recorded_by
    ORDER BY r.reading_date DESC, r.id DESC
  `).all();

  const thresholdRow = db.prepare("SELECT value FROM system_settings WHERE key = 'rainfall_threshold_mm'").get() as { value: string } | undefined;
  const threshold = Number(thresholdRow?.value || 100);
  const totalMm = (db.prepare("SELECT COALESCE(SUM(rainfall_mm), 0) as s FROM rainfall_records").get() as { s: number }).s;

  return NextResponse.json({ records, thresholdMm: threshold, cumulativeMm: totalMm, thresholdReached: totalMm >= threshold });
}

const rainSchema = z.object({
  village_id: z.coerce.number().int().positive().optional().nullable(),
  reading_date: z.string().min(8),
  rainfall_mm: z.coerce.number().min(0),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = rainSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid rainfall reading" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const thresholdRow = db.prepare("SELECT value FROM system_settings WHERE key = 'rainfall_threshold_mm'").get() as { value: string } | undefined;
      const threshold = Number(thresholdRow?.value || 100);
      const prevSum = (db.prepare("SELECT COALESCE(SUM(rainfall_mm), 0) as s FROM rainfall_records").get() as { s: number }).s;
      const cumulative = Number((prevSum + d.rainfall_mm).toFixed(1));
      const reached = cumulative >= threshold ? 1 : 0;

      const res = db.prepare(`
        INSERT INTO rainfall_records (village_id, reading_date, rainfall_mm, cumulative_season_mm, threshold_reached, notes, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(d.village_id || null, d.reading_date, d.rainfall_mm, cumulative, reached, d.notes || null, auth.userId);

      if (reached) {
        createNotification(
          db, null, "MANAGER",
          `Soybean Sowing Alert: ${cumulative} mm Rainfall`,
          `Cumulative rainfall (${cumulative} mm) crossed the ${threshold} mm threshold. Prepare for surged Seed Drill & Tractor demand!`,
          `वर्षा चेतावनी: कुल वर्षा ${cumulative} मिमी हो गई है (लक्ष्य ${threshold} मिमी पूर्ण)। सोयाबीन बुवाई की मांग बढ़ सकती है।`,
          "WEATHER", "rainfall_records", Number(res.lastInsertRowid)
        );
      }

      logAudit(db, auth.userId, "RECORD_RAINFALL", "rainfall_records", Number(res.lastInsertRowid), {
        rainfall_mm: d.rainfall_mm, cumulative, thresholdReached: Boolean(reached),
      });

      return { cumulative, threshold, thresholdReached: Boolean(reached) };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to save rainfall" }, { status: 500 });
  }
}
