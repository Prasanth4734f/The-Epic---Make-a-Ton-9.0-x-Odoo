import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const orderSchema = z.object({
  purpose: z.enum(["INVOICE", "WALLET_TOPUP"]),
  amount: z.coerce.number().positive(),
  invoice_id: z.coerce.number().int().positive().optional(),
  farmer_id: z.coerce.number().int().positive().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = orderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid order request" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();

    let receipt = `dharti_${Date.now()}`;
    let description = "DHARTI Payment";

    if (d.purpose === "INVOICE") {
      if (!d.invoice_id) {
        return NextResponse.json({ error: "invoice_id is required for invoice payments" }, { status: 400 });
      }
      const inv = db.prepare("SELECT id, invoice_no, farmer_id, balance_amount FROM invoices WHERE id = ?").get(d.invoice_id) as {
        id: number; invoice_no: string; farmer_id: number; balance_amount: number;
      } | undefined;
      if (!inv) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
      if (auth.role === "FARMER" && auth.farmerId && inv.farmer_id !== auth.farmerId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (inv.balance_amount <= 0) {
        return NextResponse.json({ error: "Invoice is already paid" }, { status: 409 });
      }
      if (d.amount > inv.balance_amount + 0.01) {
        return NextResponse.json({ error: `Amount exceeds balance due (₹${inv.balance_amount})` }, { status: 409 });
      }
      receipt = inv.invoice_no;
      description = `DHARTI Invoice ${inv.invoice_no} (GST ₹0 Exempt)`;
    } else {
      if (d.amount < 100 || d.amount > 50000) {
        return NextResponse.json({ error: "Wallet top-up must be between ₹100 and ₹50,000" }, { status: 400 });
      }
      const farmerId = auth.role === "FARMER" ? auth.farmerId : d.farmer_id;
      if (!farmerId) {
        return NextResponse.json({ error: "Farmer is required" }, { status: 400 });
      }
      receipt = `wallet_${farmerId}_${Date.now()}`;
      description = "DHARTI Farmer Booking Wallet Top-Up";
    }

    const amountPaise = Math.round(d.amount * 100);
    const keyId = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
    const keySecret = process.env.RAZORPAY_KEY_SECRET || "";

    if (keyId && keySecret) {
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: "INR",
          receipt,
          notes: {
            purpose: d.purpose,
            invoice_id: d.invoice_id ? String(d.invoice_id) : "",
            user_id: String(auth.userId),
          },
        }),
      });

      const rzpData = await rzpRes.json();
      if (!rzpRes.ok) {
        return NextResponse.json(
          { error: rzpData?.error?.description || "Failed to create Razorpay order" },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: "LIVE",
        keyId,
        orderId: rzpData.id,
        amount: d.amount,
        amountPaise,
        currency: "INR",
        description,
      });
    }

    // Safe sandbox fallback when live Razorpay keys are not yet set in .env.local
    const demoOrderId = `order_demo_${crypto.randomBytes(6).toString("hex")}`;
    return NextResponse.json({
      ok: true,
      mode: "DEMO",
      keyId: "rzp_test_demo",
      orderId: demoOrderId,
      amount: d.amount,
      amountPaise,
      currency: "INR",
      description,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Order creation failed" }, { status: 500 });
  }
}
