import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { JOB_STATUSES } from "@/lib/constants";

const statusSchema = z.object({
  status: z.enum(JOB_STATUSES),
  start_hour_meter: z.coerce.number().min(0).optional(),
  end_hour_meter: z.coerce.number().min(0).optional(),
  area_covered_acres: z.coerce.number().min(0).optional(),
  actual_hours: z.coerce.number().min(0).optional(),
  notes: z.string().optional(),
  gps_lat: z.coerce.number().optional().nullable(),
  gps_lng: z.coerce.number().optional().nullable(),
  offline_synced: z.boolean().optional(),
  request_completion: z.boolean().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const body = await req.json();
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid status update" }, { status: 400 });
    }
    const d = parsed.data;

    const updated = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, b.category_id, b.booking_code, b.rate_per_unit, b.estimated_units, b.group_id,
               f.user_id as farmer_user_id, f.name as farmer_name,
               fl.area_acres,
               ec.code as category_code, ec.name as category_name, ec.billing_unit,
               bg.discount_pct as group_discount_pct,
               op.hourly_wage_rate, e.asset_code
        FROM job_executions j
        JOIN bookings b ON b.id = j.booking_id
        JOIN farmers f ON f.id = j.farmer_id
        JOIN fields fl ON fl.id = j.field_id
        JOIN equipment_categories ec ON ec.id = b.category_id
        LEFT JOIN booking_groups bg ON bg.id = b.group_id
        JOIN operators op ON op.id = j.operator_id
        JOIN equipment e ON e.id = j.equipment_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_id: number; booking_code: string;
        equipment_id: number; operator_id: number; farmer_id: number; farmer_user_id: number | null;
        farmer_name: string; start_hour_meter: number | null; end_hour_meter: number | null;
        actual_hours: number; stuck_hours: number; area_covered_acres: number; area_acres: number;
        rate_per_unit: number; estimated_units: number; group_discount_pct: number | null;
        category_code: string; category_name: string; billing_unit: string;
        hourly_wage_rate: number; asset_code: string; status: string;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
        throw new Error("FORBIDDEN:This job is not assigned to you");
      }

      // Enforce one active job at a time per operator
      if (["ACCEPTED", "ON_THE_WAY", "IN_PROGRESS"].includes(d.status) && job.status === "ASSIGNED") {
        const otherActive = db.prepare(`
          SELECT id, job_code, status FROM job_executions
          WHERE operator_id = ? AND id != ?
            AND status IN ('ACCEPTED', 'ON_THE_WAY', 'IN_PROGRESS', 'PAUSED', 'STUCK_IN_SOIL', 'DISPUTED')
          LIMIT 1
        `).get(job.operator_id, jobId) as { id: number; job_code: string; status: string } | undefined;
        if (otherActive) {
          throw new Error(`CONFLICT:You already have an active job (${otherActive.job_code}). Please finish it before accepting or starting another request.`);
        }
      }

      // Fetch machine engine hours & last warehouse collected meter for strict meter validation
      const eqRow = db.prepare("SELECT engine_hours FROM equipment WHERE id = ?").get(job.equipment_id) as { engine_hours: number } | undefined;
      const lastCollected = db.prepare(`
        SELECT meter_reading FROM vehicle_warehouse_logs
        WHERE job_id = ? AND event_type = 'COLLECTED' AND meter_reading IS NOT NULL
        ORDER BY id DESC LIMIT 1
      `).get(jobId) as { meter_reading: number } | undefined;
      const minStartMeter = Math.max(
        0,
        Number(eqRow?.engine_hours ?? 0),
        Number(lastCollected?.meter_reading ?? 0)
      );

      if (d.start_hour_meter != null) {
        if (d.start_hour_meter < minStartMeter) {
          throw new Error(`INVALID:Invalid start meter (${d.start_hour_meter} hrs). It cannot be less than the previous reading (${minStartMeter} hrs).`);
        }
      }

      const startMeter = d.start_hour_meter ?? job.start_hour_meter ?? minStartMeter;
      const endMeter = d.end_hour_meter ?? job.end_hour_meter;

      if (d.end_hour_meter != null && d.end_hour_meter < startMeter) {
        throw new Error(`INVALID:Invalid end meter (${d.end_hour_meter} hrs). It cannot be less than the start meter (${startMeter} hrs).`);
      }
      if (endMeter != null && endMeter < startMeter) {
        throw new Error(`INVALID:Invalid end meter (${endMeter} hrs). It cannot be less than the start meter (${startMeter} hrs).`);
      }

      let actualHours = d.actual_hours ?? job.actual_hours;

      if (endMeter != null && endMeter >= startMeter && (d.end_hour_meter != null || d.actual_hours == null)) {
        const meterDiff = Number((endMeter - startMeter).toFixed(2));
        actualHours = Math.max(0, Number((meterDiff - (job.stuck_hours || 0)).toFixed(2)));
        if (actualHours === 0 && meterDiff > 0) {
          actualHours = meterDiff;
        }
        if (d.actual_hours != null && d.actual_hours > 0) {
          actualHours = Number(d.actual_hours.toFixed(2));
        }
      } else if (d.actual_hours != null && d.actual_hours > 0) {
        actualHours = Number(d.actual_hours.toFixed(2));
      }

      const area = d.area_covered_acres ?? job.area_covered_acres;
      const actualStartTime = d.status === "IN_PROGRESS" ? new Date().toISOString() : null;
      const actualEndTime = d.status === "COMPLETED" ? new Date().toISOString() : null;

      // Handle Operator Completion Request (Manager reviews details before marking COMPLETED)
      const isCompletionRequest = Boolean(d.request_completion && auth.role === "OPERATOR");
      const existingNotesRow = db.prepare("SELECT notes FROM job_executions WHERE id = ?").get(jobId) as { notes: string | null };
      const opHasSubmitted = String(existingNotesRow.notes || "").includes("[COMPLETION_REQUESTED:") || job.end_hour_meter != null || endMeter != null;
      if (d.status === "COMPLETED" && !isCompletionRequest && !opHasSubmitted && job.status !== "COMPLETED") {
        throw new Error("CONFLICT:Operator must submit work details (completion request) before marking COMPLETED.");
      }
      const effectiveStatus = isCompletionRequest ? "IN_PROGRESS" : d.status;
      const cleanedNotes = (d.notes ?? existingNotesRow.notes ?? "").replace(/\[COMPLETION_REQUESTED[^\]]*\]\s*/g, "").trim();
      const finalNotes = isCompletionRequest
        ? `[COMPLETION_REQUESTED:${new Date().toISOString().slice(0, 10)}] ${cleanedNotes}`.trim()
        : cleanedNotes || null;

      db.prepare(`
        UPDATE job_executions
        SET status = ?,
            start_hour_meter = ?,
            end_hour_meter = COALESCE(?, end_hour_meter),
            actual_hours = ?,
            area_covered_acres = ?,
            actual_start_time = COALESCE(actual_start_time, ?),
            actual_end_time = COALESCE(?, actual_end_time),
            notes = ?,
            gps_lat = COALESCE(?, gps_lat),
            gps_lng = COALESCE(?, gps_lng),
            offline_synced = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        effectiveStatus, startMeter, endMeter ?? null, actualHours, area,
        actualStartTime, actualEndTime, finalNotes,
        d.gps_lat ?? null, d.gps_lng ?? null, d.offline_synced === false ? 0 : 1, jobId
      );

      if (isCompletionRequest) {
        // Immediately record/update operator wage based on submitted hours so Earnings & Manager Payments update right away
        const wageHours = actualHours > 0 ? actualHours : Math.max(1, Number((job.estimated_units || 1).toFixed(2)));
        const grossWage = Math.round(wageHours * job.hourly_wage_rate);
        const existingWage = db.prepare("SELECT id, paid_status FROM operator_wages WHERE job_id = ?").get(jobId) as { id: number; paid_status: string } | undefined;
        if (existingWage) {
          if (existingWage.paid_status === "PENDING") {
            db.prepare("UPDATE operator_wages SET hours_worked = ?, hourly_rate = ?, gross_wage = ? WHERE id = ?")
              .run(wageHours, job.hourly_wage_rate, grossWage, existingWage.id);
          }
        } else {
          db.prepare(`
            INSERT INTO operator_wages (operator_id, job_id, work_date, hours_worked, hourly_rate, gross_wage, paid_status)
            VALUES (?, ?, date('now'), ?, ?, ?, 'PENDING')
          `).run(job.operator_id, jobId, wageHours, job.hourly_wage_rate, grossWage);
        }

        createNotification(
          db,
          null,
          "MANAGER",
          `Completion Request: ${job.job_code}`,
          `Operator submitted details for ${job.job_code} (${actualHours} hrs, ${area} ac, stuck: ${job.stuck_hours || 0} hrs). Wage ₹${grossWage} calculated. Please review and mark COMPLETED.`,
          `कार्य पूर्णता अनुरोध (${job.job_code}): ${actualHours} घंटे, ${area} एकड़। वेतन: ₹${grossWage}। कृपया जांच कर पूर्ण (COMPLETED) चिह्नित करें।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      if (d.status === "IN_PROGRESS") {
        db.prepare("UPDATE bookings SET status = 'IN_PROGRESS' WHERE id = ?").run(job.booking_id);
        db.prepare("INSERT INTO hour_meter_readings (equipment_id, job_id, reading_type, meter_value, recorded_by) VALUES (?, ?, 'START', ?, ?)").run(job.equipment_id, jobId, startMeter, auth.userId);
      }

      if (d.status === "PAUSED" && job.status !== "PAUSED") {
        const timeStr = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
        db.prepare(`
          INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
          VALUES (?, ?, 'PAUSED', ?, ?)
        `).run(job.operator_id, jobId, timeStr, `Work paused on ${job.job_code}`);

        createNotification(
          db,
          job.farmer_user_id,
          null,
          `Work Paused: ${job.job_code}`,
          `Operator paused field work on ${job.job_code} (${job.asset_code}) at ${timeStr}.`,
          `कार्य रुका (${job.job_code}): ऑपरेटर ने ${timeStr} पर कार्य रोका (Paused) है।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      if (d.status === "IN_PROGRESS" && job.status === "PAUSED") {
        const timeStr = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
        db.prepare(`
          INSERT INTO operator_activity_logs (operator_id, job_id, event_type, event_time, notes)
          VALUES (?, ?, 'RESUMED', ?, ?)
        `).run(job.operator_id, jobId, timeStr, `Work resumed on ${job.job_code}`);

        createNotification(
          db,
          job.farmer_user_id,
          null,
          `Work Resumed: ${job.job_code}`,
          `Operator resumed field work on ${job.job_code} (${job.asset_code}) at ${timeStr}.`,
          `कार्य पुनः शुरू (${job.job_code}): ऑपरेटर ने ${timeStr} पर कार्य दोबारा शुरू (Resumed) किया है।`,
          "JOB",
          "job_executions",
          jobId
        );
      }

      if (effectiveStatus === "COMPLETED") {
        if (endMeter != null && endMeter > startMeter) {
          db.prepare("UPDATE equipment SET engine_hours = MAX(engine_hours, ?) WHERE id = ?").run(endMeter, job.equipment_id);
          db.prepare("INSERT INTO hour_meter_readings (equipment_id, job_id, reading_type, meter_value, recorded_by) VALUES (?, ?, 'END', ?, ?)").run(job.equipment_id, jobId, endMeter, auth.userId);
        } else if (actualHours > 0) {
          db.prepare("UPDATE equipment SET engine_hours = engine_hours + ? WHERE id = ?").run(actualHours, job.equipment_id);
        }

        // Check service interval & send service alerts to Operator and Manager if due/upcoming
        const eqSvc = db.prepare(`
          SELECT id, asset_code, name, engine_hours, last_service_hours, service_interval_hours
          FROM equipment WHERE id = ?
        `).get(job.equipment_id) as {
          id: number; asset_code: string; name: string; engine_hours: number; last_service_hours: number; service_interval_hours: number;
        } | undefined;
        if (eqSvc) {
          const hrsSince = Number((eqSvc.engine_hours - eqSvc.last_service_hours).toFixed(1));
          if (hrsSince >= eqSvc.service_interval_hours * 0.85) {
            const isOver = hrsSince >= eqSvc.service_interval_hours;
            createNotification(
              db, null, "OPERATOR",
              `Service Alert (${isOver ? "OVERDUE" : "DUE SOON"}): ${eqSvc.asset_code}`,
              `${eqSvc.name} reached ${hrsSince} hrs since last service (limit ${eqSvc.service_interval_hours} hrs).`,
              `सर्विस अलर्ट (${eqSvc.asset_code}): ${hrsSince} घंटे पूरे — सर्विस आवश्यक।`,
              "SERVICE", "equipment", eqSvc.id
            );
            createNotification(
              db, null, "MECHANIC",
              `Service Alert (${isOver ? "OVERDUE" : "DUE SOON"}): ${eqSvc.asset_code}`,
              `${eqSvc.name} reached ${hrsSince} / ${eqSvc.service_interval_hours} hrs. Schedule service date in Mechanic Portal.`,
              `सर्विस अलर्ट (${eqSvc.asset_code}): ${hrsSince} / ${eqSvc.service_interval_hours} घंटे।`,
              "SERVICE", "equipment", eqSvc.id
            );
            createNotification(
              db, null, "MANAGER",
              `Service Alert (${isOver ? "OVERDUE" : "DUE SOON"}): ${eqSvc.asset_code}`,
              `${eqSvc.name} reached ${hrsSince} / ${eqSvc.service_interval_hours} hrs. Schedule service before next dispatch.`,
              `सर्विस अलर्ट (${eqSvc.asset_code}): ${hrsSince} / ${eqSvc.service_interval_hours} घंटे।`,
              "SERVICE", "equipment", eqSvc.id
            );
          }
        }

        // Record operator wage (idempotent check; ensures wage is created even for acre-based jobs)
        const existingWage = db.prepare("SELECT id FROM operator_wages WHERE job_id = ?").get(jobId);
        const wageHours = actualHours > 0 ? actualHours : Math.max(1, Number((job.estimated_units || 1).toFixed(2)));
        if (!existingWage) {
          const grossWage = Math.round(wageHours * job.hourly_wage_rate);
          db.prepare(`
            INSERT INTO operator_wages (operator_id, job_id, work_date, hours_worked, hourly_rate, gross_wage, paid_status)
            VALUES (?, ?, date('now'), ?, ?, ?, 'PENDING')
          `).run(job.operator_id, jobId, wageHours, job.hourly_wage_rate, grossWage);
        }

        // Auto-update (or create) GST-0% invoice right when operator finishes progress
        const quantity = job.billing_unit === "HOUR"
          ? Math.max(0.5, actualHours || job.estimated_units)
          : Math.max(0.1, area || job.area_acres);
        const subtotal = Math.round(quantity * job.rate_per_unit);
        const discountPct = job.group_discount_pct || 0;
        const discountAmount = Math.round((subtotal * discountPct) / 100);
        const totalAmount = Math.max(0, subtotal - discountAmount);

        const existingInv = db.prepare("SELECT id, invoice_no, paid_amount FROM invoices WHERE job_id = ?").get(jobId) as {
          id: number; invoice_no: string; paid_amount: number;
        } | undefined;

        let invoiceNo = "";
        if (existingInv) {
          invoiceNo = existingInv.invoice_no;
          const newBalance = Math.max(0, Number((totalAmount - (existingInv.paid_amount || 0)).toFixed(2)));
          const newInvStatus = newBalance <= 0.01 ? "PAID" : (existingInv.paid_amount || 0) > 0 ? "PARTIAL" : "UNPAID";
          db.prepare(`
            UPDATE invoices
            SET quantity = ?, subtotal = ?, discount_amount = ?, total_amount = ?, balance_amount = ?, status = ?, notes = ?
            WHERE id = ?
          `).run(
            quantity, subtotal, discountAmount, totalAmount, newBalance, newInvStatus,
            `Updated on job completion (${job.job_code}). Actual: ${actualHours} hrs, ${area} ac. Stuck excluded: ${job.stuck_hours || 0} hrs. GST ₹0 Exempt.`,
            existingInv.id
          );
        } else {
          const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM invoices").get() as { m: number };
          invoiceNo = `INV-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;
          const iRes = db.prepare(`
            INSERT INTO invoices (
              invoice_no, farmer_id, job_id, billing_basis, quantity, unit_rate,
              subtotal, discount_amount, gst_amount, total_amount, paid_amount, balance_amount,
              status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'UNPAID', ?)
          `).run(
            invoiceNo, job.farmer_id, jobId, job.billing_unit, quantity, job.rate_per_unit,
            subtotal, discountAmount, totalAmount, totalAmount,
            `Generated on job completion (${job.job_code}). Stuck excluded: ${job.stuck_hours || 0} hrs. GST ₹0 Exempt.`
          );
          const invId = Number(iRes.lastInsertRowid);
          const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(job.farmer_id) as { balance_after: number } | undefined;
          const newBal = (prevLedger?.balance_after || 0) + totalAmount;
          db.prepare(`
            INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
            VALUES (?, 'INVOICE_DEBIT', 'invoices', ?, ?, ?, ?)
          `).run(job.farmer_id, invId, totalAmount, newBal, `Invoice ${invoiceNo} (${job.job_code} completed)`);
        }

        // Notify farmer with updated bill amount
        createNotification(
          db,
          job.farmer_user_id,
          null,
          `Job Completed & Bill Updated: ${invoiceNo}`,
          `Operator finished ${job.job_code} (${actualHours} hrs, ${area} acres). Bill updated to ₹${totalAmount} (GST ₹0). Please verify work.`,
          `कार्य पूर्ण (${job.job_code}): ${actualHours} घंटे, ${area} एकड़। आपका बिल ${invoiceNo} अपडेट हो गया है: ₹${totalAmount} (GST ₹0)। कृपया कार्य की पुष्टि करें।`,
          "JOB",
          "job_executions",
          jobId
        );

        // Straw Reaper Recommendation after Combine Harvesting!
        if (job.category_code === "HARVESTER") {
          createNotification(
            db,
            job.farmer_user_id,
            null,
            "Recommended: Book Straw Reaper",
            "Combine harvesting is complete! Book a Straw Reaper (₹1,200/acre) to collect crop residue as valuable fodder.",
            "हार्वेस्टर कटाई पूरी हो गई है! अब स्ट्रॉ रीपर बुक करें (₹1,200/एकड़) और खेत से भूसा प्राप्त करें।",
            "STRAW_REAPER",
            "job_executions",
            jobId
          );
          createNotification(
            db,
            null,
            "MANAGER",
            `Straw Reaper Lead: ${job.farmer_name}`,
            `Harvester job ${job.job_code} completed. Recommend follow-up for Straw Reaper booking.`,
            `हार्वेस्टर कार्य ${job.job_code} पूर्ण। किसान ${job.farmer_name} को स्ट्रॉ रीपर बुकिंग का सुझाव दें।`,
            "STRAW_REAPER",
            "job_executions",
            jobId
          );
        }
      }

      logAudit(db, auth.userId, "UPDATE_JOB_STATUS", "job_executions", jobId, {
        job_code: job.job_code, status: d.status, actualHours, area, startMeter, endMeter,
      });

      return { jobId, status: effectiveStatus, requestCompletion: isCompletionRequest, actualHours, area };
    });

    return NextResponse.json({ ok: true, updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update job status";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
