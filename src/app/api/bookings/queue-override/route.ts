import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const overrideSchema = z.object({
  booking_id: z.coerce.number().int().positive(),
  new_position: z.coerce.number().int().positive(),
  reason: z.string().min(5, "Please provide a clear reason for priority override"),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = overrideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid override request" }, { status: 400 });
    }
    const { booking_id, new_position, reason } = parsed.data;

    const result = withTransaction((db) => {
      const q = db.prepare(`
        SELECT bq.*, b.booking_code, f.user_id as farmer_user_id
        FROM booking_queue bq
        JOIN bookings b ON b.id = bq.booking_id
        JOIN farmers f ON f.id = b.farmer_id
        WHERE bq.booking_id = ?
      `).get(booking_id) as {
        id: number; queue_position: number; original_position: number;
        booking_code: string; farmer_user_id: number | null;
      } | undefined;

      if (!q) throw new Error("NOTFOUND:Queue entry not found");
      const oldPos = q.queue_position;

      // Shift other waiting bookings cleanly
      if (new_position < oldPos) {
        db.prepare(`
          UPDATE booking_queue
          SET queue_position = queue_position + 1
          WHERE status = 'WAITING' AND booking_id != ? AND queue_position >= ? AND queue_position < ?
        `).run(booking_id, new_position, oldPos);
      } else if (new_position > oldPos) {
        db.prepare(`
          UPDATE booking_queue
          SET queue_position = queue_position - 1
          WHERE status = 'WAITING' AND booking_id != ? AND queue_position > ? AND queue_position <= ?
        `).run(booking_id, oldPos, new_position);
      }

      db.prepare(`
        UPDATE booking_queue
        SET queue_position = ?, is_overridden = 1, override_reason = ?, override_by = ?, override_at = datetime('now')
        WHERE booking_id = ?
      `).run(new_position, reason.trim(), auth.userId, booking_id);

      logAudit(db, auth.userId, "QUEUE_PRIORITY_OVERRIDE", "booking_queue", booking_id, {
        booking_code: q.booking_code,
        original_position: q.original_position,
        previous_position: oldPos,
        new_position,
        reason: reason.trim(),
        approved_by: auth.name,
      });

      createNotification(
        db,
        q.farmer_user_id,
        null,
        `Queue Updated: ${q.booking_code}`,
        `Your queue position changed from #${oldPos} to #${new_position}. Reason: ${reason.trim()}`,
        `आपकी बुकिंग ${q.booking_code} का कतार क्रमांक #${oldPos} से बदलकर #${new_position} किया गया है। कारण: ${reason.trim()}`,
        "QUEUE",
        "bookings",
        booking_id
      );

      return { booking_id, oldPos, new_position, reason: reason.trim() };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Override failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
