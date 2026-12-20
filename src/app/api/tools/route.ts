import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { PRICING } from "@/lib/constants";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const tools = db.prepare("SELECT * FROM tool_inventory ORDER BY tool_code ASC").all();

  let rentalSql = `
    SELECT tr.*, ti.tool_code, ti.name as tool_name, ti.tool_type,
           f.name as farmer_name, f.farmer_code, f.phone as farmer_phone,
           d.status as deposit_status, d.deducted_amount, d.refunded_amount,
           ret.days_rented, ret.late_days, ret.rental_charge, ret.refund_issued,
           ret.condition_notes as return_notes, ret.return_photo_url,
           inv.id as invoice_id, inv.invoice_no, inv.total_amount as invoice_total,
           inv.paid_amount as invoice_paid, inv.balance_amount as invoice_balance,
           inv.status as invoice_status
    FROM tool_rentals tr
    JOIN tool_inventory ti ON ti.id = tr.tool_id
    JOIN farmers f ON f.id = tr.farmer_id
    LEFT JOIN deposits d ON d.rental_id = tr.id
    LEFT JOIN tool_returns ret ON ret.rental_id = tr.id
    LEFT JOIN invoices inv ON inv.tool_rental_id = tr.id
  `;
  const params: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    rentalSql += " WHERE tr.farmer_id = ?";
    params.push(auth.farmerId);
  }
  rentalSql += " ORDER BY tr.created_at DESC";
  const rentals = db.prepare(rentalSql).all(...params);

  const deposits = db.prepare(`
    SELECT d.*, f.name as farmer_name, f.farmer_code, tr.rental_code, ti.tool_code, ti.name as tool_name
    FROM deposits d
    JOIN farmers f ON f.id = d.farmer_id
    JOIN tool_rentals tr ON tr.id = d.rental_id
    JOIN tool_inventory ti ON ti.id = tr.tool_id
    ${auth.role === "FARMER" && auth.farmerId ? "WHERE d.farmer_id = ?" : ""}
    ORDER BY d.updated_at DESC
  `).all(...(auth.role === "FARMER" && auth.farmerId ? [auth.farmerId] : []));

  const toolTypes = db.prepare(`
    SELECT CASE
             WHEN ti.tool_code LIKE 'PW-%' THEN 'POWER_WEEDER'
             WHEN ti.tool_code LIKE 'BC-%' THEN 'BRUSH_CUTTER'
             ELSE ti.tool_type
           END as tool_type,
           COUNT(*) as total_count,
           SUM(CASE WHEN ti.status = 'AVAILABLE' THEN 1 ELSE 0 END) as available_count,
           MIN(ti.daily_rate) as daily_rate,
           MIN(ti.deposit_amount) as deposit_amount,
           (
             SELECT MIN(tr.expected_return_date)
             FROM tool_rentals tr
             JOIN tool_inventory ti2 ON ti2.id = tr.tool_id
             WHERE (CASE
                      WHEN ti2.tool_code LIKE 'PW-%' THEN 'POWER_WEEDER'
                      WHEN ti2.tool_code LIKE 'BC-%' THEN 'BRUSH_CUTTER'
                      ELSE ti2.tool_type
                    END) = (CASE
                      WHEN ti.tool_code LIKE 'PW-%' THEN 'POWER_WEEDER'
                      WHEN ti.tool_code LIKE 'BC-%' THEN 'BRUSH_CUTTER'
                      ELSE ti.tool_type
                    END) AND tr.status = 'RENTED'
           ) as next_available_date
    FROM tool_inventory ti
    GROUP BY CASE
               WHEN ti.tool_code LIKE 'PW-%' THEN 'POWER_WEEDER'
               WHEN ti.tool_code LIKE 'BC-%' THEN 'BRUSH_CUTTER'
               ELSE ti.tool_type
             END
    ORDER BY tool_type ASC
  `).all();

  const waitlist = db.prepare(`
    SELECT w.*, f.name as farmer_name, f.farmer_code
    FROM tool_waitlist w
    JOIN farmers f ON f.id = w.farmer_id
    WHERE w.status = 'WAITING'
    ${auth.role === "FARMER" && auth.farmerId ? "AND w.farmer_id = ?" : ""}
    ORDER BY w.created_at ASC
  `).all(...(auth.role === "FARMER" && auth.farmerId ? [auth.farmerId] : []));

  const overdueCount = (db.prepare(`
    SELECT COUNT(*) as c FROM tool_rentals
    WHERE status = 'RENTED' AND expected_return_date < date('now')
    ${auth.role === "FARMER" && auth.farmerId ? "AND farmer_id = ?" : ""}
  `).get(...(auth.role === "FARMER" && auth.farmerId ? [auth.farmerId] : [])) as { c: number }).c;

  return NextResponse.json({ tools, toolTypes, rentals, deposits, waitlist, overdueCount });
}

const createToolSchema = z.object({
  tool_code: z.string().min(2),
  name: z.string().min(2),
  tool_type: z.enum(["BATTERY_SPRAYER", "WATER_PUMP", "OTHER"]).default("OTHER"),
  daily_rate: z.coerce.number().positive().default(PRICING.SMALL_TOOL_DAILY),
  deposit_amount: z.coerce.number().min(0).default(PRICING.SMALL_TOOL_DEPOSIT),
  condition_notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createToolSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid tool details" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();
    const res = db.prepare(`
      INSERT INTO tool_inventory (tool_code, name, tool_type, daily_rate, deposit_amount, status, condition_notes)
      VALUES (?, ?, ?, ?, ?, 'AVAILABLE', ?)
    `).run(d.tool_code.trim().toUpperCase(), d.name.trim(), d.tool_type, d.daily_rate, d.deposit_amount, d.condition_notes || "Good working condition");

    const id = Number(res.lastInsertRowid);
    logAudit(db, auth.userId, "ADD_TOOL", "tool_inventory", id, { tool_code: d.tool_code, name: d.name, daily_rate: d.daily_rate });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    console.error("Add tool error:", err);
    return NextResponse.json({ error: "Failed to add tool (check unique tool code)" }, { status: 400 });
  }
}

const updateToolSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(["AVAILABLE", "DAMAGED", "MAINTENANCE"]),
  condition_notes: z.string().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = updateToolSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid tool update" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();
    const tool = db.prepare("SELECT id, tool_code, status FROM tool_inventory WHERE id = ?").get(d.id) as {
      id: number; tool_code: string; status: string;
    } | undefined;
    if (!tool) return NextResponse.json({ error: "Tool not found" }, { status: 404 });
    if (tool.status === "RENTED") {
      return NextResponse.json({ error: "Cannot change status while tool is currently RENTED" }, { status: 409 });
    }

    db.prepare(`
      UPDATE tool_inventory
      SET status = ?, condition_notes = COALESCE(?, condition_notes)
      WHERE id = ?
    `).run(d.status, d.condition_notes || null, d.id);

    logAudit(db, auth.userId, "UPDATE_TOOL_STATUS", "tool_inventory", d.id, {
      tool_code: tool.tool_code, status: d.status, condition_notes: d.condition_notes,
    });
    return NextResponse.json({ ok: true, status: d.status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to update tool status" }, { status: 500 });
  }
}
