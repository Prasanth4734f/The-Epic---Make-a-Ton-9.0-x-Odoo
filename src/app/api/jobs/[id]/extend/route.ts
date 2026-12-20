import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const extendSchema = z.object({
  action: z.enum(["OPERATOR_REQUEST", "MANAGER_ASK_FARMER", "FARMER_RESPOND", "MANAGER_NOTIFY_OPERATOR"]),
  extension_id: z.coerce.number().int().positive().optional(),
  extra_minutes: z.coerce.number().int().min(15).max(480).default(60),
  message: z.string().optional(),
  next_booking_id: z.coerce.number().int().positive().optional(),
  accept: z.boolean().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId) || jobId <= 0) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsed = extendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid extension request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, e.asset_code, op.name as operator_name, op.user_id as operator_user_id,
               b.preferred_date, b.category_id
        FROM job_executions j
        JOIN equipment e ON e.id = j.equipment_id
        JOIN operators op ON op.id = j.operator_id
        JOIN bookings b ON b.id = j.booking_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_id: number; equipment_id: number; operator_id: number;
        asset_code: string; operator_name: string; operator_user_id: number | null;
        preferred_date: string; category_id: number;
      } | undefined;
      if (!job) throw new Error("NOTFOUND:Job not found");

      if (d.action === "OPERATOR_REQUEST") {
        // Find any next booking on the same machine or category on that date
        const nextBooking = db.prepare(`
          SELECT b.id, b.booking_code, b.farmer_id, f.name as farmer_name
          FROM bookings b
          JOIN farmers f ON f.id = b.farmer_id
          LEFT JOIN machine_allocations ma ON ma.booking_id = b.id AND ma.status = 'ACTIVE'
          WHERE b.id != ? AND b.preferred_date = ? AND b.status IN ('QUEUED','ALLOCATED')
            AND (ma.equipment_id = ? OR b.category_id = ?)
          ORDER BY b.created_at ASC LIMIT 1
        `).get(job.booking_id, job.preferred_date, job.equipment_id, job.category_id) as {
          id: number; booking_code: string; farmer_id: number; farmer_name: string;
        } | undefined;

        const opMsg = d.message?.trim() || `Work is still pending on ${job.job_code} (${job.asset_code}); requesting ~${d.extra_minutes} mins extension.`;
        const res = db.prepare(`
          INSERT INTO slot_extensions (job_id, operator_id, next_booking_id, next_farmer_id, extra_minutes, operator_message, status)
          VALUES (?, ?, ?, ?, ?, ?, 'OP_REQUESTED')
        `).run(jobId, job.operator_id, nextBooking?.id ?? null, nextBooking?.farmer_id ?? null, d.extra_minutes, opMsg);
        const extId = Number(res.lastInsertRowid);

        createNotification(
          db,
          null,
          "MANAGER",
          `Slot Extending: ${job.job_code} (${job.asset_code})`,
          `${job.operator_name} says work is still pending (+${d.extra_minutes} mins): "${opMsg}".${nextBooking ? ` Next slot: ${nextBooking.booking_code} (${nextBooking.farmer_name}).` : ""}`,
          `स्लॉट समय बढ़ाने का अनुरोध (${job.job_code}): ${job.operator_name} ने +${d.extra_minutes} मिनट का समय मांगा है।`,
          "JOB",
          "slot_extensions",
          extId
        );
        logAudit(db, auth.userId, "OPERATOR_SLOT_EXTEND_REQ", "slot_extensions", extId, { job_code: job.job_code, extra_minutes: d.extra_minutes });
        return { id: extId, status: "OP_REQUESTED" };
      }

      if (d.action === "MANAGER_ASK_FARMER") {
        if (auth.role !== "MANAGER" && auth.role !== "OWNER") throw new Error("FORBIDDEN:Only Manager can forward to farmer");
        if (!d.extension_id) throw new Error("INVALID:extension_id is required");
        const ext = db.prepare("SELECT * FROM slot_extensions WHERE id = ?").get(d.extension_id) as {
          id: number; next_booking_id: number | null; next_farmer_id: number | null; extra_minutes: number;
        } | undefined;
        if (!ext) throw new Error("NOTFOUND:Extension request not found");

        const targetBookingId = d.next_booking_id || ext.next_booking_id;
        if (!targetBookingId) throw new Error("INVALID:Please select the next-slot booking/farmer to notify");

        const nb = db.prepare(`
          SELECT b.id, b.booking_code, b.farmer_id, f.user_id as farmer_user_id, f.name as farmer_name
          FROM bookings b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ?
        `).get(targetBookingId) as {
          id: number; booking_code: string; farmer_id: number; farmer_user_id: number | null; farmer_name: string;
        } | undefined;
        if (!nb) throw new Error("NOTFOUND:Next slot booking not found");

        const mgrNote = d.message?.trim() || `Current job (${job.asset_code}) is taking ~${ext.extra_minutes} mins extra. Is it okay if your slot starts slightly later, or would you like to reject?`;
        db.prepare(`
          UPDATE slot_extensions
          SET next_booking_id = ?, next_farmer_id = ?, manager_note = ?, status = 'SENT_TO_FARMER', updated_at = datetime('now')
          WHERE id = ?
        `).run(nb.id, nb.farmer_id, mgrNote, d.extension_id);

        createNotification(
          db,
          nb.farmer_user_id,
          null,
          `Slot Delay Request: ${nb.booking_code}`,
          mgrNote,
          `स्लॉट समय सूचना (${nb.booking_code}): पिछला कार्य ~${ext.extra_minutes} मिनट अधिक चल रहा है। क्या आप इंतजार करेंगे या अस्वीकार करना चाहेंगे?`,
          "BOOKING",
          "slot_extensions",
          d.extension_id
        );
        logAudit(db, auth.userId, "MANAGER_ASK_NEXT_FARMER", "slot_extensions", d.extension_id, { next_booking_id: nb.id });
        return { id: d.extension_id, status: "SENT_TO_FARMER" };
      }

      if (d.action === "FARMER_RESPOND") {
        if (!d.extension_id) throw new Error("INVALID:extension_id is required");
        const ext = db.prepare("SELECT * FROM slot_extensions WHERE id = ?").get(d.extension_id) as {
          id: number; next_farmer_id: number | null; next_booking_id: number | null; extra_minutes: number;
        } | undefined;
        if (!ext) throw new Error("NOTFOUND:Extension request not found");
        if (auth.role === "FARMER" && auth.farmerId && ext.next_farmer_id !== auth.farmerId) {
          throw new Error("FORBIDDEN:Not your slot extension request");
        }

        const accepted = Boolean(d.accept);
        const newStatus = accepted ? "FARMER_ACCEPTED" : "FARMER_REJECTED";
        const respNote = d.message?.trim() || (accepted ? "Okay, I can wait for the extended slot." : "Rejected delay — need machine on time or reschedule.");

        db.prepare(`
          UPDATE slot_extensions
          SET status = ?, farmer_response_note = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(newStatus, respNote, d.extension_id);

        createNotification(
          db,
          null,
          "MANAGER",
          accepted ? `Farmer Accepted Delay: ${job.job_code}` : `Farmer REJECTED Delay: ${job.job_code}`,
          accepted
            ? `Next-slot farmer (${auth.name}) accepted the +${ext.extra_minutes} min delay: "${respNote}". Send confirmation to Operator ${job.operator_name}.`
            : `Next-slot farmer (${auth.name}) REJECTED the slot delay: "${respNote}". Please reassign another machine/operator!`,
          accepted
            ? `अगले किसान ने देरी स्वीकार कर ली है। कृपया ऑपरेटर ${job.operator_name} को सूचित करें।`
            : `अगले किसान ने स्लॉट देरी अस्वीकार कर दी है! कृपया तुरंत वैकल्पिक मशीन/ऑपरेटर देखें।`,
          "ALERT",
          "slot_extensions",
          d.extension_id
        );
        logAudit(db, auth.userId, `FARMER_${newStatus}`, "slot_extensions", d.extension_id, { accepted, respNote });
        return { id: d.extension_id, status: newStatus };
      }

      // MANAGER_NOTIFY_OPERATOR
      if (auth.role !== "MANAGER" && auth.role !== "OWNER") throw new Error("FORBIDDEN:Only Manager can notify operator");
      if (!d.extension_id) throw new Error("INVALID:extension_id is required");
      const msgToOp = d.message?.trim() || `Next-slot farmer approved your slot extension. Please finish the current field work cleanly.`;
      db.prepare("UPDATE slot_extensions SET status = 'NOTIFIED_OPERATOR', updated_at = datetime('now') WHERE id = ?").run(d.extension_id);

      createNotification(
        db,
        job.operator_user_id,
        null,
        `Extension Approved: ${job.job_code}`,
        `${auth.name}: ${msgToOp}`,
        `प्रबंधक संदेश (${job.job_code}): अगले किसान ने समय विस्तार स्वीकार कर लिया है — आप कार्य पूरा करें।`,
        "JOB",
        "job_executions",
        jobId
      );
      logAudit(db, auth.userId, "MANAGER_NOTIFY_OPERATOR_EXTEND", "slot_extensions", d.extension_id, { job_code: job.job_code });
      return { id: d.extension_id, status: "NOTIFIED_OPERATOR" };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Slot extension failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
