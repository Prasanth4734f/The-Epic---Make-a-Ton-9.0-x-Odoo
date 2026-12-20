import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getOrCreateWallet, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const verifySchema = z.object({
  purpose: z.enum(["INVOICE", "WALLET_TOPUP"]),
  amount: z.coerce.number().positive(),
  invoice_id: z.coerce.number().int().positive().optional(),
  farmer_id: z.coerce.number().int().positive().optional(),
  razorpay_order_id: z.string().min(4),
  razorpay_payment_id: z.string().min(4),
  razorpay_signature: z.string().optional(),
  mode: z.enum(["LIVE", "DEMO"]).default("DEMO"),
});

function verifySignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid verification payload" }, { status: 400 });
    }
    const d = parsed.data;
    const keySecret = process.env.RAZORPAY_KEY_SECRET || "";

    if (keySecret && d.mode === "LIVE") {
      if (!d.razorpay_signature || !verifySignature(d.razorpay_order_id, d.razorpay_payment_id, d.razorpay_signature, keySecret)) {
        return NextResponse.json({ error: "Invalid Razorpay payment signature" }, { status: 400 });
      }
    } else if (keySecret && !d.razorpay_order_id.startsWith("order_demo_")) {
      return NextResponse.json({ error: "Live payment verification requires LIVE mode and valid signature" }, { status: 400 });
    }

    const modeTag = "Razorpay";

    if (d.purpose === "INVOICE") {
      const invoiceId = d.invoice_id;
      if (!invoiceId) {
        return NextResponse.json({ error: "invoice_id is required" }, { status: 400 });
      }

      const result = withTransaction((db) => {
        const inv = db.prepare(`
          SELECT i.*, f.user_id as farmer_user_id, f.name as farmer_name
          FROM invoices i JOIN farmers f ON f.id = i.farmer_id
          WHERE i.id = ?
        `).get(invoiceId) as {
          id: number; invoice_no: string; farmer_id: number; farmer_user_id: number | null;
          farmer_name: string; total_amount: number; paid_amount: number; balance_amount: number;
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

        const pRes = db.prepare(`
          INSERT INTO payments (payment_ref, invoice_id, farmer_id, amount, method, upi_ref, received_by, notes)
          VALUES (?, ?, ?, ?, 'UPI', ?, ?, ?)
        `).run(
          paymentRef,
          invoiceId,
          inv.farmer_id,
          d.amount,
          d.razorpay_payment_id,
          auth.userId,
          `${modeTag} | Order: ${d.razorpay_order_id}`
        );
        const paymentId = Number(pRes.lastInsertRowid);

        const newPaid = Number((inv.paid_amount + d.amount).toFixed(2));
        const newBalance = Math.max(0, Number((inv.total_amount - newPaid).toFixed(2)));
        const newStatus = newBalance <= 0.01 ? "PAID" : "PARTIAL";

        db.prepare(`
          UPDATE invoices SET paid_amount = ?, balance_amount = ?, status = ? WHERE id = ?
        `).run(newPaid, newBalance, newStatus, invoiceId);

        const prevLedger = db.prepare("SELECT balance_after FROM farmer_ledgers WHERE farmer_id = ? ORDER BY id DESC LIMIT 1").get(inv.farmer_id) as { balance_after: number } | undefined;
        const newLedgerBal = Math.max(0, (prevLedger?.balance_after || 0) - d.amount);
        db.prepare(`
          INSERT INTO farmer_ledgers (farmer_id, entry_type, reference_type, reference_id, amount, balance_after, description)
          VALUES (?, 'PAYMENT_CREDIT', 'payments', ?, ?, ?, ?)
        `).run(inv.farmer_id, paymentId, d.amount, newLedgerBal, `${modeTag} ${paymentRef} (${d.razorpay_payment_id}) for ${inv.invoice_no}`);

        createNotification(
          db, inv.farmer_user_id, null,
          `Payment Received (${modeTag}): ${paymentRef}`,
          `₹${d.amount} paid via ${modeTag} (${d.razorpay_payment_id}) for ${inv.invoice_no}. Balance: ₹${newBalance}.`,
          `भुगतान प्राप्त (${modeTag} · ${paymentRef}): ₹${d.amount} (${d.razorpay_payment_id})। शेष राशि: ₹${newBalance}।`,
          "PAYMENT", "payments", paymentId
        );
        createNotification(
          db, null, "OWNER",
          `${modeTag} Payment: ₹${d.amount}`,
          `${inv.farmer_name} paid ₹${d.amount} via ${modeTag} for ${inv.invoice_no}. Balance: ₹${newBalance}.`,
          `भुगतान: ${inv.farmer_name} ने ${modeTag} से ₹${d.amount} जमा किए।`,
          "PAYMENT", "payments", paymentId
        );

        logAudit(db, auth.userId, "RAZORPAY_INVOICE_PAYMENT", "payments", paymentId, {
          paymentRef, invoice_no: inv.invoice_no, amount: d.amount, orderId: d.razorpay_order_id, razorpayPaymentId: d.razorpay_payment_id, mode: d.mode, newBalance,
        });

        return { paymentId, paymentRef, newPaid, newBalance, newStatus };
      });

      return NextResponse.json({ ok: true, result }, { status: 201 });
    }

    // WALLET_TOPUP
    const targetFarmerId = auth.role === "FARMER" ? auth.farmerId : d.farmer_id;
    if (!targetFarmerId) {
      return NextResponse.json({ error: "Farmer is required" }, { status: 400 });
    }

    const result = withTransaction((db) => {
      const farmer = db.prepare("SELECT id, user_id, name, farmer_code FROM farmers WHERE id = ?").get(targetFarmerId) as {
        id: number; user_id: number | null; name: string; farmer_code: string;
      } | undefined;
      if (!farmer) throw new Error("NOTFOUND:Farmer not found");

      const wallet = getOrCreateWallet(db, "FARMER", targetFarmerId);
      const newBalance = Number((Number(wallet.balance) + d.amount).toFixed(2));

      db.prepare("UPDATE wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?").run(newBalance, wallet.id);

      db.prepare(`
        INSERT INTO wallet_transactions (wallet_id, txn_type, amount, balance_after, description, created_by)
        VALUES (?, 'CREDIT', ?, ?, ?, ?)
      `).run(
        wallet.id,
        d.amount,
        newBalance,
        `Razorpay Wallet Top-Up (${d.razorpay_payment_id} · Order: ${d.razorpay_order_id})`,
        auth.userId
      );

      createNotification(
        db, farmer.user_id, null,
        `Wallet Top-Up Successful: ₹${d.amount}`,
        `₹${d.amount} added via Razorpay (${d.razorpay_payment_id}). New balance: ₹${newBalance}.`,
        `वॉलेट रिचार्ज सफल: ₹${d.amount} (${d.razorpay_payment_id})। नया बैलेंस: ₹${newBalance}।`,
        "WALLET", "wallets", wallet.id
      );

      logAudit(db, auth.userId, "RAZORPAY_WALLET_TOPUP", "wallets", wallet.id, {
        farmer_code: farmer.farmer_code, amount: d.amount, orderId: d.razorpay_order_id, razorpayPaymentId: d.razorpay_payment_id, walletBalance: newBalance,
      });

      return { walletBalance: newBalance, paymentId: d.razorpay_payment_id };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Verification failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.slice(9) }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.slice(10) }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.slice(9) }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
