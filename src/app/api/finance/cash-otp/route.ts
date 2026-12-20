import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT c.*, i.invoice_no, i.balance_amount, f.name as farmer_name, f.phone as farmer_phone,
           op.name as operator_name
    FROM cash_payment_otps c
    JOIN invoices i ON i.id = c.invoice_id
    JOIN farmers f ON f.id = c.farmer_id
    LEFT JOIN operators op ON op.id = c.operator_id
    WHERE c.status = 'PENDING'
  `;
  const params: (string | number)[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " AND c.farmer_id = ?";
    params.push(auth.farmerId);
  } else if (auth.role === "OPERATOR" && auth.operatorId) {
    sql += " AND c.recipient_role = 'OPERATOR' AND (c.operator_id = ? OR c.operator_id IS NULL)";
    params.push(auth.operatorId);
  } else if (auth.role === "MANAGER") {
    sql += " AND c.recipient_role = 'MANAGER'";
  }
  sql += " ORDER BY c.id DESC LIMIT 30";

  const pendingCashOtps = db.prepare(sql).all(...params);
  return NextResponse.json({ pendingCashOtps });
}

const schema = z.object({
  action: z.enum(["REQUEST", "VERIFY"]),
  invoice_id: z.coerce.number().int().positive().optional(),
  amount: z.coerce.number().positive().optional(),
  recipient_role: z.enum(["OPERATOR", "MANAGER"]).optional(),
  otp_id: z.coerce.number().int().positive().optional(),
  otp_code: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid cash OTP request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      if (d.action === "REQUEST") {
        if (!d.invoice_id || !d.amount || !d.recipient_role) {
          throw new Error("INVALID:invoice_id, amount, and recipient_role are required");
        }
        const inv = db.prepare(`
          SELECT i.*, f.name as farmer_name, f.user_id as farmer_user_id, j.operator_id
          FROM invoices i
          JOIN farmers f ON f.id = i.farmer_id
          LEFT JOIN job_executions j ON j.id = i.job_id
          WHERE i.id = ?
        `).get(d.invoice_id) as {
          id: number; invoice_no: string; farmer_id: number; farmer_name: string;
          farmer_user_id: number | null; balance_amount: number; operator_id: number | null;
        } | undefined;
        if (!inv) throw new Error("NOTFOUND:Invoice not found");
        if (auth.role === "FARMER" && auth.farmerId && inv.farmer_id !== auth.farmerId) {
          throw new Error("FORBIDDEN:Cannot pay another farmer's invoice");
        }
        if (inv.balance_amount <= 0) throw new Error("CONFLICT:Invoice is already paid");
        if (d.amount > inv.balance_amount + 0.01) throw new Error("INVALID:Amount exceeds balance due");

        // Cancel any older pending OTP for same invoice
        db.prepare("UPDATE cash_payment_otps SET status = 'CANCELLED' WHERE invoice_id = ? AND status = 'PENDING'").run(d.invoice_id);

        const otpCode = String(crypto.randomInt(100000, 999999));
        const res = db.prepare(`
          INSERT INTO cash_payment_otps (invoice_id, farmer_id, amount, recipient_role, operator_id, otp_code, status)
          VALUES (?, ?, ?, ?, ?, ?, 'PENDING')
        `).run(d.invoice_id, inv.farmer_id, d.amount, d.recipient_role, d.recipient_role === "OPERATOR" ? inv.operator_id : null, otpCode);
        const otpId = Number(res.lastInsertRowid);

        if (d.recipient_role === "OPERATOR") {
          const opUser = inv.operator_id
            ? (db.prepare("SELECT user_id, name FROM operators WHERE id = ?").get(inv.operator_id) as { user_id: number | null; name: string } | undefined)
            : undefined;
          createNotification(
            db,
            opUser?.user_id ?? null,
            opUser?.user_id ? null : "OPERATOR",
            `Cash Payment Pending (OTP): ₹${d.amount}`,
            `${inv.farmer_name} wants to pay ₹${d.amount} cash for ${inv.invoice_no}. Collect cash and enter OTP from farmer to confirm.`,
            `नकद भुगतान (OTP): ${inv.farmer_name} से ₹${d.amount} (${inv.invoice_no}) लेकर किसान से OTP दर्ज करें।`,
            "PAYMENT", "cash_payment_otps", otpId
          );
        } else {
          createNotification(
            db,
            null,
            "MANAGER",
            `Cash Payment Pending (OTP): ₹${d.amount}`,
            `${inv.farmer_name} wants to pay ₹${d.amount} cash to Manager for ${inv.invoice_no}. Enter OTP from farmer to confirm.`,
            `नकद भुगतान (OTP): ${inv.farmer_name} से ₹${d.amount} (${inv.invoice_no}) लेकर किसान से OTP दर्ज करें।`,
            "PAYMENT", "cash_payment_otps", otpId
          );
        }

        return { otpId, otpCode, invoiceNo: inv.invoice_no, recipientRole: d.recipient_role };
      }

      // VERIFY OTP
      if (!d.otp_id || !d.otp_code) {
        throw new Error("INVALID:otp_id and otp_code are required");
      }
      const row = db.prepare(`
        SELECT c.*, i.invoice_no, i.total_amount, i.paid_amount, i.balance_amount,
               f.name as farmer_name, f.user_id as farmer_user_id
        FROM cash_payment_otps c
        JOIN invoices i ON i.id = c.invoice_id
        JOIN farmers f ON f.id = c.farmer_id
        WHERE c.id = ?
      `).get(d.otp_id) as {
        id: number; invoice_id: number; farmer_id: number; amount: number;
        recipient_role: string; otp_code: string; status: string;
        invoice_no: string; total_amount: number; paid_amount: number; balance_amount: number;
        farmer_name: string; farmer_user_id: number | null;
      } | undefined;

      if (!row) throw new Error("NOTFOUND:Cash OTP request not found");
      if (row.status !== "PENDING") throw new Error("CONFLICT:This OTP request is already closed");
      if (row.otp_code !== d.otp_code.trim()) {
        throw new Error("INVALID:Incorrect OTP! Please check the 6-digit OTP with the farmer.");
      }

      db.prepare("UPDATE cash_payment_otps SET status = 'VERIFIED', verified_by = ?, verified_at = datetime('now') WHERE id = ?")
        .run(auth.userId, d.otp_id);

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM payments").get() as { m: number };
      const paymentRef = `PAY-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;
      const pRes = db.prepare(`
        INSERT INTO payments (payment_ref, invoice_id, farmer_id, amount, method, upi_ref, received_by, notes)
        VALUES (?, ?, ?, ?, 'CASH', ?, ?, ?)
      `).run(
        paymentRef, row.invoice_id, row.farmer_id, row.amount,
        `OTP-${row.otp_code}`, auth.userId,
        `Cash paid to ${row.recipient_role} (${auth.name}) — OTP Verified`
      );
      const paymentId = Number(pRes.lastInsertRowid);

      const newPaid = Number((row.paid_amount + row.amount).toFixed(2));
      const newBalance = Math.max(0, Number((row.total_amount - newPaid).toFixed(2)));
      const newStatus = newBalance <= 0.01 ? "PAID" : "PARTIAL";

      db.prepare("UPDATE invoices SET paid_amount = ?, balance_amount = ?, status = ? WHERE id = ?")
        .run(newPaid, newBalance, newStatus, row.invoice_id);

      const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(row.farmer_id) as { balance_after: number } | undefined;
      const newLedgerBal = Math.max(0, (prevLedger?.balance_after || 0) - row.amount);
      db.prepare(`
        INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
        VALUES (?, 'PAYMENT_CREDIT', 'payments', ?, ?, ?, ?)
      `).run(row.farmer_id, paymentId, row.amount, newLedgerBal, `Cash ${paymentRef} (${row.recipient_role}, OTP verified) for ${row.invoice_no}`);

      createNotification(
        db, row.farmer_user_id, null,
        `Cash Payment Confirmed: ${paymentRef}`,
        `₹${row.amount} cash paid to ${row.recipient_role} (${auth.name}) for ${row.invoice_no} is OTP-verified. Balance: ₹${newBalance}.`,
        `नकद भुगतान सफल (${paymentRef}): ₹${row.amount} (${row.recipient_role}) OTP द्वारा सत्यापित।`,
        "PAYMENT", "payments", paymentId
      );
      createNotification(
        db, null, "OWNER",
        `Cash Payment Verified: ₹${row.amount}`,
        `${row.farmer_name} paid ₹${row.amount} cash to ${row.recipient_role} (${auth.name}) for ${row.invoice_no}.`,
        `नकद भुगतान: ${row.farmer_name} — ₹${row.amount} (${row.recipient_role})।`,
        "PAYMENT", "payments", paymentId
      );

      logAudit(db, auth.userId, "CASH_OTP_VERIFIED", "payments", paymentId, {
        paymentRef, invoice_no: row.invoice_no, amount: row.amount, recipient_role: row.recipient_role,
      });

      return { paymentRef, newBalance, newStatus };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Cash OTP failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
