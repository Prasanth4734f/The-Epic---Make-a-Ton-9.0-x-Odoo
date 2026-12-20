import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const cashStatusSchema = z.object({
  status: z.enum(["SEND_CASH_OTP", "PAID", "UNPAID"]),
  otp: z.string().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OPERATOR", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isFinite(jobId) || jobId <= 0) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsed = cashStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payment status" }, { status: 400 });
    }
    const { status, otp } = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, b.rate_per_unit, b.estimated_units, b.group_id, b.booking_code,
               ec.billing_unit, fl.area_acres,
               f.user_id as farmer_user_id, f.name as farmer_name,
               op.name as operator_name, e.asset_code,
               bg.discount_pct as group_discount_pct
        FROM job_executions j
        JOIN bookings b ON b.id = j.booking_id
        JOIN equipment_categories ec ON ec.id = b.category_id
        JOIN fields fl ON fl.id = j.field_id
        JOIN farmers f ON f.id = j.farmer_id
        JOIN operators op ON op.id = j.operator_id
        JOIN equipment e ON e.id = j.equipment_id
        LEFT JOIN booking_groups bg ON bg.id = b.group_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_code: string;
        farmer_id: number; farmer_user_id: number | null; farmer_name: string;
        operator_id: number; operator_name: string; asset_code: string;
        actual_hours: number; stuck_hours: number; area_covered_acres: number; area_acres: number;
        rate_per_unit: number; estimated_units: number; billing_unit: string;
        group_discount_pct: number | null;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "OPERATOR" && auth.operatorId && job.operator_id !== auth.operatorId) {
        throw new Error("FORBIDDEN:This job is not assigned to you");
      }

      const jobNotesRow = db.prepare("SELECT notes FROM job_executions WHERE id = ?").get(jobId) as { notes: string | null };
      const currentJobNotes = String(jobNotesRow.notes || "");

      if (status === "SEND_CASH_OTP") {
        const genOtp = String(crypto.randomInt(1000, 10000));
        const cleaned = currentJobNotes.replace(/\[CASH_OTP:[^\]]*\]\s*/g, "").trim();
        db.prepare("UPDATE job_executions SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(
          `[CASH_OTP:${genOtp}] ${cleaned}`.trim(),
          jobId
        );
        if (job.farmer_user_id) {
          createNotification(
            db,
            job.farmer_user_id,
            null,
            `Cash Payment OTP (${job.job_code}): ${genOtp}`,
            `Your Cash Payment OTP for ${job.job_code} (${job.asset_code}) is ${genOtp}. Share this with Operator ${job.operator_name} ONLY after paying cash to receive your instant paid invoice.`,
            `नकद भुगतान OTP (${job.job_code}): ${genOtp}। नकद भुगतान करने के बाद ही यह OTP ऑपरेटर ${job.operator_name} को बताएं ताकि आपको तुरंत रसीद मिल सके।`,
            "OTP",
            "job_executions",
            jobId
          );
        }
        logAudit(db, auth.userId, "SEND_CASH_OTP", "job_executions", jobId, { job_code: job.job_code });
        return { action: "SEND_CASH_OTP", sentTo: job.farmer_name };
      }

      // Ensure GST-0% invoice exists for this job
      let inv = db.prepare("SELECT * FROM invoices WHERE job_id = ?").get(jobId) as {
        id: number; invoice_no: string; total_amount: number; paid_amount: number; balance_amount: number;
        status: string; notes: string | null;
      } | undefined;

      if (!inv) {
        const quantity = job.billing_unit === "HOUR"
          ? Math.max(0.5, job.actual_hours || job.estimated_units)
          : Math.max(0.1, job.area_covered_acres || job.area_acres);
        const subtotal = Math.round(quantity * job.rate_per_unit);
        const discountPct = job.group_discount_pct || 0;
        const discountAmount = Math.round((subtotal * discountPct) / 100);
        const totalAmount = Math.max(0, subtotal - discountAmount);

        const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM invoices").get() as { m: number };
        const invoiceNo = `INV-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;
        const iRes = db.prepare(`
          INSERT INTO invoices (
            invoice_no, farmer_id, job_id, billing_basis, quantity, unit_rate,
            subtotal, discount_amount, gst_amount, total_amount, paid_amount, balance_amount,
            status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'UNPAID', ?)
        `).run(
          invoiceNo, job.farmer_id, jobId, job.billing_unit, quantity, job.rate_per_unit,
          subtotal, discountAmount, totalAmount, totalAmount,
          `Job ${job.job_code} (${job.asset_code}). GST ₹0 Exempt (Agri Machinery Hire).`
        );
        inv = {
          id: Number(iRes.lastInsertRowid),
          invoice_no: invoiceNo,
          total_amount: totalAmount,
          paid_amount: 0,
          balance_amount: totalAmount,
          status: "UNPAID",
          notes: null,
        };
      }

      if (status === "PAID") {
        if (inv.balance_amount <= 0.01 && inv.status === "PAID") {
          return { invoiceNo: inv.invoice_no, status: "PAID", amountPaid: 0, balance: 0, alreadyPaid: true };
        }

        // Mandatory 4-digit Farmer OTP verification for Operator cash confirmation
        if (auth.role === "OPERATOR") {
          const otpMatch = currentJobNotes.match(/\[CASH_OTP:(\d{4})\]/);
          if (!otpMatch) {
            throw new Error("CONFLICT:Send Cash Payment OTP to the Farmer first, then enter the 4-digit OTP.");
          }
          if (String(otp || "").trim() !== otpMatch[1]) {
            throw new Error("CONFLICT:Invalid Cash Payment OTP. Ask the Farmer for the 4-digit OTP sent to their account.");
          }
          db.prepare("UPDATE job_executions SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(
            currentJobNotes.replace(/\[CASH_OTP:\d{4}\]/g, "[CASH_OTP_VERIFIED]").trim(),
            jobId
          );
        }

        const amountDue = Number(inv.balance_amount.toFixed(2));
        const maxPay = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM payments").get() as { m: number };
        const paymentRef = `PAY-${new Date().getFullYear()}-${String(maxPay.m + 1001)}`;

        const pRes = db.prepare(`
          INSERT INTO payments (payment_ref, invoice_id, farmer_id, amount, method, upi_ref, received_by, notes)
          VALUES (?, ?, ?, ?, 'CASH', NULL, ?, ?)
        `).run(
          paymentRef,
          inv.id,
          job.farmer_id,
          amountDue,
          auth.userId,
          `Cash collected in field by Operator ${job.operator_name} (${job.job_code})`
        );
        const paymentId = Number(pRes.lastInsertRowid);

        const cleanedNotes = String(inv.notes || "").replace(/\[CASH_STATUS:[^\]]*\]\s*/g, "").trim();
        const nextNotes = `${cleanedNotes ? cleanedNotes + " " : ""}[CASH_STATUS:PAID_TO_OPERATOR]`.trim();
        db.prepare(`
          UPDATE invoices
          SET paid_amount = total_amount, balance_amount = 0, status = 'PAID', notes = ?
          WHERE id = ?
        `).run(nextNotes, inv.id);

        const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(job.farmer_id) as { balance_after: number } | undefined;
        const newLedgerBal = Math.max(0, (prevLedger?.balance_after || 0) - amountDue);
        db.prepare(`
          INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
          VALUES (?, 'PAYMENT_CREDIT', 'payments', ?, ?, ?, ?)
        `).run(job.farmer_id, paymentId, amountDue, newLedgerBal, `Cash paid to Operator ${job.operator_name} (${paymentRef} / ${inv.invoice_no})`);

        if (job.farmer_user_id) {
          createNotification(
            db,
            job.farmer_user_id,
            null,
            `Cash Payment Receipt: ${inv.invoice_no} (PAID)`,
            `Operator ${job.operator_name} confirmed receiving ₹${amountDue} CASH for ${job.job_code}. Receipt: ${paymentRef}. Balance due: ₹0 (GST ₹0).`,
            `नकद भुगतान रसीद (${inv.invoice_no}): ऑपरेटर ${job.operator_name} ने ₹${amountDue} नकद प्राप्त होने की पुष्टि की। रसीद: ${paymentRef}। शेष राशि: ₹0।`,
            "PAYMENT",
            "payments",
            paymentId
          );
        }
        createNotification(
          db, null, "MANAGER",
          `Cash Collected by Operator: ${inv.invoice_no}`,
          `Operator ${job.operator_name} marked ${inv.invoice_no} (${job.farmer_name}) as PAID (₹${amountDue} Cash, ${paymentRef}).`,
          `ऑपरेटर ${job.operator_name} ने ${inv.invoice_no} (${job.farmer_name}) के लिए ₹${amountDue} नकद भुगतान दर्ज किया।`,
          "PAYMENT", "payments", paymentId
        );
        createNotification(
          db, null, "OWNER",
          `Field Cash Paid: ₹${amountDue} (${inv.invoice_no})`,
          `${job.farmer_name} paid ₹${amountDue} cash to Operator ${job.operator_name}. Receipt: ${paymentRef}.`,
          `नकद भुगतान प्राप्त: ${job.farmer_name} → ऑपरेटर ${job.operator_name} (₹${amountDue}, ${inv.invoice_no})।`,
          "PAYMENT", "payments", paymentId
        );

        logAudit(db, auth.userId, "OPERATOR_CASH_PAID", "invoices", inv.id, {
          invoice_no: inv.invoice_no, paymentRef, amountDue, operator: job.operator_name, job_code: job.job_code,
        });

        return { invoiceNo: inv.invoice_no, paymentRef, status: "PAID", amountPaid: amountDue, balance: 0 };
      }

      // status === "UNPAID"
      const cleanedNotes = String(inv.notes || "").replace(/\[CASH_STATUS:[^\]]*\]\s*/g, "").trim();
      const nextNotes = `${cleanedNotes ? cleanedNotes + " " : ""}[CASH_STATUS:UNPAID_AT_FIELD]`.trim();
      db.prepare("UPDATE invoices SET notes = ? WHERE id = ?").run(nextNotes, inv.id);

      if (job.farmer_user_id) {
        createNotification(
          db,
          job.farmer_user_id,
          null,
          `Invoice Issued (${inv.invoice_no}): UNPAID`,
          `Operator ${job.operator_name} marked ${job.job_code} as UNPAID at field. Amount due: ₹${inv.balance_amount} (GST ₹0). Pay via Razorpay, UPI, Cash, or Pay Later.`,
          `बिल जारी (${inv.invoice_no} · अदत्त): ऑपरेटर ${job.operator_name} ने ${job.job_code} को अदत्त चिह्नित किया। देय राशि: ₹${inv.balance_amount}।`,
          "PAYMENT",
          "invoices",
          inv.id
        );
      }
      createNotification(
        db, null, "MANAGER",
        `Job Marked Unpaid at Field: ${inv.invoice_no}`,
        `Operator ${job.operator_name} marked ${inv.invoice_no} (${job.farmer_name}) as UNPAID (Due: ₹${inv.balance_amount}).`,
        `ऑपरेटर ${job.operator_name} ने ${inv.invoice_no} (${job.farmer_name}) को अदत्त चिह्नित किया।`,
        "PAYMENT", "invoices", inv.id
      );

      logAudit(db, auth.userId, "OPERATOR_MARKED_UNPAID", "invoices", inv.id, {
        invoice_no: inv.invoice_no, balance: inv.balance_amount, operator: job.operator_name, job_code: job.job_code,
      });

      return { invoiceNo: inv.invoice_no, status: "UNPAID", balance: inv.balance_amount };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update cash status";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
