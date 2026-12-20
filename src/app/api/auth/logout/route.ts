import { NextResponse } from "next/server";
import { clearSessionCookie, getSession } from "@/lib/auth";
import { createNotification, getDb, logAudit } from "@/lib/db";

export async function POST() {
  try {
    const session = await getSession();
    if (session && session.role === "OPERATOR" && session.operatorId) {
      const db = getDb();
      const timeStr = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
      const lastLogin = db.prepare(`
        SELECT event_time FROM operator_activity_logs
        WHERE operator_id = ? AND event_type = 'LOGIN'
        ORDER BY id DESC LIMIT 1
      `).get(session.operatorId) as { event_time: string } | undefined;

      const activeJobs = db.prepare(`
        SELECT j.id, j.job_code, f.user_id as farmer_user_id, e.asset_code
        FROM job_executions j
        JOIN farmers f ON f.id = j.farmer_id
        JOIN equipment e ON e.id = j.equipment_id
        WHERE j.operator_id = ? AND j.status IN ('ASSIGNED','ACCEPTED','ON_THE_WAY','IN_PROGRESS','PAUSED','DISPUTED')
      `).all(session.operatorId) as Array<{ id: number; job_code: string; farmer_user_id: number | null; asset_code: string }>;

      if (activeJobs.length > 0) {
        for (const j of activeJobs) {
          db.prepare(`
            INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
            VALUES (?, ?, 'LOGOUT', ?, ?)
          `).run(
            session.operatorId,
            j.id,
            timeStr,
            `Logged off (${j.job_code})${lastLogin ? ` | Logged in: ${lastLogin.event_time}` : ""}`
          );

          createNotification(
            db,
            j.farmer_user_id,
            null,
            `Operator Logged Off: ${session.name}`,
            `Operator ${session.name} (${j.job_code}, ${j.asset_code}) signed out at ${timeStr}${lastLogin ? ` (Logged in: ${lastLogin.event_time})` : ""}.`,
            `ऑपरेटर ${session.name} (${j.job_code}) ${timeStr} पर लॉगआउट हुए${lastLogin ? ` (लॉगिन: ${lastLogin.event_time})` : ""}।`,
            "JOB",
            "job_executions",
            j.id
          );
        }
      } else {
        db.prepare(`
          INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
          VALUES (?, NULL, 'LOGOUT', ?, 'Operator signed out')
        `).run(session.operatorId, timeStr);
      }

      logAudit(db, session.userId, "LOGOUT", "users", session.userId, { role: session.role, timeStr });
    }
  } catch (err) {
    console.error("Logout activity log error:", err);
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
