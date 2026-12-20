import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const serviceBlocks = db.prepare(`
    SELECT sb.*, e.asset_code, e.name as equipment_name, e.status as equipment_status,
           m.name as mechanic_name
    FROM service_blocks sb
    JOIN equipment e ON e.id = sb.equipment_id
    LEFT JOIN mechanics m ON m.id = sb.mechanic_id
    ORDER BY sb.created_at DESC
  `).all();

  return NextResponse.json({ serviceBlocks });
}

const schema = z.object({
  action: z.enum(["SCHEDULE", "CHECK_IN", "COMPLETE"]),
  block_id: z.coerce.number().int().positive().optional(),
  equipment_id: z.coerce.number().int().positive().optional(),
  service_date: z.string().min(8).optional(),
  service_type: z.string().min(2).optional(),
  parts_cost: z.coerce.number().min(0).default(0),
  labor_cost: z.coerce.number().min(0).default(0),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid service block request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      if (d.action === "SCHEDULE") {
        if (!d.equipment_id || !d.service_date || !d.service_type) {
          throw new Error("INVALID:equipment_id, service_date, and service_type are required");
        }
        const eq = db.prepare("SELECT id, asset_code, name, category_id FROM equipment WHERE id = ?").get(d.equipment_id) as {
          id: number; asset_code: string; name: string; category_id: number;
        } | undefined;
        if (!eq) throw new Error("NOTFOUND:Equipment not found");

        const res = db.prepare(`
          INSERT INTO service_blocks (equipment_id, mechanic_id, service_date, service_type, status, notes)
          VALUES (?, ?, ?, ?, 'SCHEDULED', ?)
        `).run(d.equipment_id, auth.mechanicId ?? null, d.service_date, d.service_type, d.notes || null);
        const blockId = Number(res.lastInsertRowid);

        // Cancel booked farmers for that service vehicle on that service_date
        const allocatedBookings = db.prepare(`
          SELECT b.id, b.booking_code, b.farmer_id, f.user_id as farmer_user_id, f.name as farmer_name
          FROM bookings b
          JOIN farmers f ON f.id = b.farmer_id
          JOIN machine_allocations ma ON ma.booking_id = b.id AND ma.status = 'ACTIVE'
          WHERE ma.equipment_id = ? AND ma.scheduled_date = ? AND b.status NOT IN ('CANCELLED','COMPLETED')
        `).all(d.equipment_id, d.service_date) as Array<{
          id: number; booking_code: string; farmer_id: number; farmer_user_id: number | null; farmer_name: string;
        }>;

        // Also if no other machines in that category are available on that date, cancel queued bookings for that category & date
        const otherAvailCount = (db.prepare(`
          SELECT COUNT(*) as c FROM equipment
          WHERE category_id = ? AND id != ? AND status NOT IN ('BREAKDOWN','MAINTENANCE','RETIRED')
        `).get(eq.category_id, d.equipment_id) as { c: number }).c;

        const queuedBookings = otherAvailCount === 0
          ? (db.prepare(`
              SELECT b.id, b.booking_code, b.farmer_id, f.user_id as farmer_user_id, f.name as farmer_name
              FROM bookings b
              JOIN farmers f ON f.id = b.farmer_id
              WHERE b.category_id = ? AND b.preferred_date = ? AND b.status IN ('QUEUED','WAITING')
            `).all(eq.category_id, d.service_date) as Array<{
              id: number; booking_code: string; farmer_id: number; farmer_user_id: number | null; farmer_name: string;
            }>)
          : [];

        const toCancel = [...allocatedBookings, ...queuedBookings];
        const seen = new Set<number>();
        let cancelledCount = 0;

        for (const bk of toCancel) {
          if (seen.has(bk.id)) continue;
          seen.add(bk.id);
          cancelledCount += 1;

          db.prepare("UPDATE bookings SET status = 'CANCELLED', notes = COALESCE(notes || ' ', '') || ? WHERE id = ?")
            .run(`[CANCELLED: Scheduled Vehicle Service ${eq.asset_code} on ${d.service_date}]`, bk.id);
          db.prepare("UPDATE booking_queue SET status = 'CANCELLED' WHERE booking_id = ?").run(bk.id);
          db.prepare("UPDATE machine_allocations SET status = 'CANCELLED' WHERE booking_id = ? AND status = 'ACTIVE'").run(bk.id);
          const opAlloc = db.prepare("SELECT operator_id FROM operator_allocations WHERE booking_id = ? AND status = 'ACTIVE'").get(bk.id) as { operator_id: number } | undefined;
          if (opAlloc) db.prepare("UPDATE operators SET status = 'AVAILABLE' WHERE id = ?").run(opAlloc.operator_id);
          db.prepare("UPDATE operator_allocations SET status = 'CANCELLED' WHERE booking_id = ? AND status = 'ACTIVE'").run(bk.id);
          db.prepare("UPDATE job_executions SET status = 'CANCELLED', updated_at = datetime('now') WHERE booking_id = ? AND status NOT IN ('COMPLETED','VERIFIED')").run(bk.id);

          createNotification(
            db,
            bk.farmer_user_id,
            null,
            `Booking Cancelled (Vehicle Service): ${bk.booking_code}`,
            `Your booking ${bk.booking_code} on ${d.service_date} was cancelled because ${eq.asset_code} is scheduled for ${d.service_type}. Please book another slot.`,
            `बुकिंग रद्द (${bk.booking_code}): ${eq.asset_code} की ${d.service_date} को निर्धारित सर्विस के कारण बुकिंग रद्द की गई है। कृपया नया स्लॉट चुनें।`,
            "BOOKING",
            "bookings",
            bk.id
          );
        }

        createNotification(
          db,
          null,
          "MANAGER",
          `Service Blocked: ${eq.asset_code} on ${d.service_date}`,
          `Mechanic ${auth.name} scheduled ${d.service_type} for ${eq.asset_code} on ${d.service_date}. ${cancelledCount} farmer booking(s) for that day were cancelled.`,
          `सर्विस ब्लॉक (${eq.asset_code}): ${auth.name} ने ${d.service_date} को सर्विस तय की (${cancelledCount} किसान बुकिंग रद्द)।`,
          "SERVICE",
          "service_blocks",
          blockId
        );
        createNotification(
          db,
          null,
          "OWNER",
          `Service Scheduled: ${eq.asset_code}`,
          `Mechanic ${auth.name} blocked ${eq.asset_code} on ${d.service_date} (${cancelledCount} bookings cancelled).`,
          `सर्विस ब्लॉक: ${eq.asset_code} (${d.service_date})`,
          "SERVICE",
          "service_blocks",
          blockId
        );

        logAudit(db, auth.userId, "SCHEDULE_SERVICE_BLOCK", "service_blocks", blockId, {
          asset_code: eq.asset_code, service_date: d.service_date, cancelledCount,
        });
        return { blockId, status: "SCHEDULED", cancelledCount };
      }

      if (!d.block_id) throw new Error("INVALID:block_id is required");
      const sb = db.prepare(`
        SELECT sb.*, e.asset_code, e.name as equipment_name, e.engine_hours, e.service_interval_hours
        FROM service_blocks sb JOIN equipment e ON e.id = sb.equipment_id
        WHERE sb.id = ?
      `).get(d.block_id) as {
        id: number; equipment_id: number; mechanic_id: number | null; service_date: string;
        service_type: string; status: string; asset_code: string; equipment_name: string;
        engine_hours: number; service_interval_hours: number;
      } | undefined;
      if (!sb) throw new Error("NOTFOUND:Service block not found");

      if (d.action === "CHECK_IN") {
        db.prepare("UPDATE service_blocks SET status = 'CHECKED_IN', checked_in_at = datetime('now') WHERE id = ?").run(d.block_id);
        db.prepare("UPDATE equipment SET status = 'MAINTENANCE' WHERE id = ? AND status != 'RENTED'").run(sb.equipment_id);

        createNotification(
          db,
          null,
          "MANAGER",
          `Under Maintenance: ${sb.asset_code} (Mechanic Checked In)`,
          `Mechanic ${auth.name} checked in for ${sb.service_type} on ${sb.asset_code}. Portal now shows UNDER MAINTENANCE.`,
          `मेंटेनेंस शुरू (${sb.asset_code}): मैकेनिक ${auth.name} ने सर्विस शुरू कर दी है।`,
          "SERVICE",
          "equipment",
          sb.equipment_id
        );
        logAudit(db, auth.userId, "MECHANIC_CHECK_IN_SERVICE", "service_blocks", d.block_id, { asset_code: sb.asset_code });
        return { blockId: d.block_id, status: "CHECKED_IN" };
      }

      // COMPLETE
      const totalCost = (d.parts_cost || 0) + (d.labor_cost || 0);
      const nextDue = sb.engine_hours + sb.service_interval_hours;

      db.prepare("UPDATE service_blocks SET status = 'COMPLETED', completed_at = datetime('now') WHERE id = ?").run(d.block_id);
      db.prepare(`
        INSERT INTO maintenance_records (
          equipment_id, mechanic_id, service_type, engine_hours_at_service, next_due_hours,
          parts_cost, labor_cost, total_cost, notes, status, service_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', date('now'))
      `).run(sb.equipment_id, sb.mechanic_id || auth.mechanicId || null, sb.service_type, sb.engine_hours, nextDue, d.parts_cost || 0, d.labor_cost || 0, totalCost, d.notes || "Completed by Mechanic");

      // Reset service counter, keep status = 'MAINTENANCE' until Manager releases it in portal!
      db.prepare("UPDATE equipment SET last_service_hours = engine_hours, status = 'MAINTENANCE' WHERE id = ? AND status != 'RENTED'").run(sb.equipment_id);

      createNotification(
        db,
        null,
        "MANAGER",
        `Service Completed by Mechanic: ${sb.asset_code}`,
        `Mechanic ${auth.name} finished ${sb.service_type} on ${sb.asset_code} (Cost: ₹${totalCost}). Please review and release machine to AVAILABLE in portal.`,
        `सर्विस पूर्ण (${sb.asset_code}): मैकेनिक ${auth.name} ने कार्य पूरा किया। कृपया पोर्टल से मशीन को उपलब्ध (AVAILABLE) करें।`,
        "SERVICE",
        "equipment",
        sb.equipment_id
      );

      logAudit(db, auth.userId, "MECHANIC_COMPLETE_SERVICE", "service_blocks", d.block_id, { asset_code: sb.asset_code, totalCost });
      return { blockId: d.block_id, status: "COMPLETED" };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Service block action failed";
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
