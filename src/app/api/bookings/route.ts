import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, getOrCreateWallet, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { extractBookingWindow, predictCategoryAvailability } from "@/lib/scheduling";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get("status");
  const db = getDb();

  let sql = `
    SELECT b.*,
           f.name as farmer_name, f.farmer_code, f.phone as farmer_phone,
           v.name as village_name, v.distance_km,
           fl.field_name, fl.area_acres,
           ec.name as category_name, ec.name_hi as category_name_hi, ec.billing_unit,
           c.name as crop_name, c.name_hi as crop_name_hi,
           bg.title as group_title, bg.discount_pct as group_discount_pct,
           q.queue_position, q.original_position, q.is_overridden, q.override_reason, q.override_at, q.status as queue_status,
           ou.name as override_by_name,
           e.asset_code as allocated_asset_code, e.name as allocated_equipment_name,
           ma.travel_time_mins, ma.scheduled_date as allocated_date,
           op.name as allocated_operator_name, op.phone as allocated_operator_phone,
           je.id as job_id, je.job_code, je.status as job_status
    FROM bookings b
    JOIN farmers f ON f.id = b.farmer_id
    JOIN fields fl ON fl.id = b.field_id
    JOIN villages v ON v.id = fl.village_id
    JOIN equipment_categories ec ON ec.id = b.category_id
    LEFT JOIN crops c ON c.id = b.crop_id
    LEFT JOIN booking_groups bg ON bg.id = b.group_id
    LEFT JOIN booking_queue q ON q.booking_id = b.id
    LEFT JOIN users ou ON ou.id = q.override_by
    LEFT JOIN machine_allocations ma ON ma.booking_id = b.id AND ma.status IN ('ACTIVE','COMPLETED')
    LEFT JOIN equipment e ON e.id = ma.equipment_id
    LEFT JOIN operator_allocations oa ON oa.booking_id = b.id AND oa.status IN ('ACTIVE','COMPLETED')
    LEFT JOIN operators op ON op.id = oa.operator_id
    LEFT JOIN job_executions je ON je.booking_id = b.id
  `;
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (auth.role === "FARMER" && auth.farmerId) {
    conditions.push("b.farmer_id = ?");
    params.push(auth.farmerId);
  } else if (auth.role === "OPERATOR") {
    conditions.push("b.status IN ('QUEUED', 'WAITING', 'ALLOCATED')");
  }
  if (statusFilter) {
    conditions.push("b.status = ?");
    params.push(statusFilter);
  }

  if (conditions.length > 0) {
    sql += " WHERE " + conditions.join(" AND ");
  }
  sql += " ORDER BY COALESCE(q.queue_position, 99999) ASC, b.created_at ASC";

  const bookings = db.prepare(sql).all(...params);
  return NextResponse.json({ bookings });
}

const createBookingSchema = z.object({
  farmer_id: z.coerce.number().int().positive().optional(),
  field_id: z.coerce.number().int().positive(),
  category_id: z.coerce.number().int().positive(),
  crop_id: z.coerce.number().int().positive().optional().nullable(),
  group_id: z.coerce.number().int().positive().optional().nullable(),
  source: z.enum(["PORTAL", "TELEPHONE", "MISSED_CALL", "WHATSAPP_VOICE", "GROUP_SARPANCH"]).default("PORTAL"),
  preferred_date: z.string().min(8),
  estimated_units: z.coerce.number().positive().optional(),
  notes: z.string().optional(),
  voice_note_ref: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid booking details" }, { status: 400 });
    }
    const d = parsed.data;
    const farmerId = auth.role === "FARMER" ? auth.farmerId : d.farmer_id;
    if (!farmerId) {
      return NextResponse.json({ error: "Farmer is required" }, { status: 400 });
    }

    const booking = withTransaction((db) => {
      const farmer = db.prepare("SELECT id, user_id, name, farmer_code FROM farmers WHERE id = ?").get(farmerId) as {
        id: number; user_id: number | null; name: string; farmer_code: string;
      } | undefined;
      if (!farmer) throw new Error("NOTFOUND:Farmer not found");

      const wallet = getOrCreateWallet(db, "FARMER", farmerId);
      const walletBalance = Number(wallet.balance ?? 0);
      if (walletBalance < 2000) {
        throw new Error(`DUPLICATE:Minimum ₹2,000 wallet balance is required to book equipment (current wallet: ₹${walletBalance.toFixed(0)}). Please top up your wallet.`);
      }

      const field = db.prepare(`
        SELECT fl.id, fl.field_name, fl.area_acres, fl.crop_id, v.name as village_name
        FROM fields fl JOIN villages v ON v.id = fl.village_id
        WHERE fl.id = ? AND fl.farmer_id = ?
      `).get(d.field_id, farmerId) as {
        id: number; field_name: string; area_acres: number; crop_id: number | null; village_name: string;
      } | undefined;
      if (!field) throw new Error("NOTFOUND:Field not found for selected farmer");

      const cat = db.prepare("SELECT * FROM equipment_categories WHERE id = ?").get(d.category_id) as {
        id: number; code: string; name: string; name_hi: string; billing_unit: string; default_rate: number;
      } | undefined;
      if (!cat) throw new Error("NOTFOUND:Equipment category not found");

      const activeRunning = db.prepare(`
        SELECT b.id, b.booking_code, b.status as booking_status, j.job_code, j.status as job_status
        FROM bookings b
        LEFT JOIN job_executions j ON j.booking_id = b.id
        WHERE b.farmer_id = ? AND b.field_id = ? AND b.category_id = ?
          AND (
            b.status IN ('ALLOCATED', 'IN_PROGRESS')
            OR j.status IN ('ASSIGNED', 'ACCEPTED', 'ON_THE_WAY', 'IN_PROGRESS', 'STUCK_IN_SOIL', 'PAUSED')
          )
        ORDER BY b.id DESC
        LIMIT 1
      `).get(farmerId, field.id, cat.id) as {
        id: number; booking_code: string; booking_status: string; job_code: string | null; job_status: string | null;
      } | undefined;

      if (activeRunning) {
        const ref = activeRunning.job_code ? `${activeRunning.booking_code} / ${activeRunning.job_code}` : activeRunning.booking_code;
        throw new Error(`DUPLICATE:${cat.name} is already assigned or running on ${field.field_name} (${ref}). Please wait until it completes.`);
      }

      const existingDup = db.prepare(`
        SELECT b.id, b.booking_code, q.queue_position
        FROM bookings b
        LEFT JOIN booking_queue q ON q.booking_id = b.id
        WHERE b.farmer_id = ? AND b.field_id = ? AND b.category_id = ? AND b.preferred_date = ?
          AND b.status IN ('QUEUED', 'WAITING')
        ORDER BY b.id ASC
        LIMIT 1
      `).get(farmerId, field.id, cat.id, d.preferred_date) as { id: number; booking_code: string; queue_position: number | null } | undefined;

      if (existingDup) {
        db.prepare(`
          UPDATE bookings
          SET status = 'CANCELLED', notes = COALESCE(notes, '') || ' [Auto-removed duplicate]'
          WHERE farmer_id = ? AND field_id = ? AND category_id = ? AND preferred_date = ?
            AND id <> ? AND status IN ('QUEUED', 'WAITING')
        `).run(farmerId, field.id, cat.id, d.preferred_date, existingDup.id);
        db.prepare(`
          UPDATE booking_queue
          SET status = 'CANCELLED'
          WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'CANCELLED') AND status = 'WAITING'
        `).run();
        throw new Error(`DUPLICATE:Already in queue as ${existingDup.booking_code} (Queue #${existingDup.queue_position ?? 1}) for this field, machine, and date.`);
      }

      const units = d.estimated_units
        ? d.estimated_units
        : cat.billing_unit === "ACRE"
          ? field.area_acres
          : Math.max(1, Math.round(field.area_acres * 1.5));

      let discountPct = 0;
      if (d.group_id) {
        const grp = db.prepare("SELECT discount_pct FROM booking_groups WHERE id = ?").get(d.group_id) as { discount_pct: number } | undefined;
        if (grp) discountPct = grp.discount_pct;
      }
      const estimatedAmount = Math.round(units * cat.default_rate * (1 - discountPct / 100));

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM bookings").get() as { m: number };
      const bookingCode = `BK-${String(maxRow.m + 1001)}`;

      const qMax = db.prepare("SELECT COALESCE(MAX(queue_position), 0) as mp FROM booking_queue WHERE status = 'WAITING'").get() as { mp: number };
      const queuePos = qMax.mp + 1;

      const reqWin = extractBookingWindow(d.notes, units);
      const prediction = predictCategoryAvailability(db, {
        categoryId: cat.id,
        preferredDate: d.preferred_date,
        startMins: reqWin.startMins,
        durationMins: Math.max(30, reqWin.endMins - reqWin.startMins),
      });

      const unitHi = cat.billing_unit === "HOUR" ? "घंटे" : "एकड़";
      const availNoteHi = prediction.availableNow
        ? `अनुमानित उपलब्ध समय: ${prediction.expectedAvailableTime}।`
        : `प्रतीक्षा सूची (अनुमानित उपलब्ध समय: ${prediction.expectedDate} को ~${prediction.expectedAvailableTime})।`;
      const hindiConfirm = `नमस्ते ${farmer.name} जी, धरती एग्री रेंटल्स में आपकी ${cat.name_hi} बुकिंग (${bookingCode}) दर्ज हो गई है। खेत: ${field.field_name} (${field.area_acres} एकड़, ${field.village_name})। दिनांक: ${d.preferred_date}। कतार क्रमांक: #${queuePos}। ${availNoteHi} अनुमानित राशि: ₹${estimatedAmount} (${units} ${unitHi}, GST ₹0 कर-मुक्त)।`;

      const bRes = db.prepare(`
        INSERT INTO bookings (
          booking_code, farmer_id, field_id, category_id, crop_id, group_id,
          source, preferred_date, estimated_units, rate_per_unit, estimated_amount,
          status, notes, voice_note_ref, hindi_confirmation, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?)
      `).run(
        bookingCode,
        farmerId,
        field.id,
        cat.id,
        d.crop_id || field.crop_id || null,
        d.group_id || null,
        d.source,
        d.preferred_date,
        units,
        cat.default_rate,
        estimatedAmount,
        d.notes || null,
        d.voice_note_ref || null,
        hindiConfirm,
        auth.userId
      );
      const bookingId = Number(bRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO booking_queue (booking_id, queue_position, original_position, status)
        VALUES (?, ?, ?, 'WAITING')
      `).run(bookingId, queuePos, queuePos);

      logAudit(db, auth.userId, "CREATE_BOOKING", "bookings", bookingId, {
        bookingCode, farmerCode: farmer.farmer_code, source: d.source, queuePos, estimatedAmount,
      });

      createNotification(
        db,
        farmer.user_id,
        null,
        `Booking Confirmed: ${bookingCode}`,
        `${cat.name} booked for ${field.field_name} on ${d.preferred_date}. Queue position #${queuePos}.`,
        hindiConfirm,
        "BOOKING",
        "bookings",
        bookingId
      );
      createNotification(
        db,
        null,
        "MANAGER",
        `New Booking ${bookingCode} (#${queuePos})`,
        `${farmer.name} requested ${cat.name} for ${field.field_name} (${field.area_acres} acres, ${field.village_name}) via ${d.source}.`,
        `नई बुकिंग ${bookingCode}: ${farmer.name} - ${cat.name_hi} (${field.village_name}), कतार #${queuePos}`,
        "BOOKING",
        "bookings",
        bookingId
      );
      createNotification(
        db,
        null,
        "OWNER",
        `New Booking: ${bookingCode}`,
        `${farmer.name} booked ${cat.name} (${field.field_name}, ${field.area_acres} ac) for ${d.preferred_date}. Est: ₹${estimatedAmount}.`,
        `नई बुकिंग ${bookingCode}: ${farmer.name} — ${cat.name_hi} (₹${estimatedAmount})`,
        "BOOKING",
        "bookings",
        bookingId
      );

      return { id: bookingId, bookingCode, queuePos, estimatedAmount, hindiConfirm, prediction };
    });

    return NextResponse.json({ booking }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Booking failed";
    if (msg.startsWith("NOTFOUND:")) {
      return NextResponse.json({ error: msg.replace("NOTFOUND:", "") }, { status: 404 });
    }
    if (msg.startsWith("DUPLICATE:")) {
      return NextResponse.json({ error: msg.replace("DUPLICATE:", "") }, { status: 409 });
    }
    if (msg.startsWith("INVALID:")) {
      return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
