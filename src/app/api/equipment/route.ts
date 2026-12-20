import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "MECHANIC", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const equipment = db.prepare(`
    SELECT e.*, ec.code as category_code, ec.name as category_name, ec.name_hi as category_name_hi,
           ec.billing_unit, ec.default_rate,
           (e.engine_hours - e.last_service_hours) as hours_since_service,
           CASE
             WHEN (e.engine_hours - e.last_service_hours) >= e.service_interval_hours THEN 'OVERDUE'
             WHEN (e.engine_hours - e.last_service_hours) >= (e.service_interval_hours * 0.85) THEN 'UPCOMING'
             ELSE 'OK'
           END as service_status,
           (SELECT COUNT(*) FROM job_executions j WHERE j.equipment_id = e.id) as total_jobs,
           (SELECT COALESCE(SUM(j.actual_hours), 0) FROM job_executions j WHERE j.equipment_id = e.id) as total_hours,
           (SELECT COALESCE(SUM(j.area_covered_acres), 0) FROM job_executions j WHERE j.equipment_id = e.id) as total_acres,
           (SELECT COALESCE(SUM(d.liters), 0) FROM diesel_records d WHERE d.equipment_id = e.id) as total_diesel_liters,
           (SELECT COALESCE(SUM(d.total_cost), 0) FROM diesel_records d WHERE d.equipment_id = e.id) as total_diesel_cost,
           (SELECT COALESCE(SUM(inv.total_amount), 0) FROM invoices inv JOIN job_executions j ON j.id = inv.job_id WHERE j.equipment_id = e.id) as total_revenue,
           (SELECT COALESCE(SUM(inv.paid_amount), 0) FROM invoices inv JOIN job_executions j ON j.id = inv.job_id WHERE j.equipment_id = e.id) as total_collected,
           (SELECT COALESCE(SUM(w.gross_wage), 0) FROM operator_wages w JOIN job_executions j ON j.id = w.job_id WHERE j.equipment_id = e.id) as operator_wages,
           (SELECT COALESCE(SUM(mr.total_cost), 0) FROM maintenance_records mr WHERE mr.equipment_id = e.id) +
           (SELECT COALESCE(SUM(bd.repair_cost), 0) FROM breakdowns bd WHERE bd.equipment_id = e.id) as total_maintenance_cost
    FROM equipment e
    JOIN equipment_categories ec ON ec.id = e.category_id
    ORDER BY ec.id ASC, e.asset_code ASC
  `).all() as Array<Record<string, unknown>>;

  const enriched = equipment.map((eq) => {
    const eqId = eq.id as number;
    const rev = Number(eq.total_revenue || 0);
    const diesel = Number(eq.total_diesel_cost || 0);
    const maintCost = Number(eq.total_maintenance_cost || 0);
    const opWages = Number(eq.operator_wages || 0);
    const profit_without_operator = rev - diesel - maintCost;
    const profit_with_operator = profit_without_operator - opWages;

    const breakdowns = db.prepare(`
      SELECT b.id, b.breakdown_code, b.severity, b.description, b.status, b.repair_cost, b.downtime_hours,
             b.reported_at, b.resolved_at, m.name as mechanic_name, u.name as reported_by_name
      FROM breakdowns b
      LEFT JOIN mechanics m ON m.id = b.mechanic_id
      LEFT JOIN users u ON u.id = b.reported_by
      WHERE b.equipment_id = ?
      ORDER BY b.reported_at DESC
    `).all(eqId);
    const services = db.prepare(`
      SELECT mr.id, mr.service_type, mr.engine_hours_at_service, mr.next_due_hours,
             mr.parts_cost, mr.labor_cost, mr.total_cost, mr.notes, mr.status, mr.service_date,
             m.name as mechanic_name
      FROM maintenance_records mr
      LEFT JOIN mechanics m ON m.id = mr.mechanic_id
      WHERE mr.equipment_id = ?
      ORDER BY mr.service_date DESC, mr.id DESC
    `).all(eqId);
    const job_history = db.prepare(`
      SELECT j.id, j.job_code, j.scheduled_time, j.actual_hours, j.area_covered_acres, j.diesel_liters,
             j.diesel_cost, j.status, f.name as farmer_name, op.name as operator_name,
             inv.invoice_no, inv.total_amount as invoice_total, inv.status as invoice_status
      FROM job_executions j
      JOIN farmers f ON f.id = j.farmer_id
      JOIN operators op ON op.id = j.operator_id
      LEFT JOIN invoices inv ON inv.job_id = j.id
      WHERE j.equipment_id = ?
      ORDER BY j.id DESC LIMIT 20
    `).all(eqId);
    const diesel_logs = db.prepare(`
      SELECT d.id, d.liters, d.rate_per_liter, d.total_cost, d.fill_date, d.anomaly_flagged, d.anomaly_reason,
             op.name as operator_name
      FROM diesel_records d
      LEFT JOIN operators op ON op.id = d.operator_id
      WHERE d.equipment_id = ?
      ORDER BY d.id DESC LIMIT 15
    `).all(eqId);

    return {
      ...eq,
      profit_without_operator,
      profit_with_operator,
      repair_history: { breakdowns, services },
      job_history,
      diesel_logs,
    };
  });

  return NextResponse.json({ equipment: enriched });
}

const createEqSchema = z.object({
  asset_code: z.string().min(2),
  category_id: z.coerce.number().int().positive(),
  name: z.string().min(2),
  registration_no: z.string().optional(),
  model: z.string().optional(),
  service_interval_hours: z.coerce.number().positive().default(250),
  expected_mileage_lph: z.coerce.number().positive().default(4.5),
  purchase_cost: z.coerce.number().min(0).default(0),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createEqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid equipment data" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();
    const res = db.prepare(`
      INSERT INTO equipment (asset_code, category_id, name, registration_no, model, service_interval_hours, expected_mileage_lph, purchase_cost)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(d.asset_code.trim().toUpperCase(), d.category_id, d.name.trim(), d.registration_no || null, d.model || null, d.service_interval_hours, d.expected_mileage_lph, d.purchase_cost);
    const id = Number(res.lastInsertRowid);
    logAudit(db, auth.userId, "CREATE_EQUIPMENT", "equipment", id, { asset_code: d.asset_code });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    console.error("Create equipment error:", err);
    return NextResponse.json({ error: "Failed to add equipment (check unique asset code)" }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json() as {
      id?: number;
      status?: string;
      notes?: string;
      action?: string;
    };
    const db = getDb();

    if (body.action === "SEND_SERVICE_ALERTS") {
      const dueList = db.prepare(`
        SELECT e.id, e.asset_code, e.name, e.engine_hours, e.last_service_hours, e.service_interval_hours
        FROM equipment e
        WHERE (e.engine_hours - e.last_service_hours) >= (e.service_interval_hours * 0.85)
      `).all() as Array<{
        id: number; asset_code: string; name: string; engine_hours: number; last_service_hours: number; service_interval_hours: number;
      }>;
      for (const eq of dueList) {
        const hrsSince = Number((eq.engine_hours - eq.last_service_hours).toFixed(1));
        const isOverdue = hrsSince >= eq.service_interval_hours;
        createNotification(
          db, null, "OPERATOR",
          `Service Alert (${isOverdue ? "OVERDUE" : "DUE SOON"}): ${eq.asset_code}`,
          `${eq.name} has ${hrsSince} hrs since last service (interval ${eq.service_interval_hours} hrs). Report any issues before taking it to field.`,
          `सर्विस अलर्ट (${eq.asset_code}): ${hrsSince} घंटे पूरे — उपयोग से पहले जांच करें।`,
          "SERVICE", "equipment", eq.id
        );
        createNotification(
          db, null, "MECHANIC",
          `Service Alert (${isOverdue ? "OVERDUE" : "DUE SOON"}): ${eq.asset_code}`,
          `${eq.name} has ${hrsSince} hrs since last service (interval ${eq.service_interval_hours} hrs). Please schedule service date & block vehicle.`,
          `सर्विस अलर्ट (${eq.asset_code}): ${hrsSince} घंटे पूरे — सर्विस तिथि तय करें।`,
          "SERVICE", "equipment", eq.id
        );
        createNotification(
          db, null, "MANAGER",
          `Service Alert (${isOverdue ? "OVERDUE" : "DUE SOON"}): ${eq.asset_code}`,
          `${eq.name} needs scheduled maintenance (${hrsSince} / ${eq.service_interval_hours} hrs).`,
          `सर्विस अलर्ट (${eq.asset_code}): ${hrsSince} / ${eq.service_interval_hours} घंटे।`,
          "SERVICE", "equipment", eq.id
        );
      }
      return NextResponse.json({ ok: true, alerted: dueList.length });
    }

    if (!body.id) return NextResponse.json({ error: "Equipment id is required" }, { status: 400 });
    const eq = db.prepare("SELECT id, asset_code, name, status FROM equipment WHERE id = ?").get(body.id) as {
      id: number; asset_code: string; name: string; status: string;
    } | undefined;
    if (!eq) return NextResponse.json({ error: "Equipment not found" }, { status: 404 });

    if (body.status) {
      db.prepare("UPDATE equipment SET status = ?, notes = COALESCE(?, notes) WHERE id = ?").run(body.status, body.notes ?? null, body.id);

      if (body.status === "MAINTENANCE" || body.status === "BREAKDOWN") {
        createNotification(
          db, null, "OPERATOR",
          `Machine Blocked (${body.status}): ${eq.asset_code}`,
          `${eq.name} (${eq.asset_code}) has been marked ${body.status} by ${auth.name} and cannot be used until approved.`,
          `मशीन बंद (${eq.asset_code}): ${auth.name} ने इसे ${body.status} चिह्नित किया है।`,
          "MAINTENANCE", "equipment", eq.id
        );
      } else if (body.status === "AVAILABLE" && (eq.status === "MAINTENANCE" || eq.status === "BREAKDOWN")) {
        db.prepare(`
          UPDATE breakdowns SET status = 'RESOLVED', resolved_at = datetime('now')
          WHERE equipment_id = ? AND status IN ('OPEN','ASSIGNED','IN_PROGRESS')
        `).run(eq.id);
        createNotification(
          db, null, "OPERATOR",
          `Machine Approved & AVAILABLE: ${eq.asset_code}`,
          `${eq.name} (${eq.asset_code}) is repaired and approved AVAILABLE by ${auth.name}.`,
          `मशीन उपलब्ध (${eq.asset_code}): मरम्मत के बाद अब उपयोग के लिए उपलब्ध है।`,
          "MAINTENANCE", "equipment", eq.id
        );
      }
    }
    logAudit(db, auth.userId, "UPDATE_EQUIPMENT", "equipment", body.id, body);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to update equipment" }, { status: 400 });
  }
}
