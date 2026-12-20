import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustWallet, createNotification, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { parseTimeToMins, predictCategoryAvailability, TRAVEL_BUFFER_MINS } from "@/lib/scheduling";

const schema = z.object({
  booking_id: z.coerce.number().int().positive(),
  action: z.enum(["CANCEL", "RESCHEDULE"]),
  new_date: z.string().optional(),
  new_time: z.string().optional(),
  new_end_time: z.string().optional(),
  reason: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const d = parsed.data;

    const result = withTransaction((db) => {
      const b = db.prepare(`
        SELECT b.*, f.user_id as farmer_user_id, f.name as farmer_name
        FROM bookings b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ?
      `).get(d.booking_id) as {
        id: number; booking_code: string; farmer_id: number; farmer_user_id: number | null;
        farmer_name: string; category_id: number; status: string; preferred_date: string; notes: string | null;
      } | undefined;
      if (!b) throw new Error("Booking not found");
      if (auth.role === "FARMER" && auth.farmerId && b.farmer_id !== auth.farmerId) {
        throw new Error("Forbidden");
      }

      let penaltyCharged = 0;

      if (d.action === "CANCEL") {
        // Check if slot is already assigned (ALLOCATED) and cancellation is <= 4 hours before scheduled slot
        const alloc = db.prepare("SELECT equipment_id, scheduled_date FROM machine_allocations WHERE booking_id = ? AND status = 'ACTIVE'").get(d.booking_id) as {
          equipment_id: number; scheduled_date: string;
        } | undefined;

        if (b.status === "ALLOCATED" || alloc) {
          const slotDate = alloc?.scheduled_date || b.preferred_date;
          const timeMatch = String(b.notes || "").match(/\[TIME:(\d{1,2}:\d{2})/);
          const slotTime = timeMatch ? timeMatch[1].padStart(5, "0") : "09:00";
          const slotMs = new Date(`${slotDate}T${slotTime}:00+05:30`).getTime();
          const hoursUntilSlot = (slotMs - Date.now()) / (1000 * 60 * 60);

          if (hoursUntilSlot <= 4) {
            penaltyCharged = 150;
            adjustWallet(db, {
              ownerType: "FARMER",
              ownerId: b.farmer_id,
              txnType: "DEBIT",
              amount: 150,
              description: `Late cancellation fee (≤4 hrs before slot) for ${b.booking_code}`,
              referenceType: "bookings",
              referenceId: b.id,
              createdBy: auth.userId,
              allowNegative: true,
            });
            adjustWallet(db, {
              ownerType: "COMPANY",
              ownerId: 1,
              txnType: "CREDIT",
              amount: 150,
              description: `Late cancellation fee from ${b.farmer_name} (${b.booking_code})`,
              referenceType: "bookings",
              referenceId: b.id,
              createdBy: auth.userId,
            });

            createNotification(
              db,
              b.farmer_user_id,
              null,
              `Late Cancellation Fee: ₹150 (${b.booking_code})`,
              `₹150 was deducted from your wallet and credited to Company Wallet because ${b.booking_code} was cancelled ≤4 hours before the assigned slot.`,
              `अंतिम समय रद्द शुल्क: आवंटित स्लॉट से ≤4 घंटे पहले ${b.booking_code} रद्द करने पर आपके वॉलेट से ₹150 काटे गए।`,
              "WALLET",
              "bookings",
              b.id
            );
            createNotification(
              db,
              null,
              "MANAGER",
              `Farmer Cancelled Assigned Slot: ${b.booking_code}`,
              `${b.farmer_name} cancelled assigned slot (${b.booking_code}) within 4 hours. ₹150 penalty credited to Company Wallet.`,
              `किसान ${b.farmer_name} ने आवंटित स्लॉट (${b.booking_code}) रद्द किया। ₹150 शुल्क कंपनी वॉलेट में जमा।`,
              "BOOKING",
              "bookings",
              b.id
            );
            createNotification(
              db,
              null,
              "OWNER",
              `Late Cancel Penalty ₹150: ${b.booking_code}`,
              `${b.farmer_name} cancelled ${b.booking_code} ≤4h before slot. ₹150 credited to Company Wallet.`,
              `रद्द शुल्क ₹150: ${b.farmer_name} (${b.booking_code})।`,
              "WALLET",
              "bookings",
              b.id
            );
          }
        }

        db.prepare("UPDATE bookings SET status = 'CANCELLED', notes = COALESCE(?, notes) WHERE id = ?").run(d.reason || "Cancelled", d.booking_id);
        db.prepare("UPDATE booking_queue SET status = 'CANCELLED' WHERE booking_id = ?").run(d.booking_id);
        if (alloc) db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ?").run(alloc.equipment_id);
        db.prepare("UPDATE machine_allocations SET status = 'CANCELLED' WHERE booking_id = ? AND status = 'ACTIVE'").run(d.booking_id);
        const opAlloc = db.prepare("SELECT operator_id FROM operator_allocations WHERE booking_id = ? AND status = 'ACTIVE'").get(d.booking_id) as { operator_id: number } | undefined;
        if (opAlloc) db.prepare("UPDATE operators SET status = 'AVAILABLE' WHERE id = ?").run(opAlloc.operator_id);
        db.prepare("UPDATE operator_allocations SET status = 'CANCELLED' WHERE booking_id = ? AND status = 'ACTIVE'").run(d.booking_id);
        db.prepare("UPDATE job_executions SET status = 'CANCELLED', updated_at = datetime('now') WHERE booking_id = ? AND status IN ('ASSIGNED','ACCEPTED')").run(d.booking_id);

        logAudit(db, auth.userId, "CANCEL_BOOKING", "bookings", d.booking_id, { reason: d.reason, penaltyCharged });
      } else if (d.action === "RESCHEDULE" && d.new_date) {
        if (!["QUEUED", "WAITING", "ALLOCATED"].includes(b.status)) {
          throw new Error("Only queued or assigned bookings can be rescheduled before work begins.");
        }
        const activeJob = db.prepare("SELECT id, status, operator_id FROM job_executions WHERE booking_id = ?").get(d.booking_id) as {
          id: number; status: string; operator_id: number;
        } | undefined;
        if (activeJob && ["IN_PROGRESS", "PAUSED", "COMPLETED", "VERIFIED"].includes(activeJob.status)) {
          throw new Error("Cannot reschedule after field work has started.");
        }

        const startT = (d.new_time || "07:00").trim();
        const endT = (d.new_end_time || "09:30").trim();
        const startMins = parseTimeToMins(startT);
        const endMins = parseTimeToMins(endT);
        const durationMins = Math.max(30, endMins > startMins ? endMins - startMins : 90);

        const prediction = predictCategoryAvailability(db, {
          categoryId: b.category_id,
          preferredDate: d.new_date,
          startMins,
          durationMins,
          travelBufferMins: TRAVEL_BUFFER_MINS,
        });
        if (!prediction.availableNow) {
          throw new Error(
            `Equipment is not available at ${startT}–${endT} on ${d.new_date}. Next available: ~${prediction.expectedAvailableTime} on ${prediction.expectedDate}.`
          );
        }

        const cleanedNotes = String(b.notes || "").replace(/\[TIME:[^\]]+\]\s*/g, "").trim();
        const newNotes = `[TIME:${startT}-${endT} (+30 min buffer)] ${d.reason ? `${d.reason} · ` : ""}${cleanedNotes}`.trim();

        db.prepare("UPDATE bookings SET preferred_date = ?, notes = ? WHERE id = ?").run(d.new_date, newNotes, d.booking_id);
        db.prepare("UPDATE machine_allocations SET scheduled_date = ? WHERE booking_id = ? AND status = 'ACTIVE'").run(d.new_date, d.booking_id);
        db.prepare("UPDATE operator_allocations SET scheduled_date = ? WHERE booking_id = ? AND status = 'ACTIVE'").run(d.new_date, d.booking_id);
        if (activeJob) {
          db.prepare("UPDATE job_executions SET scheduled_time = ?, updated_at = datetime('now') WHERE id = ?").run(d.new_date, activeJob.id);
          const opRow = db.prepare("SELECT user_id FROM operators WHERE id = ?").get(activeJob.operator_id) as { user_id: number | null } | undefined;
          if (opRow?.user_id) {
            createNotification(
              db, opRow.user_id, null,
              `Job Rescheduled: ${b.booking_code}`,
              `${b.farmer_name} rescheduled ${b.booking_code} to ${d.new_date} (${startT}–${endT}).`,
              `कार्य पुनर्निर्धारित (${b.booking_code}): ${d.new_date} (${startT}–${endT})।`,
              "BOOKING", "bookings", d.booking_id
            );
          }
        }

        createNotification(
          db, b.farmer_user_id, null,
          `Booking Rescheduled: ${b.booking_code}`,
          `Your booking has been rescheduled to ${d.new_date} (${startT}–${endT}).`,
          `आपकी बुकिंग ${b.booking_code} की नई तारीख ${d.new_date} (${startT}–${endT}) तय की गई है।`,
          "BOOKING", "bookings", d.booking_id
        );
        createNotification(
          db, null, "MANAGER",
          `Booking Rescheduled: ${b.booking_code}`,
          `${b.farmer_name} rescheduled ${b.booking_code} to ${d.new_date} (${startT}–${endT}).`,
          `बुकिंग पुनर्निर्धारित: ${b.booking_code} → ${d.new_date} (${startT}–${endT})।`,
          "BOOKING", "bookings", d.booking_id
        );
        createNotification(
          db, null, "OWNER",
          `Rescheduled: ${b.booking_code}`,
          `${b.farmer_name} rescheduled ${b.booking_code} to ${d.new_date} (${startT}–${endT}).`,
          `पुनर्निर्धारण: ${b.booking_code} → ${d.new_date}`,
          "BOOKING", "bookings", d.booking_id
        );
        logAudit(db, auth.userId, "RESCHEDULE_BOOKING", "bookings", d.booking_id, { new_date: d.new_date, startT, endT, reason: d.reason });
      }
      return { penaltyCharged };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed" }, { status: 400 });
  }
}
