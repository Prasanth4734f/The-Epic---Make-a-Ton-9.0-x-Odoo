import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const actionSchema = z.object({
  mechanic_id: z.coerce.number().int().positive().optional().nullable(),
  alt_equipment_id: z.coerce.number().int().positive().optional().nullable(),
  status: z.enum(["OPEN", "ASSIGNED", "REPAIRING", "RESOLVED"]).optional(),
  downtime_hours: z.coerce.number().min(0).optional(),
  repair_cost: z.coerce.number().min(0).optional(),
  part_id: z.coerce.number().int().positive().optional().nullable(),
  part_qty: z.coerce.number().positive().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const bdId = Number(id);

  try {
    const body = await req.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid update" }, { status: 400 });
    }
    const d = parsed.data;

    // Role boundary: only MECHANIC or OWNER may modify repair cost, downtime, spare parts, or repair progress
    if (
      auth.role === "MANAGER" &&
      (d.repair_cost != null || d.downtime_hours != null || d.part_id != null || d.part_qty != null || d.status === "REPAIRING" || d.status === "RESOLVED")
    ) {
      return NextResponse.json(
        { error: "Only Mechanic or Owner can update repair cost, downtime, spare parts, or repair progress." },
        { status: 403 }
      );
    }

    withTransaction((db) => {
      const bd = db.prepare("SELECT * FROM breakdowns WHERE id = ?").get(bdId) as {
        id: number; breakdown_code: string; equipment_id: number; job_id: number | null; status: string; repair_cost: number;
      } | undefined;
      if (!bd) throw new Error("NOTFOUND:Breakdown not found");

      let extraPartsCost = 0;
      if (d.part_id && d.part_qty) {
        const part = db.prepare("SELECT * FROM spare_parts WHERE id = ?").get(d.part_id) as {
          id: number; name: string; stock_qty: number; unit_cost: number;
        } | undefined;
        if (part) {
          if (part.stock_qty < d.part_qty) throw new Error(`CONFLICT:Insufficient stock for ${part.name}`);
          db.prepare("UPDATE spare_parts SET stock_qty = stock_qty - ? WHERE id = ?").run(d.part_qty, part.id);
          db.prepare(`
            INSERT INTO inventory_transactions (part_id, txn_type, quantity, unit_cost, reference_type, reference_id, notes, created_by)
            VALUES (?, 'OUT', ?, ?, 'breakdowns', ?, ?, ?)
          `).run(part.id, d.part_qty, part.unit_cost, bdId, `Used in breakdown ${bd.breakdown_code}`, auth.userId);
          extraPartsCost = Math.round(part.unit_cost * d.part_qty);
        }
      }

      const newStatus = d.status || (d.mechanic_id ? "ASSIGNED" : bd.status);
      const totalRepairCost = (d.repair_cost != null ? d.repair_cost : bd.repair_cost) + extraPartsCost;

      db.prepare(`
        UPDATE breakdowns
        SET mechanic_id = COALESCE(?, mechanic_id),
            alt_equipment_id = COALESCE(?, alt_equipment_id),
            status = ?,
            downtime_hours = COALESCE(?, downtime_hours),
            repair_cost = ?,
            resolved_at = CASE WHEN ? = 'RESOLVED' THEN datetime('now') ELSE resolved_at END
        WHERE id = ?
      `).run(d.mechanic_id ?? null, d.alt_equipment_id ?? null, newStatus, d.downtime_hours ?? null, totalRepairCost, newStatus, bdId);

      if (newStatus === "RESOLVED") {
        if (auth.role === "MECHANIC") {
          // Mechanic marks repair done -> keep machine blocked as MAINTENANCE until Manager releases it in portal
          db.prepare("UPDATE equipment SET status = 'MAINTENANCE' WHERE id = ? AND status != 'RENTED'").run(bd.equipment_id);
          const eqRow = db.prepare("SELECT asset_code, name FROM equipment WHERE id = ?").get(bd.equipment_id) as { asset_code: string; name: string } | undefined;
          createNotification(
            db, null, "MANAGER",
            `Repair Done by Mechanic: ${eqRow?.asset_code || bd.breakdown_code}`,
            `Mechanic ${auth.name} completed repair for ${bd.breakdown_code} (${eqRow?.name || ""}). Cost: ₹${totalRepairCost}. Please review and release machine to AVAILABLE in portal.`,
            `मैकेनिक ${auth.name} ने ${bd.breakdown_code} की मरम्मत पूरी कर दी है। कृपया पोर्टल में जांच कर मशीन को उपलब्ध (AVAILABLE) करें।`,
            "MAINTENANCE", "breakdowns", bdId
          );
        } else {
          db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ?").run(bd.equipment_id);
        }
      }

      if (d.alt_equipment_id && bd.job_id) {
        const job = db.prepare("SELECT farmer_id, booking_id FROM job_executions WHERE id = ?").get(bd.job_id) as { farmer_id: number; booking_id: number } | undefined;
        if (job) {
          const farmer = db.prepare("SELECT user_id FROM farmers WHERE id = ?").get(job.farmer_id) as { user_id: number | null } | undefined;
          const altEq = db.prepare("SELECT asset_code, name FROM equipment WHERE id = ?").get(d.alt_equipment_id) as { asset_code: string; name: string } | undefined;
          db.prepare("UPDATE job_executions SET equipment_id = ?, updated_at = datetime('now') WHERE id = ?").run(d.alt_equipment_id, bd.job_id);
          db.prepare("UPDATE equipment SET status = 'RENTED' WHERE id = ?").run(d.alt_equipment_id);
          if (farmer?.user_id && altEq) {
            createNotification(
              db, farmer.user_id, null,
              `Alternative Machine Assigned: ${altEq.asset_code}`,
              `Due to a machine breakdown, we reassigned ${altEq.name} to avoid delay on your booking.`,
              `मशीन खराबी के कारण देरी से बचने के लिए आपको वैकल्पिक मशीन ${altEq.asset_code} आवंटित की गई है।`,
              "BOOKING", "bookings", job.booking_id
            );
          }
        }
      }

      logAudit(db, auth.userId, "UPDATE_BREAKDOWN", "breakdowns", bdId, { status: newStatus, mechanic_id: d.mechanic_id, totalRepairCost, alt_equipment_id: d.alt_equipment_id });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update breakdown";
    if (msg.startsWith("CONFLICT:")) return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
