import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "MECHANIC"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const breakdowns = db.prepare(`
    SELECT b.*, e.asset_code, e.name as equipment_name,
           m.name as mechanic_name, m.phone as mechanic_phone,
           ae.asset_code as alt_asset_code, ae.name as alt_equipment_name,
           j.job_code, u.name as reported_by_name
    FROM breakdowns b
    JOIN equipment e ON e.id = b.equipment_id
    LEFT JOIN mechanics m ON m.id = b.mechanic_id
    LEFT JOIN equipment ae ON ae.id = b.alt_equipment_id
    LEFT JOIN job_executions j ON j.id = b.job_id
    LEFT JOIN users u ON u.id = b.reported_by
    ORDER BY b.reported_at DESC
  `).all();

  const records = db.prepare(`
    SELECT mr.*, e.asset_code, e.name as equipment_name, m.name as mechanic_name
    FROM maintenance_records mr
    JOIN equipment e ON e.id = mr.equipment_id
    LEFT JOIN mechanics m ON m.id = mr.mechanic_id
    ORDER BY mr.service_date DESC, mr.id DESC
  `).all();

  const serviceAlerts = db.prepare(`
    SELECT id, asset_code, name, status, engine_hours, last_service_hours, service_interval_hours,
           (engine_hours - last_service_hours) as hours_since_service,
           CASE
             WHEN (engine_hours - last_service_hours) >= service_interval_hours THEN 'OVERDUE'
             WHEN (engine_hours - last_service_hours) >= (service_interval_hours * 0.85) THEN 'UPCOMING'
             ELSE 'OK'
           END as service_status
    FROM equipment
    ORDER BY (engine_hours - last_service_hours) DESC
  `).all();

  const mechanics = db.prepare("SELECT * FROM mechanics WHERE is_active = 1 ORDER BY name").all();
  const spareParts = db.prepare("SELECT * FROM spare_parts ORDER BY name").all();

  return NextResponse.json({ breakdowns, records, serviceAlerts, mechanics, spareParts });
}
