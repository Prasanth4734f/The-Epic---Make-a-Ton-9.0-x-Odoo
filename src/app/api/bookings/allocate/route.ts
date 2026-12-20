import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const allocSchema = z.object({
  booking_id: z.coerce.number().int().positive(),
  equipment_id: z.coerce.number().int().positive(),
  operator_id: z.coerce.number().int().positive(),
  scheduled_date: z.string().min(8),
  travel_time_mins: z.coerce.number().int().min(0).optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = allocSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid allocation request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const booking = db.prepare(`
        SELECT b.*, f.user_id as farmer_user_id, f.name as farmer_name,
               fl.field_name, fl.area_acres, v.name as village_name, v.distance_km
        FROM bookings b
        JOIN farmers f ON f.id = b.farmer_id
        JOIN fields fl ON fl.id = b.field_id
        JOIN villages v ON v.id = fl.village_id
        WHERE b.id = ?
      `).get(d.booking_id) as {
        id: number; booking_code: string; farmer_id: number; field_id: number;
        farmer_user_id: number | null; farmer_name: string; field_name: string;
        area_acres: number; village_name: string; distance_km: number; status: string;
        preferred_date: string;
      } | undefined;

      if (!booking) throw new Error("NOTFOUND:Booking not found");
      if (booking.status === "CANCELLED" || booking.status === "COMPLETED") {
        throw new Error("CONFLICT:Cannot allocate a cancelled or completed booking");
      }

      // Enforce farmer's requested date — manager cannot alter it during allocation
      const lockedDate = booking.preferred_date;

      const eq = db.prepare("SELECT * FROM equipment WHERE id = ?").get(d.equipment_id) as {
        id: number; asset_code: string; name: string; status: string; engine_hours: number;
      } | undefined;
      if (!eq) throw new Error("NOTFOUND:Equipment not found");
      if (eq.status === "BREAKDOWN" || eq.status === "MAINTENANCE" || eq.status === "RETIRED") {
        throw new Error(`CONFLICT:Machine ${eq.asset_code} is currently ${eq.status}`);
      }

      const op = db.prepare("SELECT * FROM operators WHERE id = ?").get(d.operator_id) as {
        id: number; name: string; user_id: number | null; status: string;
      } | undefined;
      if (!op) throw new Error("NOTFOUND:Operator not found");

      const opLeave = db.prepare(`
        SELECT id, reason FROM operator_leaves
        WHERE operator_id = ? AND leave_date = ? AND status = 'APPROVED'
        LIMIT 1
      `).get(d.operator_id, lockedDate) as { id: number; reason: string } | undefined;
      if (opLeave) {
        throw new Error(`CONFLICT:Operator ${op.name} is on approved leave on ${lockedDate} (${opLeave.reason}). Cannot assign.`);
      }

      const svcBlock = db.prepare(`
        SELECT id, service_type, status FROM service_blocks
        WHERE equipment_id = ? AND service_date = ? AND status IN ('SCHEDULED','CHECKED_IN')
        LIMIT 1
      `).get(d.equipment_id, lockedDate) as { id: number; service_type: string; status: string } | undefined;
      if (svcBlock) {
        throw new Error(`CONFLICT:${eq.asset_code} is blocked for scheduled service (${svcBlock.service_type}) on ${lockedDate}`);
      }

      const eqConflict = db.prepare(`
        SELECT id FROM machine_allocations WHERE equipment_id = ? AND scheduled_date = ? AND status = 'ACTIVE' AND booking_id != ?
      `).get(d.equipment_id, lockedDate, d.booking_id);
      if (eqConflict) {
        throw new Error(`CONFLICT:${eq.asset_code} is already allocated on ${lockedDate}`);
      }

      const opConflict = db.prepare(`
        SELECT id FROM operator_allocations WHERE operator_id = ? AND scheduled_date = ? AND status = 'ACTIVE' AND booking_id != ?
      `).get(d.operator_id, lockedDate, d.booking_id);
      if (opConflict) {
        throw new Error(`CONFLICT:Operator ${op.name} is already allocated on ${lockedDate}`);
      }

      const travelMins = d.travel_time_mins ?? Math.max(15, Math.round(booking.distance_km * 3));

      // Release prior allocations on this booking if re-allocating
      db.prepare("UPDATE machine_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(d.booking_id);
      db.prepare("UPDATE operator_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(d.booking_id);

      db.prepare(`
        INSERT INTO machine_allocations (booking_id, equipment_id, scheduled_date, travel_time_mins, status, allocated_by)
        VALUES (?, ?, ?, ?, 'ACTIVE', ?)
      `).run(d.booking_id, d.equipment_id, lockedDate, travelMins, auth.userId);

      db.prepare(`
        INSERT INTO operator_allocations (booking_id, operator_id, scheduled_date, status, allocated_by)
        VALUES (?, ?, ?, 'ACTIVE', ?)
      `).run(d.booking_id, d.operator_id, lockedDate, auth.userId);

      db.prepare("UPDATE bookings SET status = 'ALLOCATED' WHERE id = ?").run(d.booking_id);
      db.prepare("UPDATE booking_queue SET status = 'ALLOCATED' WHERE booking_id = ?").run(d.booking_id);
      db.prepare("UPDATE equipment SET status = 'RENTED' WHERE id = ?").run(d.equipment_id);
      db.prepare("UPDATE operators SET status = 'ON_JOB' WHERE id = ?").run(d.operator_id);

      // Create or update job execution
      const existingJob = db.prepare("SELECT id, job_code FROM job_executions WHERE booking_id = ?").get(d.booking_id) as {
        id: number; job_code: string;
      } | undefined;

      let jobId: number;
      let jobCode: string;
      if (existingJob) {
        jobId = existingJob.id;
        jobCode = existingJob.job_code;
        db.prepare(`
          UPDATE job_executions
          SET equipment_id = ?, operator_id = ?, scheduled_time = ?, status = 'ASSIGNED',
              start_hour_meter = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(d.equipment_id, d.operator_id, lockedDate, eq.engine_hours, jobId);
      } else {
        const jMax = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM job_executions").get() as { m: number };
        jobCode = `JOB-${jMax.m + 5001}`;
        const jRes = db.prepare(`
          INSERT INTO job_executions (
            job_code, booking_id, farmer_id, field_id, equipment_id, operator_id,
            scheduled_time, start_hour_meter, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ASSIGNED')
        `).run(jobCode, d.booking_id, booking.farmer_id, booking.field_id, d.equipment_id, d.operator_id, lockedDate, eq.engine_hours);
        jobId = Number(jRes.lastInsertRowid);
      }

      // Immediately create GST-0% invoice on allocation so it appears in Farmer Bills & Dues right away
      const existingInv = db.prepare("SELECT id, invoice_no FROM invoices WHERE job_id = ?").get(jobId) as { id: number; invoice_no: string } | undefined;
      let invoiceNo = existingInv?.invoice_no || "";
      if (!existingInv) {
        const bFull = db.prepare(`
          SELECT b.estimated_units, b.rate_per_unit, b.estimated_amount, ec.billing_unit
          FROM bookings b JOIN equipment_categories ec ON ec.id = b.category_id WHERE b.id = ?
        `).get(d.booking_id) as { estimated_units: number; rate_per_unit: number; estimated_amount: number; billing_unit: string };
        const invMax = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM invoices").get() as { m: number };
        invoiceNo = `INV-${new Date().getFullYear()}-${String(invMax.m + 1001)}`;
        const iRes = db.prepare(`
          INSERT INTO invoices (
            invoice_no, farmer_id, job_id, billing_basis, quantity, unit_rate,
            subtotal, discount_amount, gst_amount, total_amount, paid_amount, balance_amount,
            status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?, 'UNPAID', ?)
        `).run(
          invoiceNo, booking.farmer_id, jobId, bFull.billing_unit,
          bFull.estimated_units, bFull.rate_per_unit, bFull.estimated_amount,
          bFull.estimated_amount, bFull.estimated_amount,
          `Allocated booking ${booking.booking_code} (${eq.asset_code}). GST ₹0 Exempt (Agri Machinery Hire).`
        );
        const invId = Number(iRes.lastInsertRowid);
        const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(booking.farmer_id) as { balance_after: number } | undefined;
        const newBal = (prevLedger?.balance_after || 0) + bFull.estimated_amount;
        db.prepare(`
          INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
          VALUES (?, 'INVOICE_DEBIT', 'invoices', ?, ?, ?, ?)
        `).run(booking.farmer_id, invId, bFull.estimated_amount, newBal, `Invoice ${invoiceNo} (${booking.booking_code} allocated)`);
      }

      logAudit(db, auth.userId, "ALLOCATE_BOOKING", "bookings", d.booking_id, {
        bookingCode: booking.booking_code, jobCode, equipment: eq.asset_code, operator: op.name, travelMins,
      });

      createNotification(
        db,
        op.user_id,
        null,
        `New Job Assigned: ${jobCode}`,
        `${eq.asset_code} assigned for ${booking.farmer_name} (${booking.village_name}, ${booking.area_acres} acres) on ${lockedDate}. Travel ~${travelMins} mins.`,
        `नया कार्य मिला: ${jobCode} | मशीन: ${eq.asset_code} | किसान: ${booking.farmer_name}, ${booking.village_name} (${booking.area_acres} एकड़)`,
        "JOB",
        "job_executions",
        jobId
      );

      createNotification(
        db,
        booking.farmer_user_id,
        null,
        `Machine Allocated: ${eq.asset_code}`,
        `Your booking ${booking.booking_code} is assigned to ${eq.name} with operator ${op.name} on ${lockedDate}.`,
        `आपकी बुकिंग ${booking.booking_code} के लिए मशीन ${eq.asset_code} और ऑपरेटर ${op.name} निर्धारित किए गए हैं। दिनांक: ${lockedDate}।`,
        "BOOKING",
        "bookings",
        d.booking_id
      );
      createNotification(
        db,
        null,
        "OWNER",
        `Allocated: ${booking.booking_code} → ${eq.asset_code}`,
        `${eq.asset_code} & ${op.name} assigned to ${booking.farmer_name} (${booking.village_name}) on ${lockedDate}.`,
        `आवंटन: ${booking.booking_code} → ${eq.asset_code} (${op.name})`,
        "BOOKING",
        "bookings",
        d.booking_id
      );

      return { jobId, jobCode, bookingCode: booking.booking_code, travelMins, invoiceNo };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Allocation failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
