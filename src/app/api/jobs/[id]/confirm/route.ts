import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const confirmSchema = z.object({
  status: z.enum(["CONFIRMED", "DISPUTED"]),
  comments: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["FARMER", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const jobId = Number(id);

  try {
    const body = await req.json();
    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid confirmation" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const job = db.prepare(`
        SELECT j.*, b.rate_per_unit, b.estimated_units, b.group_id, b.booking_code,
               ec.billing_unit, ec.name as category_name, ec.name_hi as category_name_hi,
               fl.area_acres, f.name as farmer_name, f.user_id as farmer_user_id,
               bg.discount_pct as group_discount_pct
        FROM job_executions j
        JOIN bookings b ON b.id = j.booking_id
        JOIN equipment_categories ec ON ec.id = b.category_id
        JOIN fields fl ON fl.id = j.field_id
        JOIN farmers f ON f.id = j.farmer_id
        LEFT JOIN booking_groups bg ON bg.id = b.group_id
        WHERE j.id = ?
      `).get(jobId) as {
        id: number; job_code: string; booking_id: number; booking_code: string;
        farmer_id: number; farmer_user_id: number | null; farmer_name: string;
        equipment_id: number; operator_id: number;
        actual_hours: number; stuck_hours: number; area_covered_acres: number;
        area_acres: number; rate_per_unit: number; estimated_units: number;
        billing_unit: string; category_name: string; category_name_hi: string;
        group_discount_pct: number | null; bill_stuck_time: number;
      } | undefined;

      if (!job) throw new Error("NOTFOUND:Job not found");
      if (auth.role === "FARMER" && auth.farmerId && job.farmer_id !== auth.farmerId) {
        throw new Error("FORBIDDEN:You can only confirm your own jobs");
      }

      db.prepare(`
        INSERT INTO farmer_confirmations (job_id, farmer_id, status, comments, rating)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(job_id) DO UPDATE SET
          status = excluded.status, comments = excluded.comments, rating = excluded.rating, confirmed_at = datetime('now')
      `).run(jobId, job.farmer_id, d.status, d.comments || null, d.rating ?? null);

      const newJobStatus = d.status === "CONFIRMED" ? "VERIFIED" : "DISPUTED";
      db.prepare("UPDATE job_executions SET status = ?, updated_at = datetime('now') WHERE id = ?").run(newJobStatus, jobId);

      // Only release equipment/operator & close booking when CONFIRMED;
      // if DISPUTED (farmer commented for rework), keep assigned so operator can redo & re-upload photo!
      if (d.status === "CONFIRMED") {
        db.prepare("UPDATE machine_allocations SET status = 'COMPLETED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
        db.prepare("UPDATE operator_allocations SET status = 'COMPLETED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
        db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ? AND status = 'RENTED'").run(job.equipment_id);
        db.prepare("UPDATE operators SET status = 'AVAILABLE' WHERE id = ?").run(job.operator_id);
        db.prepare("UPDATE bookings SET status = 'COMPLETED' WHERE id = ?").run(job.booking_id);
        db.prepare("UPDATE booking_queue SET status = 'COMPLETED' WHERE booking_id = ?").run(job.booking_id);
      }

      let invoice: { id: number; invoice_no: string; total_amount: number } | null = null;

      if (d.status === "CONFIRMED") {
        const quantity = job.billing_unit === "HOUR"
          ? Math.max(0.5, job.actual_hours || job.estimated_units)
          : Math.max(0.1, job.area_covered_acres || job.area_acres);

        const subtotal = Math.round(quantity * job.rate_per_unit);
        const discountPct = job.group_discount_pct || 0;
        const discountAmount = Math.round((subtotal * discountPct) / 100);
        const totalAmount = Math.max(0, subtotal - discountAmount);

        const existingInv = db.prepare("SELECT id, invoice_no, total_amount, paid_amount FROM invoices WHERE job_id = ?").get(jobId) as {
          id: number; invoice_no: string; total_amount: number; paid_amount: number;
        } | undefined;

        if (existingInv) {
          const newBalance = Math.max(0, Number((totalAmount - (existingInv.paid_amount || 0)).toFixed(2)));
          const newStatus = newBalance <= 0.01 ? "PAID" : (existingInv.paid_amount || 0) > 0 ? "PARTIAL" : "UNPAID";
          db.prepare(`
            UPDATE invoices
            SET quantity = ?, subtotal = ?, discount_amount = ?, total_amount = ?, balance_amount = ?, status = ?,
                notes = ?
            WHERE id = ?
          `).run(
            quantity, subtotal, discountAmount, totalAmount, newBalance, newStatus,
            `Verified work (${job.job_code}). GST Exempt (Agri Machinery Hire). Stuck time excluded: ${job.stuck_hours || 0} hrs.`,
            existingInv.id
          );
          invoice = { id: existingInv.id, invoice_no: existingInv.invoice_no, total_amount: totalAmount };
        } else {
          const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM invoices").get() as { m: number };
          const invoiceNo = `INV-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;

          const iRes = db.prepare(`
            INSERT INTO invoices (
              invoice_no, farmer_id, job_id, billing_basis, quantity, unit_rate,
              subtotal, discount_amount, gst_amount, total_amount, paid_amount, balance_amount,
              status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'UNPAID', ?)
          `).run(
            invoiceNo,
            job.farmer_id,
            jobId,
            job.billing_unit,
            quantity,
            job.rate_per_unit,
            subtotal,
            discountAmount,
            totalAmount,
            totalAmount,
            `GST Exempt (Agri Machinery Hire). Stuck time excluded: ${job.stuck_hours || 0} hrs.`
          );
          const invId = Number(iRes.lastInsertRowid);

          const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(job.farmer_id) as { balance_after: number } | undefined;
          const newBal = (prevLedger?.balance_after || 0) + totalAmount;
          db.prepare(`
            INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
            VALUES (?, 'INVOICE_DEBIT', 'invoices', ?, ?, ?, ?)
          `).run(job.farmer_id, invId, totalAmount, newBal, `Invoice ${invoiceNo} (${job.job_code})`);

          invoice = { id: invId, invoice_no: invoiceNo, total_amount: totalAmount };
        }

        createNotification(
          db,
          job.farmer_user_id,
          null,
          `Invoice Finalized: ${invoice.invoice_no}`,
          `Your GST-exempt invoice for ${job.category_name} is ₹${totalAmount} (${quantity} ${job.billing_unit}).`,
          `आपका बिल ${invoice.invoice_no} अंतिम रूप से तैयार है। कुल राशि: ₹${totalAmount} (GST ₹0 कर-मुक्त)।`,
          "INVOICE",
          "invoices",
          invoice.id
        );
        createNotification(
          db,
          null,
          "OWNER",
          `Job Verified & Billed: ${invoice.invoice_no}`,
          `${job.farmer_name} confirmed ${job.job_code}. Invoice ₹${totalAmount} finalized.`,
          `किसान ${job.farmer_name} ने ${job.job_code} की पुष्टि की। बिल ${invoice.invoice_no} (₹${totalAmount}) अंतिम।`,
          "INVOICE",
          "invoices",
          invoice.id
        );
      } else {
        const opRow = db.prepare("SELECT user_id FROM operators WHERE id = ?").get(job.operator_id) as { user_id: number | null } | undefined;
        createNotification(
          db,
          opRow?.user_id ?? null,
          null,
          `Rework Requested: ${job.job_code}`,
          `Farmer ${job.farmer_name} commented on your field photo: "${d.comments || "Please redo work"}". Please complete again and upload a new photo.`,
          `किसान ${job.farmer_name} ने फोटो पर टिप्पणी की है: "${d.comments || "कृपया दोबारा कार्य करें"}"। कृपया फिर से कार्य पूरा कर नई फोटो अपलोड करें।`,
          "ALERT",
          "job_executions",
          jobId
        );
        createNotification(
          db,
          null,
          "MANAGER",
          `Farmer Comment / Rework: ${job.job_code}`,
          `${job.farmer_name} commented instead of accepting photo on ${job.job_code}: "${d.comments || "Needs review"}"`,
          `किसान ${job.farmer_name} ने कार्य ${job.job_code} की फोटो पर टिप्पणी की: "${d.comments || ""}"`,
          "ALERT",
          "job_executions",
          jobId
        );
      }

      logAudit(db, auth.userId, d.status === "CONFIRMED" ? "CONFIRM_JOB" : "DISPUTE_JOB", "job_executions", jobId, {
        job_code: job.job_code, comments: d.comments, invoice_no: invoice?.invoice_no,
      });

      return { status: newJobStatus, invoice };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Confirmation failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
