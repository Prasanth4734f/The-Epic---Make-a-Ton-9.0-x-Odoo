import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const rejectSchema = z.object({
  reason: z.string().min(3, "Please enter a reason for rejecting this request"),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OPERATOR", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const body = await req.json();
    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Reason is required" }, { status: 400 });
    }
    const reason = parsed.data.reason.trim();

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, b.booking_code, op.name as operator_name, e.asset_code, f.name as farmer_name
        FROM job_executions j
        JOIN bookings b ON b.id = j.booking_id
        JOIN operators op ON op.id = j.operator_id
        JOIN equipment e ON e.id = j.equipment_id
        JOIN farmers f ON f.id = j.farmer_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_id: number; booking_code: string;
        operator_id: number; operator_name: string; equipment_id: number; asset_code: string;
        farmer_name: string; status: string;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
        throw new Error("FORBIDDEN:This job is not assigned to you");
      }

      // Release operator and machine so manager can reassign to next operator
      db.prepare("UPDATE operator_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
      db.prepare("UPDATE machine_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
      db.prepare("UPDATE operators SET status = 'AVAILABLE' WHERE id = ?").run(job.operator_id);
      db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ?").run(job.equipment_id);

      // Return booking to queue for manager reassignment
      db.prepare("UPDATE bookings SET status = 'QUEUED', notes = ? WHERE id = ?")
        .run(`[REJECTED by ${job.operator_name}: ${reason}]`, job.booking_id);
      db.prepare("UPDATE booking_queue SET status = 'WAITING' WHERE booking_id = ?").run(job.booking_id);

      // Mark job cancelled so operator no longer sees it as active
      db.prepare("UPDATE job_executions SET status = 'CANCELLED', notes = ?, updated_at = datetime('now') WHERE id = ?")
        .run(`[REJECTED] ${reason}`, jobId);

      createNotification(
        db,
        null,
        "MANAGER",
        `Operator Rejected: ${job.booking_code}`,
        `${job.operator_name} rejected ${job.job_code} (${job.farmer_name}). Reason: "${reason}". Booking returned to queue — please assign the next operator.`,
        `ऑपरेटर ${job.operator_name} ने ${job.booking_code} अस्वीकार किया। कारण: "${reason}"। कृपया अगले ऑपरेटर को आवंटित करें।`,
        "ALERT",
        "bookings",
        job.booking_id
      );

      logAudit(db, auth.userId, "OPERATOR_REJECT_JOB", "job_executions", jobId, {
        job_code: job.job_code, booking_code: job.booking_code, operator: job.operator_name, reason,
      });

      return { bookingId: job.booking_id, bookingCode: job.booking_code, reason };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to reject request";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
