import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustWallet, createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { PRICING } from "@/lib/constants";

const returnSchema = z.object({
  rental_id: z.coerce.number().int().positive(),
  actual_return_date: z.string().min(8),
  condition_status: z.enum(["GOOD", "BAD"]).default("GOOD"),
  damage_deduction: z.coerce.number().min(0).default(0),
  damage_description: z.string().optional(),
  late_fee_override: z.coerce.number().min(0).optional(),
  return_photo_url: z.string().optional().nullable(),
  condition_notes: z.string().optional(),
  debit_from_wallet: z.boolean().optional(),
  mark_missing: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = returnSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid tool return" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const rental = db.prepare(`
        SELECT tr.*, ti.tool_code, ti.name as tool_name, f.user_id as farmer_user_id, f.name as farmer_name
        FROM tool_rentals tr
        JOIN tool_inventory ti ON ti.id = tr.tool_id
        JOIN farmers f ON f.id = tr.farmer_id
        WHERE tr.id = ?
      `).get(d.rental_id) as {
        id: number; rental_code: string; tool_id: number; tool_code: string; tool_name: string;
        farmer_id: number; farmer_user_id: number | null; farmer_name: string;
        checkout_date: string; expected_return_date: string; daily_rate: number; deposit_collected: number; status: string; notes: string | null;
      } | undefined;
      if (!rental) throw new Error("NOTFOUND:Rental not found");
      if (rental.status !== "RENTED") throw new Error("CONFLICT:This rental is already closed");

      const photoMatch = String(rental.notes || "").match(/\[RETURN_PHOTO:([^\]]+)\]/);
      const effectiveReturnPhoto = d.return_photo_url || (photoMatch ? photoMatch[1] : null);

      if (d.condition_status === "BAD" && (!d.damage_description || d.damage_description.trim().length < 2)) {
        throw new Error("INVALID:Please enter a description of the damage for BAD condition.");
      }

      const start = new Date(rental.checkout_date);
      const exp = new Date(rental.expected_return_date);
      const actual = new Date(d.actual_return_date);
      const msDay = 1000 * 60 * 60 * 24;
      const daysRented = Math.max(1, Math.ceil((actual.getTime() - start.getTime()) / msDay));
      const lateDays = Math.max(0, Math.ceil((actual.getTime() - exp.getTime()) / msDay));
      const lateFee = d.late_fee_override != null ? d.late_fee_override : lateDays * PRICING.LATE_FEE_DAILY;
      const rentalCharge = daysRented * rental.daily_rate;

      if (d.mark_missing) {
        db.prepare("UPDATE tool_rentals SET status = 'MISSING', actual_return_date = ?, notes = ? WHERE id = ?").run(d.actual_return_date, d.condition_notes || "Reported missing", d.rental_id);
        db.prepare("UPDATE tool_inventory SET status = 'MISSING' WHERE id = ?").run(rental.tool_id);
        db.prepare("UPDATE deposits SET status = 'FORFEITED', deducted_amount = amount, refunded_amount = 0, updated_at = datetime('now') WHERE rental_id = ?").run(d.rental_id);
        logAudit(db, auth.userId, "TOOL_MISSING", "tool_rentals", d.rental_id, { tool_code: rental.tool_code, forfeited: rental.deposit_collected });
        return { status: "MISSING", refundIssued: 0, forfeited: rental.deposit_collected };
      }

      const extraBill = d.condition_status === "BAD" ? d.damage_deduction : 0;
      const totalDeductions = extraBill + lateFee;
      const refundIssued = Math.max(0, rental.deposit_collected - totalDeductions);
      const depositStatus = refundIssued === 0 ? "FORFEITED" : totalDeductions > 0 ? "PARTIAL_REFUND" : "REFUNDED";
      const finalBillAmount = rentalCharge + extraBill + lateFee;

      db.prepare(`
        INSERT INTO tool_returns (
          rental_id, return_date, days_rented, late_days, late_fee, damage_deduction,
          rental_charge, refund_issued, return_photo_url, condition_notes, processed_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        d.rental_id, d.actual_return_date, daysRented, lateDays, lateFee, extraBill,
        rentalCharge, refundIssued, effectiveReturnPhoto,
        `Condition: ${d.condition_status}${d.damage_description ? ` | Damage: ${d.damage_description}` : ""}${d.condition_notes ? ` | ${d.condition_notes}` : ""}`,
        auth.userId
      );

      if (extraBill > 0) {
        db.prepare(`
          INSERT INTO damage_assessments (rental_id, description, estimated_cost, photo_url, assessed_by)
          VALUES (?, ?, ?, ?, ?)
        `).run(d.rental_id, d.damage_description || "Tool returned in BAD condition", extraBill, effectiveReturnPhoto, auth.userId);
      }

      db.prepare(`
        UPDATE tool_rentals
        SET status = 'RETURNED', actual_return_date = ?, late_fee = ?, damage_deduction = ?, refund_amount = ?
        WHERE id = ?
      `).run(d.actual_return_date, lateFee, extraBill, refundIssued, d.rental_id);

      const nextToolStatus = d.condition_status === "BAD" ? "DAMAGED" : "AVAILABLE";
      const nextNotes = d.condition_status === "BAD"
        ? `DAMAGED: ${d.damage_description || "Returned in BAD condition"}`
        : "Good working condition";
      db.prepare("UPDATE tool_inventory SET status = ?, condition_notes = ? WHERE id = ?").run(nextToolStatus, nextNotes, rental.tool_id);
      db.prepare(`
        UPDATE deposits
        SET deducted_amount = ?, refunded_amount = ?, status = ?, updated_at = datetime('now')
        WHERE rental_id = ?
      `).run(Math.min(rental.deposit_collected, totalDeductions), refundIssued, depositStatus, d.rental_id);

      // Generate tool rental invoice (GST 0%) including any BAD-condition fine
      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM invoices").get() as { m: number };
      const invoiceNo = `INV-${new Date().getFullYear()}-${String(maxRow.m + 1001)}`;
      let paidAmount = 0;
      let balanceAmount = finalBillAmount;
      let invStatus = "UNPAID";
      let walletDebited = false;

      if (d.debit_from_wallet && finalBillAmount > 0) {
        adjustWallet(db, {
          ownerType: "FARMER",
          ownerId: rental.farmer_id,
          txnType: "DEBIT",
          amount: finalBillAmount,
          description: `Tool rental bill ${invoiceNo} (${rental.tool_code}, ${d.condition_status}${extraBill > 0 ? ` + ₹${extraBill} fine` : ""})`,
          referenceType: "invoices",
          referenceId: invoiceNo,
          createdBy: auth.userId,
        });
        paidAmount = finalBillAmount;
        balanceAmount = 0;
        invStatus = "PAID";
        walletDebited = true;
      }

      db.prepare(`
        INSERT INTO invoices (
          invoice_no, farmer_id, tool_rental_id, billing_basis, quantity, unit_rate,
          subtotal, discount_amount, gst_amount, total_amount, paid_amount, balance_amount,
          status, notes
        ) VALUES (?, ?, ?, 'DAY', ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)
      `).run(
        invoiceNo, rental.farmer_id, d.rental_id, daysRented, rental.daily_rate,
        rentalCharge, finalBillAmount, paidAmount, balanceAmount, invStatus,
        `Tool: ${rental.tool_name} (${daysRented} days × ₹${rental.daily_rate}). Condition: ${d.condition_status}.${extraBill > 0 ? ` Fine: ₹${extraBill} (${d.damage_description || "Damage"}).` : " Approved with no extra charge."}${lateFee > 0 ? ` Late fee: ₹${lateFee}.` : ""}${walletDebited ? " Paid from Farmer Wallet." : ""}`
      );

      createNotification(
        db,
        rental.farmer_user_id,
        null,
        `Tool Return ${d.condition_status === "GOOD" ? "Approved" : "Billed"}: ${rental.tool_code}`,
        `${rental.tool_name} used for ${daysRented} day(s). Condition: ${d.condition_status}. Total bill: ₹${finalBillAmount}${extraBill > 0 ? ` (includes ₹${extraBill} damage charge)` : ""}. Please pay ${invoiceNo}.`,
        `${rental.tool_name} (${daysRented} दिन)। स्थिति: ${d.condition_status === "GOOD" ? "अच्छी (स्वीकृत)" : "खराब (अतिरिक्त शुल्क)"}। कुल बिल ${invoiceNo}: ₹${finalBillAmount}। कृपया भुगतान करें।`,
        "TOOL",
        "tool_rentals",
        d.rental_id
      );
      createNotification(
        db,
        null,
        "OWNER",
        `Tool Return (${d.condition_status}): ${rental.tool_code}`,
        `${rental.farmer_name} returned ${rental.tool_name} (${daysRented}d). Bill: ₹${finalBillAmount}${extraBill > 0 ? ` (Fine: ₹${extraBill})` : ""}.`,
        `उपकरण वापसी: ${rental.tool_code} — ₹${finalBillAmount}`,
        "TOOL",
        "tool_rentals",
        d.rental_id
      );

      logAudit(db, auth.userId, "TOOL_RETURN", "tool_rentals", d.rental_id, {
        rental_code: rental.rental_code, condition: d.condition_status, daysRented, lateDays, lateFee, extraBill, finalBillAmount, refundIssued, invoiceNo,
      });

      return { daysRented, lateDays, lateFee, damageDeduction: extraBill, finalBillAmount, conditionStatus: d.condition_status, refundIssued, rentalCharge, invoiceNo };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Tool return failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
