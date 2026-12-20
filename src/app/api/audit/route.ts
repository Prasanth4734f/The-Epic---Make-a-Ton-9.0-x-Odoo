import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const logs = db.prepare(`
    SELECT a.*, u.name as actor_name, r.code as actor_role
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_user_id
    LEFT JOIN roles r ON r.id = u.role_id
    ORDER BY a.created_at DESC
    LIMIT 100
  `).all();

  const dieselRecords = db.prepare(`
    SELECT d.*, e.asset_code, e.name as equipment_name, e.expected_mileage_lph,
           o.name as operator_name, j.job_code
    FROM diesel_records d
    JOIN equipment e ON e.id = d.equipment_id
    LEFT JOIN operators o ON o.id = d.operator_id
    LEFT JOIN job_executions j ON j.id = d.job_id
    ORDER BY d.created_at DESC
    LIMIT 100
  `).all();

  return NextResponse.json({ logs, dieselRecords });
}
