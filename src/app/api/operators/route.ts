import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit, withTransaction } from "@/lib/db";
import { hashPassword, requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT o.*, u.email,
      (SELECT COUNT(*) FROM job_executions j WHERE j.operator_id = o.id) as total_jobs,
      (SELECT COALESCE(SUM(j.actual_hours), 0) FROM job_executions j WHERE j.operator_id = o.id) as total_hours,
      (SELECT COALESCE(SUM(w.gross_wage), 0) FROM operator_wages w WHERE w.operator_id = o.id) as total_wages,
      (SELECT COALESCE(SUM(w.gross_wage), 0) FROM operator_wages w WHERE w.operator_id = o.id AND w.paid_status = 'PENDING') as pending_wages
    FROM operators o
    LEFT JOIN users u ON u.id = o.user_id
  `;
  const params: number[] = [];
  if (auth.role === "OPERATOR" && auth.operatorId) {
    sql += " WHERE o.id = ?";
    params.push(auth.operatorId);
  }
  sql += " ORDER BY o.operator_code ASC";

  const operators = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const enriched = operators.map((op) => {
    const opId = op.id as number;
    const activity_logs = db.prepare(`
      SELECT l.*, j.job_code
      FROM operator_activity_logs l
      LEFT JOIN job_executions j ON j.id = l.job_id
      WHERE l.operator_id = ?
      ORDER BY l.id DESC LIMIT 15
    `).all(opId);
    const recent_slots = db.prepare(`
      SELECT j.id, j.job_code, j.scheduled_time, j.start_hour_meter, j.end_hour_meter, j.actual_hours, j.status,
             e.asset_code, f.name as farmer_name, b.notes as booking_notes
      FROM job_executions j
      JOIN equipment e ON e.id = j.equipment_id
      JOIN farmers f ON f.id = j.farmer_id
      JOIN bookings b ON b.id = j.booking_id
      WHERE j.operator_id = ?
      ORDER BY j.id DESC LIMIT 8
    `).all(opId);
    return { ...op, activity_logs, recent_slots };
  });

  return NextResponse.json({ operators: enriched });
}

const createOpSchema = z.object({
  name: z.string().trim().min(2, "Operator name is required"),
  phone: z.string().trim().min(10, "Valid mobile number required").max(15),
  email: z.string().trim().optional(),
  password: z.string().min(4, "PIN / Password must be at least 4 characters"),
  hourly_wage_rate: z.coerce.number().min(0).optional().default(150),
  license_no: z.string().trim().optional().default(""),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createOpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid operator details" }, { status: 400 });
    }
    const d = parsed.data;

    const created = withTransaction((db) => {
      const existing = db.prepare("SELECT id FROM users WHERE phone = ?").get(d.phone);
      if (existing) throw new Error("DUPLICATE:A user with this phone number already exists.");

      const roleId = (db.prepare("SELECT id FROM roles WHERE code = 'OPERATOR'").get() as { id: number }).id;
      const loginEmail = d.email?.trim() ? d.email.trim().toLowerCase() : `${d.phone}@operator.dharti.in`;
      const existingEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(loginEmail);
      if (existingEmail) throw new Error("DUPLICATE:A user with this email already exists.");

      const uRes = db.prepare(`
        INSERT INTO users (role_id, name, email, phone, password_hash, language)
        VALUES (?, ?, ?, ?, ?, 'en')
      `).run(roleId, d.name, loginEmail, d.phone, hashPassword(d.password));
      const userId = Number(uRes.lastInsertRowid);

      const maxRow = db.prepare("SELECT COUNT(*) as c FROM operators").get() as { c: number };
      const opCode = `OP-${String(maxRow.c + 1).padStart(2, "0")}`;

      const oRes = db.prepare(`
        INSERT INTO operators (operator_code, user_id, name, phone, license_no, hourly_wage_rate, status, joined_date)
        VALUES (?, ?, ?, ?, ?, ?, 'AVAILABLE', date('now'))
      `).run(opCode, userId, d.name, d.phone, d.license_no || null, d.hourly_wage_rate);

      const opId = Number(oRes.lastInsertRowid);
      logAudit(db, auth.userId, "CREATE_OPERATOR", "operators", opId, { opCode, phone: d.phone, email: loginEmail });
      return db.prepare("SELECT o.*, u.email FROM operators o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?").get(opId);
    });

    return NextResponse.json({ operator: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create operator";
    if (msg.startsWith("DUPLICATE:")) return NextResponse.json({ error: msg.replace("DUPLICATE:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
