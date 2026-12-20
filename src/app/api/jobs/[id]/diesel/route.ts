import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const dieselSchema = z.object({
  liters: z.coerce.number().positive(),
  rate_per_liter: z.coerce.number().positive().default(96),
  hour_meter_reading: z.coerce.number().min(0).optional(),
  fill_date: z.string().optional(),
  notes: z.string().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);

  try {
    const body = await req.json();
    const parsed = dieselSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid diesel record" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, e.asset_code, e.expected_mileage_lph
        FROM job_executions j
        JOIN equipment e ON e.id = j.equipment_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; equipment_id: number; operator_id: number;
        actual_hours: number; diesel_liters: number; diesel_cost: number;
        asset_code: string; expected_mileage_lph: number;
      } | undefined;
      if (!job) throw new Error("NOTFOUND:Job not found");

      const totalCost = Math.round(d.liters * d.rate_per_liter);
      const newLiters = Number(((job.diesel_liters || 0) + d.liters).toFixed(2));
      const newCost = (job.diesel_cost || 0) + totalCost;

      // Diesel Intelligence anomaly detection
      let anomalyFlagged = 0;
      let anomalyReason: string | null = null;
      const expected = job.expected_mileage_lph || 4.5;
      if (job.actual_hours > 0) {
        const actualLph = newLiters / job.actual_hours;
        if (actualLph > expected * 1.3) {
          anomalyFlagged = 1;
          anomalyReason = `High burn rate: ${actualLph.toFixed(1)} L/hr vs expected ${expected} L/hr (+${Math.round(((actualLph / expected) - 1) * 100)}%)`;
        }
      } else if (d.liters > expected * 8) {
        anomalyFlagged = 1;
        anomalyReason = `Large single fill (${d.liters}L) exceeds typical 8-hour consumption (${(expected * 8).toFixed(0)}L)`;
      }

      const res = db.prepare(`
        INSERT INTO diesel_records (
          equipment_id, job_id, operator_id, liters, rate_per_liter, total_cost,
          hour_meter_reading, fill_date, anomaly_flagged, anomaly_reason, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, date('now')), ?, ?, ?)
      `).run(
        job.equipment_id, jobId, job.operator_id, d.liters, d.rate_per_liter, totalCost,
        d.hour_meter_reading ?? null, d.fill_date ?? null, anomalyFlagged, anomalyReason, d.notes ?? null
      );

      db.prepare(`
        UPDATE job_executions
        SET diesel_liters = ?, diesel_cost = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(newLiters, newCost, jobId);

      if (anomalyFlagged) {
        createNotification(
          db,
          null,
          "OWNER",
          `Diesel Anomaly: ${job.asset_code}`,
          `${job.job_code}: ${anomalyReason}`,
          `डीजल अलर्ट (${job.asset_code}): ${d.liters} लीटर भरा गया — असामान्य खपत की जांच करें।`,
          "DIESEL",
          "diesel_records",
          Number(res.lastInsertRowid)
        );
      }

      logAudit(db, auth.userId, "LOG_DIESEL", "diesel_records", Number(res.lastInsertRowid), {
        job_code: job.job_code, liters: d.liters, totalCost, anomalyFlagged, anomalyReason,
      });

      return { id: Number(res.lastInsertRowid), totalCost, anomalyFlagged, anomalyReason };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to log diesel";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
