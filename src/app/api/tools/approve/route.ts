import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const approveSchema = z.object({
  rental_id: z.coerce.number().int().positive(),
  action: z.enum(["APPROVE", "REJECT"]),
  checkout_photo_url: z.string().optional().nullable(),
  reason: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid approval request" }, { status: 400 });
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
        expected_return_date: string; deposit_collected: number; status: string; notes: string | null;
      } | undefined;
      if (!rental) throw new Error("NOTFOUND:Rental request not found");

      if (d.action === "APPROVE") {
        if (!d.checkout_photo_url) {
          throw new Error("INVALID:Please upload the present equipment photo before approving the rental.");
        }
        const today = new Date().toISOString().slice(0, 10);
        const cleanedNotes = String(rental.notes || "")
          .replace(/\[PENDING_APPROVAL[^\]]*\]\s*/g, "")
          .trim();
        const updatedNotes = `[APPROVED:${today}] ${cleanedNotes}`.trim();

        db.prepare("UPDATE tool_rentals SET checkout_photo_url = ?, notes = ? WHERE id = ?")
          .run(d.checkout_photo_url, updatedNotes, d.rental_id);
        db.prepare("UPDATE tool_inventory SET status = 'RENTED' WHERE id = ?").run(rental.tool_id);

        const existingDep = db.prepare("SELECT id FROM deposits WHERE rental_id = ?").get(d.rental_id);
        if (!existingDep) {
          db.prepare("INSERT INTO deposits (rental_id, farmer_id, amount, status) VALUES (?, ?, ?, 'HELD')")
            .run(d.rental_id, rental.farmer_id, rental.deposit_collected);
        }

        createNotification(
          db,
          rental.farmer_user_id,
          null,
          `Tool Rental Approved: ${rental.tool_code}`,
          `Manager approved your rental of ${rental.tool_name} (${rental.rental_code}) with present condition photo. Return by ${rental.expected_return_date}.`,
          `प्रबंधक ने ${rental.tool_name} (${rental.rental_code}) का किराया अनुरोध स्वीकार कर लिया है और वर्तमान फोटो अपलोड की है।`,
          "TOOL",
          "tool_rentals",
          d.rental_id
        );

        logAudit(db, auth.userId, "TOOL_RENTAL_APPROVED", "tool_rentals", d.rental_id, {
          rental_code: rental.rental_code, tool_code: rental.tool_code, photo: d.checkout_photo_url,
        });
        return { action: "APPROVED", rentalCode: rental.rental_code };
      }

      // REJECT
      const reason = d.reason || "Rejected by Manager";
      const updatedNotes = `[REJECTED: ${reason}] ${String(rental.notes || "").replace(/\[PENDING_APPROVAL[^\]]*\]\s*/g, "")}`.trim();
      db.prepare("UPDATE tool_rentals SET status = 'RETURNED', actual_return_date = date('now'), notes = ? WHERE id = ?")
        .run(updatedNotes, d.rental_id);
      db.prepare("UPDATE tool_inventory SET status = 'AVAILABLE' WHERE id = ?").run(rental.tool_id);

      createNotification(
        db,
        rental.farmer_user_id,
        null,
        `Tool Request Rejected: ${rental.tool_code}`,
        `Manager rejected your request for ${rental.tool_name} (${rental.rental_code}). Reason: ${reason}.`,
        `प्रबंधक ने ${rental.tool_name} (${rental.rental_code}) का अनुरोध अस्वीकार कर दिया। कारण: ${reason}।`,
        "TOOL",
        "tool_rentals",
        d.rental_id
      );

      logAudit(db, auth.userId, "TOOL_RENTAL_REJECTED", "tool_rentals", d.rental_id, {
        rental_code: rental.rental_code, tool_code: rental.tool_code, reason,
      });
      return { action: "REJECTED", rentalCode: rental.rental_code };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Approval failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
