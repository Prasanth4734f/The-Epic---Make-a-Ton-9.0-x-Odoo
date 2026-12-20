import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT i.*, f.name as farmer_name, f.farmer_code, f.phone as farmer_phone, v.name as village_name,
           j.job_code, j.actual_hours, j.stuck_hours, j.area_covered_acres,
           e.asset_code, e.name as equipment_name,
           tr.rental_code, ti.name as tool_name
    FROM invoices i
    JOIN farmers f ON f.id = i.farmer_id
    JOIN villages v ON v.id = f.village_id
    LEFT JOIN job_executions j ON j.id = i.job_id
    LEFT JOIN equipment e ON e.id = j.equipment_id
    LEFT JOIN tool_rentals tr ON tr.id = i.tool_rental_id
    LEFT JOIN tool_inventory ti ON ti.id = tr.tool_id
  `;
  const params: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE i.farmer_id = ?";
    params.push(auth.farmerId);
  }
  sql += " ORDER BY i.issued_at DESC";
  const invoices = db.prepare(sql).all(...params);

  let paySql = `
    SELECT p.*, i.invoice_no, f.name as farmer_name, f.farmer_code, u.name as received_by_name
    FROM payments p
    JOIN invoices i ON i.id = p.invoice_id
    JOIN farmers f ON f.id = p.farmer_id
    LEFT JOIN users u ON u.id = p.received_by
  `;
  const payParams: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    paySql += " WHERE p.farmer_id = ?";
    payParams.push(auth.farmerId);
  }
  paySql += " ORDER BY p.paid_at DESC";
  const payments = db.prepare(paySql).all(...payParams);

  return NextResponse.json({ invoices, payments });
}
