import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT fl.*, f.name as farmer_name, f.farmer_code, v.name as village_name
    FROM farmer_ledgers fl
    JOIN farmers f ON f.id = fl.farmer_id
    JOIN villages v ON v.id = f.village_id
  `;
  const params: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE fl.farmer_id = ?";
    params.push(auth.farmerId);
  }
  sql += " ORDER BY fl.id DESC LIMIT 150";
  const ledgers = db.prepare(sql).all(...params);
  return NextResponse.json({ ledgers });
}
