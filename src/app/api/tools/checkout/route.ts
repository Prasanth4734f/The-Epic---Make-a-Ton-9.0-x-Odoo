import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getOrCreateWallet, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { PRICING } from "@/lib/constants";

const checkoutSchema = z.object({
  tool_id: z.coerce.number().int().positive(),
  farmer_id: z.coerce.number().int().positive().optional(),
  checkout_date: z.string().min(8),
  expected_return_date: z.string().min(8),
  deposit_collected: z.coerce.number().min(0).default(PRICING.SMALL_TOOL_DEPOSIT),
  checkout_photo_url: z.string().optional().nullable(),
  payment_mode: z.enum(["WALLET", "CASH"]).default("WALLET"),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid tool checkout" }, { status: 400 });
    }
    const d = parsed.data;
    const targetFarmerId = auth.role === "FARMER" ? auth.farmerId : d.farmer_id;
    if (!targetFarmerId) {
      return NextResponse.json({ error: "Farmer is required" }, { status: 400 });
    }

    const result = withTransaction((db) => {
      const tool = db.prepare("SELECT * FROM tool_inventory WHERE id = ?").get(d.tool_id) as {
        id: number; tool_code: string; name: string; daily_rate: number; status: string;
      } | undefined;
      if (!tool) throw new Error("NOTFOUND:Tool not found");
      if (tool.status !== "AVAILABLE") throw new Error(`CONFLICT:${tool.tool_code} is currently ${tool.status}`);

      const farmer = db.prepare("SELECT id, user_id, name FROM farmers WHERE id = ?").get(targetFarmerId) as {
        id: number; user_id: number | null; name: string;
      } | undefined;
      if (!farmer) throw new Error("NOTFOUND:Farmer not found");

      // Strictly require minimum ₹2,000 wallet balance for any farmer tool rental
      if (auth.role === "FARMER") {
        const wallet = getOrCreateWallet(db, "FARMER", targetFarmerId);
        if (Number(wallet.balance) < 2000) {
          throw new Error(`INVALID:Minimum ₹2,000 wallet balance is required to rent any tool (current: ₹${Number(wallet.balance).toFixed(0)}). Please add funds to your wallet first.`);
        }
      }

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM tool_rentals").get() as { m: number };
      const rentalCode = `TRL-${maxRow.m + 1001}`;

      const isFarmerRequest = auth.role === "FARMER";
      const today = new Date().toISOString().slice(0, 10);
      const payTag = d.payment_mode === "CASH" ? "[PAY_MODE:CASH] " : "";
      const pendingNotes = isFarmerRequest
        ? `[PENDING_APPROVAL:${today}] ${payTag}${d.notes || ""}`.trim()
        : (payTag + (d.notes || "")).trim() || null;

      const res = db.prepare(`
        INSERT INTO tool_rentals (
          rental_code, tool_id, farmer_id, checkout_date, expected_return_date,
          daily_rate, deposit_collected, checkout_photo_url, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RENTED', ?, ?)
      `).run(
        rentalCode, d.tool_id, targetFarmerId, d.checkout_date, d.expected_return_date,
        tool.daily_rate, d.deposit_collected, d.checkout_photo_url || null,
        pendingNotes, auth.userId
      );
      const rentalId = Number(res.lastInsertRowid);

      db.prepare("UPDATE tool_inventory SET status = 'RENTED' WHERE id = ?").run(d.tool_id);
      if (!isFarmerRequest) {
        db.prepare("INSERT INTO deposits (rental_id, farmer_id, amount, status) VALUES (?, ?, ?, 'HELD')").run(rentalId, targetFarmerId, d.deposit_collected);
      }

      if (isFarmerRequest) {
        createNotification(
          db,
          null,
          "MANAGER",
          `Tool Approval Needed: ${tool.tool_code}`,
          `${farmer.name} requested to rent ${tool.name} (${rentalCode}) [${d.payment_mode === "CASH" ? "Cash Payment" : "Wallet"}]. Please upload present equipment photo and approve.`,
          `उपकरण अनुमोदन अनुरोध: ${farmer.name} ने ${tool.name} (${rentalCode}) [${d.payment_mode === "CASH" ? "नकद भुगतान" : "वॉलेट"}] मांगा है। कृपया वर्तमान फोटो अपलोड कर स्वीकृति दें।`,
          "TOOL",
          "tool_rentals",
          rentalId
        );
      } else {
        createNotification(
          db,
          farmer.user_id,
          null,
          `Tool Checked Out: ${tool.tool_code}`,
          `${tool.name} issued (${rentalCode}). Refundable deposit held: ₹${d.deposit_collected}. Return by ${d.expected_return_date}.`,
          `${tool.name} जारी (${rentalCode})। वापसी योग्य जमा: ₹${d.deposit_collected}। अंतिम वापसी तिथि: ${d.expected_return_date}।`,
          "TOOL",
          "tool_rentals",
          rentalId
        );
      }

      logAudit(db, auth.userId, isFarmerRequest ? "TOOL_RENTAL_REQUESTED" : "TOOL_CHECKOUT", "tool_rentals", rentalId, {
        rentalCode, tool_code: tool.tool_code, farmer: farmer.name, deposit_collected: d.deposit_collected,
      });

      return { rentalId, rentalCode, pendingApproval: isFarmerRequest };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Tool checkout failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
