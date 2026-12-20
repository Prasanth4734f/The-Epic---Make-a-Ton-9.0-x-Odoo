import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit } from "@/lib/db";
import { setSessionCookie, signSession, verifyPassword } from "@/lib/auth";
import type { UserRole } from "@/lib/constants";

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Please enter valid email/phone and password." }, { status: 400 });
    }

    const db = getDb();
    const rawId = parsed.data.identifier.trim();
    const id = rawId.toLowerCase();
    const digitsOnly = rawId.replace(/\D/g, "");
    const last10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : rawId;

    const user = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, u.password_hash, u.language, u.is_active,
             r.code as role_code
      FROM users u
      JOIN roles r ON r.id = u.role_id
      LEFT JOIN farmers f ON f.user_id = u.id
      LEFT JOIN operators o ON o.user_id = u.id
      WHERE lower(u.email) = ?
         OR trim(COALESCE(u.phone, '')) = ?
         OR (length(?) >= 10 AND substr(replace(replace(COALESCE(u.phone, ''), ' ', ''), '+', ''), -10) = ?)
         OR lower(COALESCE(f.farmer_code, '')) = ?
         OR lower(COALESCE(o.operator_code, '')) = ?
      LIMIT 1
    `).get(id, rawId, last10, last10, id, id) as {
      id: number;
      name: string;
      email: string;
      phone: string | null;
      password_hash: string;
      language: "en" | "hi";
      is_active: number;
      role_code: UserRole;
    } | undefined;

    if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
      return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
    }

    const farmer = db.prepare("SELECT id FROM farmers WHERE user_id = ?").get(user.id) as { id: number } | undefined;
    const operator = db.prepare("SELECT id FROM operators WHERE user_id = ?").get(user.id) as { id: number } | undefined;
    const mechanic = user.role_code === "MECHANIC"
      ? (db.prepare("SELECT id FROM mechanics WHERE phone = ? OR name = ? LIMIT 1").get(user.phone || "", user.name) as { id: number } | undefined)
      : undefined;

    const token = signSession({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role_code,
      farmerId: farmer?.id ?? null,
      operatorId: operator?.id ?? null,
      mechanicId: mechanic?.id ?? null,
      language: user.language,
    });

    logAudit(db, user.id, "LOGIN", "users", user.id, { role: user.role_code });

    if (user.role_code === "OPERATOR" && operator?.id) {
      const timeStr = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
      const activeJobs = db.prepare(`
        SELECT j.id, j.job_code, f.user_id as farmer_user_id, e.asset_code
        FROM job_executions j
        JOIN farmers f ON f.id = j.farmer_id
        JOIN equipment e ON e.id = j.equipment_id
        WHERE j.operator_id = ? AND j.status IN ('ASSIGNED','ACCEPTED','ON_THE_WAY','IN_PROGRESS','PAUSED','DISPUTED')
      `).all(operator.id) as Array<{ id: number; job_code: string; farmer_user_id: number | null; asset_code: string }>;

      if (activeJobs.length > 0) {
        for (const j of activeJobs) {
          db.prepare(`
            INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
            VALUES (?, ?, 'LOGIN', ?, ?)
          `).run(operator.id, j.id, timeStr, `Logged in (${j.job_code})`);

          createNotification(
            db,
            j.farmer_user_id,
            null,
            `Operator Logged In: ${user.name}`,
            `Operator ${user.name} (${j.job_code}, ${j.asset_code}) logged in at ${timeStr}.`,
            `ऑपरेटर ${user.name} (${j.job_code}) ${timeStr} पर लॉगिन हुए हैं।`,
            "JOB",
            "job_executions",
            j.id
          );
        }
      } else {
        db.prepare(`
          INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
          VALUES (?, NULL, 'LOGIN', ?, 'Operator logged in')
        `).run(operator.id, timeStr);
      }
    }

    const res = NextResponse.json({
      user: {
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role_code,
        farmerId: farmer?.id ?? null,
        operatorId: operator?.id ?? null,
        mechanicId: mechanic?.id ?? null,
        language: user.language,
      },
    });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Login failed." }, { status: 500 });
  }
}
