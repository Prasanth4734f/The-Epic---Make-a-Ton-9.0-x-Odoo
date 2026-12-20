import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const warehouseSchema = z.object({
  event_type: z.enum(["COLLECTED", "DEPLOYED"]),
  log_date: z.string().min(8),
  log_time: z.string().min(4),
  meter_reading: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const db = getDb();
  const logs = db.prepare(`
    SELECT wl.*, e.asset_code, op.name as operator_name
    FROM vehicle_warehouse_logs wl
    JOIN equipment e ON e.id = wl.equipment_id
    JOIN operators op ON op.id = wl.operator_id
    WHERE wl.job_id = ?
    ORDER BY wl.created_at DESC
  `).all(Number(id));
  return NextResponse.json({ logs });
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const body = await req.json();
    const parsed = warehouseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid warehouse log" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.id, j.job_code, j.equipment_id, j.operator_id, j.start_hour_meter, j.end_hour_meter,
               e.asset_code, e.engine_hours, op.name as operator_name
        FROM job_executions j
        JOIN equipment e ON e.id = j.equipment_id
        JOIN operators op ON op.id = j.operator_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; equipment_id: number; operator_id: number;
        start_hour_meter: number | null; end_hour_meter: number | null;
        asset_code: string; engine_hours: number; operator_name: string;
      } | undefined;
      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
        throw new Error("FORBIDDEN:This job is not assigned to you");
      }

      // Strict meter validation: never allow entering a lower reading than previous
      if (d.meter_reading != null) {
        if (d.event_type === "COLLECTED") {
          const minCollect = Number(job.engine_hours || 0);
          if (d.meter_reading < minCollect) {
            throw new Error(`INVALID:Invalid meter reading (${d.meter_reading} hrs). Cannot be less than current machine meter (${minCollect} hrs).`);
          }
        } else if (d.event_type === "DEPLOYED") {
          const prevCollected = db.prepare(`
            SELECT meter_reading FROM vehicle_warehouse_logs
            WHERE job_id = ? AND event_type = 'COLLECTED' AND meter_reading IS NOT NULL
            ORDER BY id DESC LIMIT 1
          `).get(jobId) as { meter_reading: number } | undefined;
          const minDeploy = Math.max(
            Number(job.engine_hours || 0),
            Number(job.start_hour_meter || 0),
            Number(job.end_hour_meter || 0),
            Number(prevCollected?.meter_reading || 0)
          );
          if (d.meter_reading < minDeploy) {
            throw new Error(`INVALID:Invalid return meter (${d.meter_reading} hrs). Cannot be less than previous reading (${minDeploy} hrs).`);
          }
        }
      }

      const res = db.prepare(`
        INSERT INTO vehicle_warehouse_logs (job_id, equipment_id, operator_id, event_type, log_date, log_time, meter_reading, notes, logged_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        jobId, job.equipment_id, job.operator_id, d.event_type,
        d.log_date, d.log_time, d.meter_reading ?? null, d.notes || null, auth.userId
      );

      if (d.event_type === "DEPLOYED") {
        // When tractor/machine reaches warehouse, immediately make it AVAILABLE again and update meter
        if (d.meter_reading != null) {
          db.prepare("UPDATE equipment SET status = 'AVAILABLE', engine_hours = MAX(engine_hours, ?) WHERE id = ? AND status IN ('RENTED', 'AVAILABLE')").run(d.meter_reading, job.equipment_id);
        } else {
          db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ? AND status = 'RENTED'").run(job.equipment_id);
        }
      }

      const label = d.event_type === "COLLECTED" ? "Collected from Warehouse" : "Deployed in Warehouse (Now AVAILABLE)";
      const labelHi = d.event_type === "COLLECTED" ? "गोदाम से वाहन लिया गया" : "गोदाम में वाहन जमा किया गया (अब उपलब्ध है)";

      createNotification(
        db,
        null,
        "MANAGER",
        `${label}: ${job.asset_code}`,
        `${job.operator_name} (${job.job_code}) — ${label} on ${d.log_date} at ${d.log_time}.${d.meter_reading != null ? ` Meter: ${d.meter_reading} hrs.` : ""}`,
        `${labelHi}: ${job.asset_code} (${job.operator_name}) — ${d.log_date} ${d.log_time}`,
        "WAREHOUSE",
        "job_executions",
        jobId
      );

      logAudit(db, auth.userId, `WAREHOUSE_${d.event_type}`, "vehicle_warehouse_logs", Number(res.lastInsertRowid), {
        job_code: job.job_code, asset_code: job.asset_code, log_date: d.log_date, log_time: d.log_time,
      });

      return { id: Number(res.lastInsertRowid), event_type: d.event_type, log_date: d.log_date, log_time: d.log_time };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save warehouse log";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
