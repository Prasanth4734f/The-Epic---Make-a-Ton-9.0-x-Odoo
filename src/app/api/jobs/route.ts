import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get("status");
  const db = getDb();

  let sql = `
    SELECT j.*,
           b.booking_code, b.rate_per_unit, b.estimated_amount, b.group_id, b.preferred_date, b.estimated_units, b.notes as booking_notes,
           f.name as farmer_name, f.farmer_code, f.phone as farmer_phone,
           fl.field_name, fl.area_acres, fl.soil_type, fl.location_notes,
           v.name as village_name, v.distance_km,
           ec.code as category_code, ec.name as category_name, ec.name_hi as category_name_hi, ec.billing_unit,
           e.asset_code, e.name as equipment_name, e.engine_hours as equipment_engine_hours, e.expected_mileage_lph,
           op.name as operator_name, op.phone as operator_phone, op.hourly_wage_rate,
           fc.status as confirmation_status, fc.comments as confirmation_comments, fc.rating as confirmation_rating,
           inv.id as invoice_id, inv.invoice_no, inv.total_amount as invoice_total, inv.balance_amount as invoice_balance, inv.status as invoice_status
    FROM job_executions j
    JOIN bookings b ON b.id = j.booking_id
    JOIN farmers f ON f.id = j.farmer_id
    JOIN fields fl ON fl.id = j.field_id
    JOIN villages v ON v.id = fl.village_id
    JOIN equipment_categories ec ON ec.id = b.category_id
    JOIN equipment e ON e.id = j.equipment_id
    JOIN operators op ON op.id = j.operator_id
    LEFT JOIN farmer_confirmations fc ON fc.job_id = j.id
    LEFT JOIN invoices inv ON inv.job_id = j.id
  `;

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (auth.role === "OPERATOR" && auth.operatorId) {
    conditions.push("j.operator_id = ?");
    params.push(auth.operatorId);
  } else if (auth.role === "FARMER" && auth.farmerId) {
    conditions.push("j.farmer_id = ?");
    params.push(auth.farmerId);
  }
  if (statusFilter) {
    conditions.push("j.status = ?");
    params.push(statusFilter);
  }

  if (conditions.length > 0) sql += " WHERE " + conditions.join(" AND ");
  sql += " ORDER BY j.updated_at DESC";

  const jobs = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const enriched = jobs.map((job) => {
    const id = job.id as number;
    const stuck_incidents = db.prepare("SELECT * FROM stuck_incidents WHERE job_id = ? ORDER BY created_at DESC").all(id);
    const diesel_records = db.prepare("SELECT * FROM diesel_records WHERE job_id = ? ORDER BY created_at DESC").all(id);
    const evidence = db.prepare("SELECT * FROM field_evidence WHERE job_id = ? ORDER BY created_at DESC").all(id);
    const warehouse_logs = db.prepare("SELECT * FROM vehicle_warehouse_logs WHERE job_id = ? ORDER BY created_at DESC").all(id);
    return { ...job, stuck_incidents, diesel_records, evidence, warehouse_logs };
  });

  return NextResponse.json({ jobs: enriched });
}
