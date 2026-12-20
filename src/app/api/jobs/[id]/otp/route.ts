import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const otpSchema = z.object({
  action: z.enum(["SEND_START_OTP", "SEND_END_OTP", "ARRIVING_LATE"]),
  late_mins: z.coerce.number().int().min(5).max(360).optional(),
  reason: z.string().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const body = await req.json();
    const parsed = otpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.id, j.job_code, j.operator_id, j.notes,
               f.user_id as farmer_user_id, f.name as farmer_name,
               op.name as operator_name, e.asset_code
        FROM job_executions j
        JOIN farmers f ON f.id = j.farmer_id
        JOIN operators op ON op.id = j.operator_id
        JOIN equipment e ON e.id = j.equipment_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; operator_id: number; notes: string | null;
        farmer_user_id: number | null; farmer_name: string; operator_name: string; asset_code: string;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
        throw new Error("FORBIDDEN:This job is not assigned to you");
      }

      if (d.action === "ARRIVING_LATE") {
        const mins = d.late_mins || 30;
        const why = d.reason?.trim() || "Traffic / previous field delay";
        const cleaned = String(job.notes || "").replace(/\[LATE_ARRIVAL:[^\]]*\]\s*/g, "").trim();
        const nextNotes = `[LATE_ARRIVAL:${mins}m:${why}] ${cleaned}`.trim();
        db.prepare("UPDATE job_executions SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(nextNotes, jobId);

        if (job.farmer_user_id) {
          createNotification(
            db,
            job.farmer_user_id,
            null,
            `Late Arrival Alert (${job.job_code}): ${job.asset_code} ~${mins} mins late`,
            `Operator ${job.operator_name} with ${job.asset_code} is arriving ~${mins} mins late (${why}).`,
            `देरी सूचना (${job.job_code}): ऑपरेटर ${job.operator_name} (${job.asset_code}) लगभग ${mins} मिनट देरी से पहुंच रहे हैं। कारण: ${why}।`,
            "ALERT",
            "job_executions",
            jobId
          );
        }
        createNotification(
          db,
          null,
          "MANAGER",
          `Operator Arriving Late: ${job.job_code} (+${mins} mins)`,
          `${job.operator_name} (${job.asset_code}) reported arriving ~${mins} mins late to ${job.farmer_name}'s field (${why}).`,
          `${job.operator_name} (${job.asset_code}) ${mins} मिनट देरी से पहुंच रहे हैं (${why})।`,
          "ALERT",
          "job_executions",
          jobId
        );
        logAudit(db, auth.userId, "REPORT_LATE_ARRIVAL", "job_executions", jobId, { mins, reason: why });
        return { action: d.action, mins };
      }

      const otp = String(crypto.randomInt(1000, 10000));
      const tagPrefix = d.action === "SEND_START_OTP" ? "START_OTP" : "END_OTP";
      const tagRegex = new RegExp(`\\[${tagPrefix}:[^\\]]*\\]\\s*`, "g");
      const cleaned = String(job.notes || "").replace(tagRegex, "").trim();
      const nextNotes = `[${tagPrefix}:${otp}] ${cleaned}`.trim();

      db.prepare("UPDATE job_executions SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(nextNotes, jobId);

      if (job.farmer_user_id) {
        const isStart = d.action === "SEND_START_OTP";
        createNotification(
          db,
          job.farmer_user_id,
          null,
          isStart ? `Field Sign-In OTP (${job.job_code}): ${otp}` : `Field Sign-Off OTP (${job.job_code}): ${otp}`,
          isStart
            ? `Your Sign-In OTP for ${job.asset_code} (${job.job_code}) is ${otp}. Share this with Operator ${job.operator_name} to start work.`
            : `Your Sign-Off OTP for ${job.asset_code} (${job.job_code}) is ${otp}. Inspect the finished field & share this OTP with Operator ${job.operator_name} to complete.`,
          isStart
            ? `कार्य प्रारंभ OTP (${job.job_code}): ${otp}। काम शुरू करने के लिए यह OTP ऑपरेटर ${job.operator_name} को बताएं।`
            : `कार्य समाप्ति OTP (${job.job_code}): ${otp}। खेत का काम देखने के बाद यह OTP ऑपरेटर ${job.operator_name} को बताएं।`,
          "OTP",
          "job_executions",
          jobId
        );
      }

      logAudit(db, auth.userId, d.action, "job_executions", jobId, { job_code: job.job_code });
      return { action: d.action, sentTo: job.farmer_name };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
