import { NextResponse } from "next/server";
import { z } from "zod";
import { logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const serviceSchema = z.object({
  equipment_id: z.coerce.number().int().positive(),
  mechanic_id: z.coerce.number().int().positive().optional().nullable(),
  service_type: z.string().min(3),
  engine_hours_at_service: z.coerce.number().min(0),
  parts_cost: z.coerce.number().min(0).default(0),
  labor_cost: z.coerce.number().min(0).default(0),
  notes: z.string().optional(),
  service_date: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = serviceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid service record" }, { status: 400 });
    }
    const d = parsed.data;

    withTransaction((db) => {
      const eq = db.prepare("SELECT service_interval_hours, engine_hours FROM equipment WHERE id = ?").get(d.equipment_id) as {
        service_interval_hours: number; engine_hours: number;
      } | undefined;
      if (!eq) throw new Error("NOTFOUND:Equipment not found");

      const hrs = Math.max(d.engine_hours_at_service, eq.engine_hours);
      const nextDue = hrs + eq.service_interval_hours;
      const totalCost = d.parts_cost + d.labor_cost;

      const res = db.prepare(`
        INSERT INTO maintenance_records (
          equipment_id, mechanic_id, service_type, engine_hours_at_service, next_due_hours,
          parts_cost, labor_cost, total_cost, notes, status, service_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', COALESCE(?, date('now')))
      `).run(d.equipment_id, d.mechanic_id || null, d.service_type, hrs, nextDue, d.parts_cost, d.labor_cost, totalCost, d.notes || null, d.service_date || null);

      db.prepare(`
        UPDATE equipment
        SET last_service_hours = ?, engine_hours = MAX(engine_hours, ?), status = CASE WHEN status = 'MAINTENANCE' THEN 'AVAILABLE' ELSE status END
        WHERE id = ?
      `).run(hrs, hrs, d.equipment_id);

      logAudit(db, auth.userId, "RECORD_SERVICE", "maintenance_records", Number(res.lastInsertRowid), { equipment_id: d.equipment_id, totalCost, nextDue });
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to record service" }, { status: 500 });
  }
}
