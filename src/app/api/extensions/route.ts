import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT se.*,
           j.job_code, j.equipment_id, e.asset_code,
           op.name as operator_name,
           nb.booking_code as next_booking_code, nb.preferred_date as next_booking_date, nb.notes as next_booking_notes,
           nf.name as next_farmer_name, nf.phone as next_farmer_phone
    FROM slot_extensions se
    JOIN job_executions j ON j.id = se.job_id
    JOIN equipment e ON e.id = j.equipment_id
    JOIN operators op ON op.id = se.operator_id
    LEFT JOIN bookings nb ON nb.id = se.next_booking_id
    LEFT JOIN farmers nf ON nf.id = se.next_farmer_id
  `;
  const params: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE se.next_farmer_id = ?";
    params.push(auth.farmerId);
  } else if (auth.role === "OPERATOR" && auth.operatorId) {
    sql += " WHERE se.operator_id = ?";
    params.push(auth.operatorId);
  }
  sql += " ORDER BY se.created_at DESC LIMIT 50";

  const extensions = db.prepare(sql).all(...params);
  return NextResponse.json({ extensions });
}
