import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const parts = db.prepare("SELECT * FROM spare_parts ORDER BY name ASC").all();
  const transactions = db.prepare(`
    SELECT it.*, sp.part_code, sp.name as part_name, u.name as actor_name
    FROM inventory_transactions it
    JOIN spare_parts sp ON sp.id = it.part_id
    LEFT JOIN users u ON u.id = it.created_by
    ORDER BY it.created_at DESC LIMIT 50
  `).all();
  return NextResponse.json({ parts, transactions });
}

const txnSchema = z.object({
  part_id: z.coerce.number().int().positive(),
  txn_type: z.enum(["IN", "OUT", "ADJUST"]),
  quantity: z.coerce.number().positive(),
  unit_cost: z.coerce.number().min(0).optional(),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = txnSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid stock transaction" }, { status: 400 });
    }
    const d = parsed.data;

    withTransaction((db) => {
      const part = db.prepare("SELECT * FROM spare_parts WHERE id = ?").get(d.part_id) as {
        id: number; stock_qty: number; unit_cost: number; name: string;
      } | undefined;
      if (!part) throw new Error("NOTFOUND:Part not found");

      if (d.txn_type === "OUT" && part.stock_qty < d.quantity) {
        throw new Error(`CONFLICT:Not enough stock for ${part.name}`);
      }

      const newQty = d.txn_type === "IN"
        ? part.stock_qty + d.quantity
        : d.txn_type === "OUT"
          ? part.stock_qty - d.quantity
          : d.quantity;

      db.prepare("UPDATE spare_parts SET stock_qty = ?, unit_cost = COALESCE(?, unit_cost) WHERE id = ?").run(newQty, d.unit_cost ?? null, d.part_id);
      db.prepare(`
        INSERT INTO inventory_transactions (part_id, txn_type, quantity, unit_cost, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(d.part_id, d.txn_type, d.quantity, d.unit_cost ?? part.unit_cost, d.notes || null, auth.userId);

      logAudit(db, auth.userId, "SPARE_PART_TXN", "spare_parts", d.part_id, { txn_type: d.txn_type, quantity: d.quantity, newQty });
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Stock update failed";
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
