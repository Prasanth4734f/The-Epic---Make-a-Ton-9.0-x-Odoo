import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const loans = db.prepare(`
    SELECT l.*, e.asset_code, e.name as equipment_name
    FROM loans l
    LEFT JOIN equipment e ON e.id = l.equipment_id
    ORDER BY l.id DESC
  `).all();

  const subsidies = db.prepare(`
    SELECT s.*, e.asset_code, e.name as equipment_name
    FROM subsidy_claims s
    LEFT JOIN equipment e ON e.id = s.equipment_id
    ORDER BY s.id DESC
  `).all();

  return NextResponse.json({ loans, subsidies });
}

const loanSchema = z.object({
  equipment_id: z.coerce.number().int().positive().optional().nullable(),
  lender_name: z.string().min(2),
  loan_account_no: z.string().min(2),
  principal_amount: z.coerce.number().positive(),
  interest_rate_pct: z.coerce.number().min(0),
  emi_amount: z.coerce.number().positive(),
  total_emis: z.coerce.number().int().positive(),
  next_due_date: z.string().min(8),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = loanSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid loan data" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();
    const res = db.prepare(`
      INSERT INTO loans (equipment_id, lender_name, loan_account_no, principal_amount, interest_rate_pct, emi_amount, total_emis, next_due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(d.equipment_id || null, d.lender_name, d.loan_account_no, d.principal_amount, d.interest_rate_pct, d.emi_amount, d.total_emis, d.next_due_date);
    logAudit(db, auth.userId, "CREATE_LOAN", "loans", Number(res.lastInsertRowid), d);
    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to save loan" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const { loan_id } = await req.json() as { loan_id: number };
    const db = getDb();
    db.prepare(`
      UPDATE loans
      SET paid_emis = MIN(total_emis, paid_emis + 1),
          status = CASE WHEN paid_emis + 1 >= total_emis THEN 'CLOSED' ELSE 'ACTIVE' END
      WHERE id = ?
    `).run(loan_id);
    logAudit(db, auth.userId, "PAY_LOAN_EMI", "loans", loan_id, {});
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to record EMI" }, { status: 500 });
  }
}
