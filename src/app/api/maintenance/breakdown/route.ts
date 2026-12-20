import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const bdSchema = z.object({
  equipment_id: z.coerce.number().int().positive(),
  job_id: z.coerce.number().int().positive().optional().nullable(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
  repair_type: z.string().optional(),
  target_status: z.enum(["MAINTENANCE", "BREAKDOWN"]).optional(),
  description: z.string().min(4),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = bdSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid breakdown report" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const eq = db.prepare("SELECT id, asset_code, name FROM equipment WHERE id = ?").get(d.equipment_id) as {
        id: number; asset_code: string; name: string;
      } | undefined;
      if (!eq) throw new Error("NOTFOUND:Equipment not found");

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM breakdowns").get() as { m: number };
      const code = `BD-${maxRow.m + 501}`;

      const fullDesc = d.repair_type ? `[${d.repair_type}] ${d.description.trim()}` : d.description.trim();
      const res = db.prepare(`
        INSERT INTO breakdowns (breakdown_code, equipment_id, job_id, reported_by, severity, description, status)
        VALUES (?, ?, ?, ?, ?, ?, 'OPEN')
      `).run(code, d.equipment_id, d.job_id || null, auth.userId, d.severity, fullDesc);

      // When Manager/Owner submits directly, block immediately; when Operator reports, notify Manager to block as MAINTENANCE (or block if CRITICAL/BREAKDOWN)
      const nextEqStatus = d.target_status || (d.severity === "CRITICAL" ? "BREAKDOWN" : "MAINTENANCE");
      if (auth.role !== "OPERATOR") {
        db.prepare("UPDATE equipment SET status = ? WHERE id = ?").run(nextEqStatus, d.equipment_id);
      }

      createNotification(
        db, null, "MECHANIC",
        `Breakdown / Repair Alert (${d.severity}): ${eq.asset_code}`,
        `${auth.name} reported ${code}: ${fullDesc}. Inspect and update repair progress.`,
        `मरम्मत अलर्ट (${eq.asset_code}): ${auth.name} — ${fullDesc}।`,
        "BREAKDOWN", "breakdowns", Number(res.lastInsertRowid)
      );
      createNotification(
        db, null, "MANAGER",
        `Equipment Issue Report (${d.severity}): ${eq.asset_code}`,
        `${auth.name} reported ${code}: ${fullDesc}. Please review and block ${eq.asset_code} as MAINTENANCE until repaired.`,
        `मशीन स्थिति रिपोर्ट (${eq.asset_code}): ${auth.name} — ${fullDesc}। कृपया मेंटेनेंस (MAINTENANCE) के रूप में ब्लॉक करें।`,
        "BREAKDOWN", "breakdowns", Number(res.lastInsertRowid)
      );
      createNotification(
        db, null, "OWNER",
        `Equipment Issue: ${eq.asset_code}`,
        `${code} (${d.severity}) by ${auth.name}: ${fullDesc}`,
        `मशीन रिपोर्ट: ${eq.asset_code} — ${fullDesc}`,
        "BREAKDOWN", "breakdowns", Number(res.lastInsertRowid)
      );

      // Notify waiting/queued/allocated farmers on this machine or category
      const waitingFarmers = db.prepare(`
        SELECT DISTINCT f.user_id, b.booking_code, b.preferred_date
        FROM bookings b
        JOIN farmers f ON f.id = b.farmer_id
        LEFT JOIN machine_allocations ma ON ma.booking_id = b.id AND ma.status != 'CANCELLED'
        WHERE b.status IN ('QUEUED', 'WAITING', 'ALLOCATED')
          AND (ma.equipment_id = ? OR b.category_id = (SELECT category_id FROM equipment WHERE id = ?))
          AND f.user_id IS NOT NULL
      `).all(d.equipment_id, d.equipment_id) as Array<{ user_id: number; booking_code: string; preferred_date: string }>;

      for (const wf of waitingFarmers) {
        createNotification(
          db,
          wf.user_id,
          null,
          `Machine Breakdown Delay: ${eq.asset_code}`,
          `Heads up: ${eq.asset_code} has a breakdown (${d.severity}) for booking ${wf.booking_code} (${wf.preferred_date}). Manager is arranging an alternate machine/schedule.`,
          `मशीन खराबी सूचना (${eq.asset_code}): आपकी बुकिंग ${wf.booking_code} (${wf.preferred_date}) के लिए मशीन में खराबी आई है, प्रबंधक वैकल्पिक मशीन की व्यवस्था कर रहे हैं।`,
          "BREAKDOWN",
          "breakdowns",
          Number(res.lastInsertRowid)
        );
      }

      logAudit(db, auth.userId, "REPORT_BREAKDOWN", "breakdowns", Number(res.lastInsertRowid), { code, asset_code: eq.asset_code, severity: d.severity });
      return { id: Number(res.lastInsertRowid), breakdown_code: code };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to report breakdown";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
