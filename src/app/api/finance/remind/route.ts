import { NextResponse } from "next/server";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json().catch(() => ({}));
    const invoiceId = body?.invoice_id ? Number(body.invoice_id) : null;

    const result = withTransaction((db) => {
      const sql = invoiceId
        ? `SELECT i.*, f.user_id as farmer_user_id, f.name as farmer_name
           FROM invoices i JOIN farmers f ON f.id = i.farmer_id
           WHERE i.id = ? AND i.status IN ('UNPAID', 'PARTIAL') AND i.balance_amount > 0`
        : `SELECT i.*, f.user_id as farmer_user_id, f.name as farmer_name
           FROM invoices i JOIN farmers f ON f.id = i.farmer_id
           WHERE i.status IN ('UNPAID', 'PARTIAL') AND i.balance_amount > 0`;

      const rows = (invoiceId ? db.prepare(sql).all(invoiceId) : db.prepare(sql).all()) as Array<{
        id: number; invoice_no: string; balance_amount: number; farmer_user_id: number | null; farmer_name: string;
      }>;

      let sent = 0;
      for (const inv of rows) {
        if (inv.farmer_user_id) {
          createNotification(
            db,
            inv.farmer_user_id,
            null,
            `Payment Reminder: ${inv.invoice_no}`,
            `Reminder: Balance of ₹${Number(inv.balance_amount).toFixed(0)} is pending for invoice ${inv.invoice_no}. Please pay via Wallet, UPI, or Cash OTP.`,
            `भुगतान अनुस्मारक: आपका बिल ${inv.invoice_no} (₹${Number(inv.balance_amount).toFixed(0)} बकाया) लंबित है। कृपया वॉलेट, UPI या नकद OTP से भुगतान करें।`,
            "FINANCE",
            "invoices",
            inv.id
          );
          sent += 1;
        }
      }

      logAudit(db, auth.userId, "PAYMENT_REMINDER_SENT", "invoices", invoiceId || 0, {
        reminders_sent: sent,
        invoices_matched: rows.length,
      });

      return { sent, totalUnpaid: rows.length };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error("Payment reminder error:", err);
    return NextResponse.json({ error: "Failed to send payment reminders" }, { status: 500 });
  }
}
