import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const stuckSchema = z.object({
  location_text: z.string().optional(),
  duration_hours: z.coerce.number().min(0.1),
  reason: z.string().min(3),
  recovery_status: z.enum(["OPEN", "RECOVERED", "NEEDS_TOW"]).default("OPEN"),
  photo_url: z.string().optional().nullable(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);

  try {
    const body = await req.json();
    const parsed = stuckSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid stuck report" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare("SELECT id, job_code, stuck_hours FROM job_executions WHERE id = ?").get(jobId) as {
        id: number; job_code: string; stuck_hours: number;
      } | undefined;
      if (!job) throw new Error("NOTFOUND:Job not found");

      const res = db.prepare(`
        INSERT INTO stuck_incidents (job_id, location_text, duration_hours, reason, recovery_status, photo_url, reported_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(jobId, d.location_text || "In field", d.duration_hours, d.reason.trim(), d.recovery_status, d.photo_url || null, auth.userId);

      const newStuckTotal = Number(((job.stuck_hours || 0) + d.duration_hours).toFixed(2));
      const newStatus = d.recovery_status === "RECOVERED" ? "IN_PROGRESS" : "STUCK_IN_SOIL";

      db.prepare(`
        UPDATE job_executions
        SET stuck_hours = ?, status = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(newStuckTotal, newStatus, jobId);

      createNotification(
        db,
        null,
        "MANAGER",
        `Stuck-in-Soil Alert: ${job.job_code}`,
        `Machine stuck for ${d.duration_hours} hrs (${d.reason}). Stuck time is tracked separately and NOT auto-billed.`,
        `मशीन मिट्टी में फंसी (${job.job_code}): ${d.duration_hours} घंटे। कारण: ${d.reason}। यह समय अलग से दर्ज किया गया है।`,
        "ALERT",
        "job_executions",
        jobId
      );

      logAudit(db, auth.userId, "REPORT_STUCK_IN_SOIL", "stuck_incidents", Number(res.lastInsertRowid), {
        job_code: job.job_code, duration_hours: d.duration_hours, reason: d.reason, recovery_status: d.recovery_status,
      });

      return { incidentId: Number(res.lastInsertRowid), newStuckTotal, newStatus };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to report stuck incident";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
