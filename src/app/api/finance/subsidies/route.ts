import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;
  const db = getDb();
  const subsidies = db.prepare(`
    SELECT s.*, e.asset_code, e.name as equipment_name
    FROM subsidy_claims s
    LEFT JOIN equipment e ON e.id = s.equipment_id
    ORDER BY s.id DESC
  `).all();
  return NextResponse.json({ subsidies });
}

const subsidySchema = z.object({
  equipment_id: z.coerce.number().int().positive().optional().nullable(),
  scheme_name: z.string().min(3),
  claim_pct: z.coerce.number().min(1).max(100).default(40),
  equipment_cost: z.coerce.number().positive(),
  application_ref: z.string().optional(),
  submitted_date: z.string().optional(),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = subsidySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid subsidy claim" }, { status: 400 });
    }
    const d = parsed.data;
    const claimAmount = Math.round((d.equipment_cost * d.claim_pct) / 100);
    const db = getDb();
    const res = db.prepare(`
      INSERT INTO subsidy_claims (equipment_id, scheme_name, claim_pct, equipment_cost, claim_amount, status, application_ref, submitted_date, notes)
      VALUES (?, ?, ?, ?, ?, 'CLAIMED', ?, COALESCE(?, date('now')), ?)
    `).run(d.equipment_id || null, d.scheme_name, d.claim_pct, d.equipment_cost, claimAmount, d.application_ref || null, d.submitted_date || null, d.notes || null);
    logAudit(db, auth.userId, "CREATE_SUBSIDY_CLAIM", "subsidy_claims", Number(res.lastInsertRowid), { claimAmount, claim_pct: d.claim_pct });
    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid), claimAmount }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to create subsidy claim" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json() as { id: number; status: string; received_amount?: number };
    const db = getDb();
    db.prepare(`
      UPDATE subsidy_claims
      SET status = ?,
          received_amount = COALESCE(?, received_amount),
          received_date = CASE WHEN ? = 'RECEIVED' THEN date('now') ELSE received_date END
      WHERE id = ?
    `).run(body.status, body.received_amount ?? null, body.status, body.id);
    logAudit(db, auth.userId, "UPDATE_SUBSIDY_CLAIM", "subsidy_claims", body.id, body);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to update subsidy claim" }, { status: 500 });
  }
}
