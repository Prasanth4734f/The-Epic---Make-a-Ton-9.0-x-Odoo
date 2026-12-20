import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const substituteSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REQUEST_SUBSTITUTE"),
    reason: z.string().trim().min(2, "Please provide a reason for leaving"),
    hours_worked_so_far: z.coerce.number().min(0).max(24).optional().default(0),
    current_meter: z.coerce.number().min(0).optional().nullable(),
    handover_notes: z.string().trim().optional().default(""),
  }),
  z.object({
    action: z.literal("ASSIGN_SUBSTITUTE"),
    substitute_operator_id: z.coerce.number().int().positive("Select a substitute operator"),
    hours_worked_outgoing: z.coerce.number().min(0).max(24).optional().default(0),
    current_meter: z.coerce.number().min(0).optional().nullable(),
    handover_notes: z.string().trim().optional().default(""),
    mark_outgoing_status: z.enum(["AVAILABLE", "ON_LEAVE"]).optional().default("ON_LEAVE"),
  }),
]);

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OPERATOR", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId)) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsed = substituteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid substitute request" },
        { status: 400 }
      );
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, b.booking_code, b.preferred_date,
               op.name as operator_name, op.user_id as operator_user_id, op.hourly_wage_rate as operator_rate,
               e.asset_code, e.name as equipment_name,
               f.name as farmer_name, f.user_id as farmer_user_id,
               fl.field_name, v.name as village_name
        FROM job_executions j
        JOIN bookings b ON b.id = j.booking_id
        JOIN operators op ON op.id = j.operator_id
        JOIN equipment e ON e.id = j.equipment_id
        JOIN farmers f ON f.id = j.farmer_id
        JOIN fields fl ON fl.id = j.field_id
        JOIN villages v ON v.id = fl.village_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_id: number; booking_code: string; preferred_date: string;
        operator_id: number; operator_name: string; operator_user_id: number | null; operator_rate: number;
        equipment_id: number; asset_code: string; equipment_name: string;
        farmer_id: number; farmer_name: string; farmer_user_id: number | null;
        field_name: string; village_name: string;
        status: string; notes: string | null; start_hour_meter: number | null;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (["COMPLETED", "VERIFIED", "CANCELLED"].includes(job.status)) {
        throw new Error("BADREQ:Cannot request or assign a substitute for a closed job");
      }

      const cleanBaseNotes = String(job.notes || "")
        .replace(/\[SUBSTITUTE_REQUESTED:[^\]]*\]/g, "")
        .trim();

      if (d.action === "REQUEST_SUBSTITUTE") {
        if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
          throw new Error("FORBIDDEN:This job is not assigned to you");
        }

        const safeNote = [
          cleanBaseNotes,
          `[SUBSTITUTE_REQUESTED: ${d.reason} | hrs=${d.hours_worked_so_far} | meter=${d.current_meter ?? ""} | by=${job.operator_name}${d.handover_notes ? ` | note=${d.handover_notes}` : ""}]`,
        ]
          .filter(Boolean)
          .join(" ");

        db.prepare("UPDATE job_executions SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(
          safeNote,
          jobId
        );

        const meterInfo = d.current_meter !== null && d.current_meter !== undefined ? ` Meter: ${d.current_meter}.` : "";
        const hrsInfo = d.hours_worked_so_far > 0 ? ` Worked: ${d.hours_worked_so_far} hrs.` : "";

        // Alert Manager urgently
        createNotification(
          db,
          null,
          "MANAGER",
          `URGENT Substitute Needed: ${job.job_code}`,
          `${job.operator_name} had to leave mid-job at ${job.village_name} (${job.field_name}, ${job.asset_code}). Reason: ${d.reason}.${hrsInfo}${meterInfo}${d.handover_notes ? ` Note: ${d.handover_notes}` : ""}`,
          `तुरंत विकल्प ऑपरेटर आवश्यक: ${job.operator_name} ने ${job.job_code} (${job.village_name}) बीच में छोड़ा। कारण: ${d.reason}।`,
          "ALERT",
          "job_executions",
          jobId
        );

        // Notify Owner
        createNotification(
          db,
          null,
          "OWNER",
          `Mid-Job Substitute Requested: ${job.job_code}`,
          `${job.operator_name} requested a substitute for ${job.farmer_name} (${job.village_name}). Reason: ${d.reason}.${hrsInfo}`,
          `ऑपरेटर ${job.operator_name} ने ${job.job_code} के लिए विकल्प मांगा। कारण: ${d.reason}।`,
          "ALERT",
          "job_executions",
          jobId
        );

        // Reassure Farmer transparently
        if (job.farmer_user_id) {
          createNotification(
            db,
            job.farmer_user_id,
            null,
            `Operator Update: ${job.job_code}`,
            `Operator ${job.operator_name} had to leave unexpectedly. Our Manager is assigning a substitute operator to complete your ${job.asset_code} work promptly.`,
            `ऑपरेटर ${job.operator_name} को अचानक जाना पड़ा। प्रबंधक आपका कार्य पूरा करने के लिए तुरंत नया ऑपरेटर भेज रहे हैं।`,
            "JOB",
            "job_executions",
            jobId
          );
        }

        logAudit(db, auth.userId, "SUBSTITUTE_REQUESTED", "job_executions", jobId, {
          job_code: job.job_code,
          outgoing_operator: job.operator_name,
          reason: d.reason,
          hours_worked_so_far: d.hours_worked_so_far,
          current_meter: d.current_meter ?? null,
        });

        return { action: "REQUEST_SUBSTITUTE", jobId, jobCode: job.job_code };
      }

      // === ASSIGN_SUBSTITUTE (MANAGER or OWNER only) ===
      if (auth.role === "OPERATOR") {
        throw new Error("FORBIDDEN:Only Manager or Owner can assign a substitute operator");
      }

      if (d.substitute_operator_id === job.operator_id) {
        throw new Error("BADREQ:Please choose a different operator as substitute");
      }

      const subOp = db.prepare(`
        SELECT id, name, user_id, phone, operator_code, status
        FROM operators WHERE id = ?
      `).get(d.substitute_operator_id) as {
        id: number; name: string; user_id: number | null; phone: string; operator_code: string; status: string;
      } | undefined;

      if (!subOp) throw new Error("NOTFOUND:Substitute operator not found");

      // Preserve outgoing operator's partial wage if hours > 0
      let partialWageAmount = 0;
      if (d.hours_worked_outgoing > 0) {
        const rate = Number(job.operator_rate || 150);
        partialWageAmount = Math.round(d.hours_worked_outgoing * rate * 100) / 100;
        const workDate = new Date().toISOString().slice(0, 10);
        db.prepare(`
          INSERT INTO operator_wages (operator_id, job_id, work_date, hours_worked, hourly_rate, gross_wage, paid_status)
          VALUES (?, ?, ?, ?, ?, ?, 'PENDING')
        `).run(job.operator_id, jobId, workDate, d.hours_worked_outgoing, rate, partialWageAmount);
      }

      // Release outgoing operator allocation & update status
      db.prepare("UPDATE operator_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(
        job.booking_id
      );
      db.prepare("UPDATE operators SET status = ? WHERE id = ?").run(
        d.mark_outgoing_status,
        job.operator_id
      );

      // Assign substitute operator allocation & status
      db.prepare(`
        INSERT INTO operator_allocations (booking_id, operator_id, scheduled_date, status, allocated_by)
        VALUES (?, ?, ?, 'ACTIVE', ?)
      `).run(job.booking_id, subOp.id, job.preferred_date, auth.userId);
      db.prepare("UPDATE operators SET status = 'BUSY' WHERE id = ?").run(subOp.id);

      // Tag handover cleanly on job_executions
      const handoverTag = `[HANDOVER: ${job.operator_name} → ${subOp.name} | hrs=${d.hours_worked_outgoing} | meter=${d.current_meter ?? ""}${d.handover_notes ? ` | note=${d.handover_notes}` : ""}]`;
      const updatedNotes = [cleanBaseNotes, handoverTag].filter(Boolean).join(" ");

      if (d.current_meter !== null && d.current_meter !== undefined && !job.start_hour_meter) {
        db.prepare("UPDATE job_executions SET operator_id = ?, start_hour_meter = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
          .run(subOp.id, d.current_meter, updatedNotes, jobId);
      } else {
        db.prepare("UPDATE job_executions SET operator_id = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
          .run(subOp.id, updatedNotes, jobId);
      }

      // Notify Substitute Operator
      if (subOp.user_id) {
        createNotification(
          db,
          subOp.user_id,
          null,
          `Substitute Job Assigned: ${job.job_code}`,
          `Take over ${job.job_code} at ${job.village_name} (${job.field_name}, ${job.asset_code}) from ${job.operator_name}. Farmer: ${job.farmer_name}.${d.current_meter ? ` Meter: ${d.current_meter}.` : ""}${d.handover_notes ? ` Handover note: ${d.handover_notes}` : ""}`,
          `विकल्प कार्य सौंपा गया: ${job.job_code} (${job.village_name}) — ${job.operator_name} से कार्यभार संभालें।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      // Notify Outgoing Operator
      if (job.operator_user_id) {
        createNotification(
          db,
          job.operator_user_id,
          null,
          `Handover Confirmed: ${job.job_code}`,
          `${subOp.name} has taken over ${job.job_code}.${partialWageAmount > 0 ? ` Partial wage ₹${partialWageAmount} (${d.hours_worked_outgoing} hrs) has been logged for you.` : ""}`,
          `${subOp.name} ने ${job.job_code} का कार्यभार संभाल लिया है।${partialWageAmount > 0 ? ` आपके ${d.hours_worked_outgoing} घंटे का वेतन ₹${partialWageAmount} दर्ज किया गया।` : ""}`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      // Notify Farmer
      if (job.farmer_user_id) {
        createNotification(
          db,
          job.farmer_user_id,
          null,
          `New Operator Assigned: ${subOp.name}`,
          `Substitute operator ${subOp.name} (${subOp.phone}) is now assigned to complete ${job.job_code} (${job.asset_code}) at ${job.field_name}.`,
          `नया ऑपरेटर ${subOp.name} (${subOp.phone}) अब आपका कार्य ${job.job_code} पूरा करने के लिए नियुक्त किया गया है।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      // Notify Owner when Manager performs substitution
      if (auth.role !== "OWNER") {
        createNotification(
          db,
          null,
          "OWNER",
          `Substitute Assigned: ${job.job_code}`,
          `${job.operator_name} → ${subOp.name} on ${job.job_code} (${job.village_name}).${partialWageAmount > 0 ? ` Partial wage logged: ₹${partialWageAmount}.` : ""}`,
          `${job.job_code}: ${job.operator_name} से ${subOp.name} को कार्य सौंपा गया।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      logAudit(db, auth.userId, "ASSIGN_SUBSTITUTE_OPERATOR", "job_executions", jobId, {
        job_code: job.job_code,
        from_operator: job.operator_name,
        to_operator: subOp.name,
        hours_worked_outgoing: d.hours_worked_outgoing,
        partial_wage: partialWageAmount,
        current_meter: d.current_meter ?? null,
      });

      return {
        action: "ASSIGN_SUBSTITUTE",
        jobId,
        jobCode: job.job_code,
        fromOperator: job.operator_name,
        toOperator: subOp.name,
        partialWageAmount,
      };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Substitute action failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("BADREQ:")) return NextResponse.json({ error: msg.replace("BADREQ:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
