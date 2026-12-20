import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const reqSchema = z.object({
  rental_id: z.coerce.number().int().positive(),
  return_photo_url: z.string().min(1, "Please upload return image(s) of the tool before requesting return").optional(),
  note: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["FARMER", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = reqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid return request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      const rental = db.prepare(`
        SELECT tr.*, ti.tool_code, ti.name as tool_name, f.name as farmer_name, f.farmer_code
        FROM tool_rentals tr
        JOIN tool_inventory ti ON ti.id = tr.tool_id
        JOIN farmers f ON f.id = tr.farmer_id
        WHERE tr.id = ?
      `).get(d.rental_id) as {
        id: number; rental_code: string; farmer_id: number; farmer_name: string;
        farmer_code: string; tool_code: string; tool_name: string; status: string; notes: string | null;
      } | undefined;

      if (!rental) throw new Error("NOTFOUND:Rental not found");
      if (auth.role === "FARMER" && auth.farmerId && rental.farmer_id !== auth.farmerId) {
        throw new Error("FORBIDDEN:You can only request return for your own rental");
      }
      if (rental.status !== "RENTED") {
        throw new Error("CONFLICT:This rental is already closed");
      }

      if (auth.role === "FARMER" && !d.return_photo_url) {
        throw new Error("INVALID:Please upload a photo of the tool before submitting a return request.");
      }

      const today = new Date().toISOString().slice(0, 10);
      const tag = `[RETURN_REQUESTED:${today}]`;
      const photoTag = d.return_photo_url ? ` [RETURN_PHOTO:${d.return_photo_url}]` : "";
      const existingNotes = (rental.notes || "")
        .replace(/\[RETURN_REQUESTED[^\]]*\]\s*/g, "")
        .replace(/\[RETURN_PHOTO[^\]]*\]\s*/g, "")
        .trim();
      const updatedNotes = `${existingNotes ? existingNotes + " " : ""}${tag}${photoTag}${d.note ? ` ${d.note}` : ""}`;

      db.prepare("UPDATE tool_rentals SET notes = ? WHERE id = ?").run(updatedNotes, d.rental_id);

      createNotification(
        db,
        null,
        "MANAGER",
        `Tool Return Requested: ${rental.tool_code}`,
        `${rental.farmer_name} (${rental.farmer_code}) requested to return ${rental.tool_name} (${rental.rental_code}). Please inspect Good/Bad condition and issue the bill.`,
        `उपकरण वापसी अनुरोध: ${rental.farmer_name} (${rental.tool_code} - ${rental.tool_name})। कृपया जांच कर बिल जारी करें।`,
        "TOOL",
        "tool_rentals",
        d.rental_id
      );

      logAudit(db, auth.userId, "TOOL_RETURN_REQUESTED", "tool_rentals", d.rental_id, {
        rental_code: rental.rental_code, tool_code: rental.tool_code, farmer: rental.farmer_name, date: today,
      });

      return { rentalId: d.rental_id, requestedDate: today };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to request return";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
