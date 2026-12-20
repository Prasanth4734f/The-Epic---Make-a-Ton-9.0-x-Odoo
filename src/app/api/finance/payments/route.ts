import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustWallet, createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const paymentSchema = z.object({
  invoice_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().positive(),
  method: z.enum(["WALLET", "CASH", "UPI", "BANK_TRANSFER"]),
  upi_ref: z.string().optional(),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = paymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid payment details" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const inv = db.prepare(`
        SELECT i.*, f.user_id as farmer_user_id, f.name as farmer_name
        FROM invoices i JOIN farmers f ON f.id = i.farmer_id
        WHERE i.id = ?
      `).get(d.invoice_id) as {
        id: number; invoice_no: string; farmer_id: number; farmer_user_id: number | null;
        farmer_name: string; total_amount: number; paid_amount: number; balance_amount: number; status: string;
      } | undefined;

      if (!inv) throw new Error("NOTFOUND:Invoice not found");
      if (auth.role === "FARMER" && auth.farmerId && inv.farmer_id !== auth.farmerId) {
        throw new Error("FORBIDDEN:Cannot pay another farmer's invoice");
      }
      if (inv.balance_amount <= 0) throw new Error("CONFLICT:Invoice is already fully paid");
      if (d.amount > inv.balance_amount + 0.01) {
        throw new Error(`CONFLICT:Payment exceeds balance due (₹${inv.balance_amount})`);
      }

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM payments").get() as { m: number };
      const paymentRef = `PAY-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;

      let walletBalanceAfter: number | null = null;
      if (d.method === "WALLET") {
        const wRes = adjustWallet(db, {
          ownerType: "FARMER",
          ownerId: inv.farmer_id,
          txnType: "DEBIT",
          amount: d.amount,
          description: `Bill payment ${paymentRef} for ${inv.invoice_no}`,
          referenceType: "invoices",
          referenceId: inv.id,
          createdBy: auth.userId,
        });
        walletBalanceAfter = wRes.balanceAfter;
      }

      const dbMethod = d.method === "WALLET" ? "BANK_TRANSFER" : d.method;
      const dbRef = d.method === "WALLET" ? "WALLET" : (d.upi_ref || null);
      const dbNotes = d.method === "WALLET" ? (d.notes || "Paid from Farmer Wallet") : (d.notes || null);

      const pRes = db.prepare(`
        INSERT INTO payments (payment_ref, invoice_id, farmer_id, amount, method, upi_ref, received_by, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(paymentRef, d.invoice_id, inv.farmer_id, d.amount, dbMethod, dbRef, auth.userId, dbNotes);
      const paymentId = Number(pRes.lastInsertRowid);

      const newPaid = Number((inv.paid_amount + d.amount).toFixed(2));
      const newBalance = Math.max(0, Number((inv.total_amount - newPaid).toFixed(2)));
      const newStatus = newBalance <= 0.01 ? "PAID" : "PARTIAL";

      db.prepare(`
        UPDATE invoices
        SET paid_amount = ?, balance_amount = ?, status = ?
        WHERE id = ?
      `).run(newPaid, newBalance, newStatus, d.invoice_id);

      const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(inv.farmer_id) as { balance_after: number } | undefined;
      const newLedgerBal = Math.max(0, (prevLedger?.balance_after || 0) - d.amount);
      db.prepare(`
        INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
        VALUES (?, 'PAYMENT_CREDIT', 'payments', ?, ?, ?, ?)
      `).run(inv.farmer_id, paymentId, d.amount, newLedgerBal, `Payment ${paymentRef} (${d.method}) for ${inv.invoice_no}`);

      createNotification(
        db, inv.farmer_user_id, null,
        `Payment Received: ${paymentRef}`,
        `₹${d.amount} received via ${d.method} for ${inv.invoice_no}. Remaining balance: ₹${newBalance}.`,
        `भुगतान प्राप्त (${paymentRef}): ₹${d.amount} (${d.method})। शेष राशि: ₹${newBalance}।`,
        "PAYMENT", "payments", paymentId
      );
      createNotification(
        db, null, "OWNER",
        `Payment Recorded: ₹${d.amount}`,
        `${inv.farmer_name} paid ₹${d.amount} (${d.method}) for ${inv.invoice_no}. Balance: ₹${newBalance}.`,
        `भुगतान: ${inv.farmer_name} ने ₹${d.amount} (${d.method}) जमा किए।`,
        "PAYMENT", "payments", paymentId
      );

      logAudit(db, auth.userId, "RECORD_PAYMENT", "payments", paymentId, {
        paymentRef, invoice_no: inv.invoice_no, amount: d.amount, method: d.method, newBalance, newStatus,
      });

      return { paymentId, paymentRef, newPaid, newBalance, newStatus, walletBalanceAfter };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Payment failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
