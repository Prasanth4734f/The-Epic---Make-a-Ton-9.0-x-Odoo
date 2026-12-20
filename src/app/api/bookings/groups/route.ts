import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const groups = db.prepare(`
    SELECT bg.*, v.name as village_name,
      (SELECT COUNT(*) FROM bookings b WHERE b.group_id = bg.id) as bookings_count,
      (SELECT COALESCE(SUM(fl.area_acres), 0) FROM bookings b JOIN fields fl ON fl.id = b.field_id WHERE b.group_id = bg.id) as total_acres
    FROM booking_groups bg
    JOIN villages v ON v.id = bg.village_id
    ORDER BY bg.created_at DESC
  `).all();
  return NextResponse.json({ groups });
}

const groupSchema = z.object({
  title: z.string().min(3),
  village_id: z.coerce.number().int().positive(),
  sarpanch_name: z.string().optional(),
  sarpanch_phone: z.string().optional(),
  discount_pct: z.coerce.number().min(0).max(25).default(5),
  target_date: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = groupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid group details" }, { status: 400 });
    }
    const d = parsed.data;
    const db = getDb();
    const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM booking_groups").get() as { m: number };
    const code = `GRP-${maxRow.m + 101}`;

    const res = db.prepare(`
      INSERT INTO booking_groups (group_code, title, village_id, sarpanch_name, sarpanch_phone, discount_pct, target_date, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(code, d.title.trim(), d.village_id, d.sarpanch_name || null, d.sarpanch_phone || null, d.discount_pct, d.target_date || null, auth.userId);

    const id = Number(res.lastInsertRowid);
    logAudit(db, auth.userId, "CREATE_BOOKING_GROUP", "booking_groups", id, { code, title: d.title, discount_pct: d.discount_pct });
    return NextResponse.json({ id, group_code: code }, { status: 201 });
  } catch (err) {
    console.error("Create group error:", err);
    return NextResponse.json({ error: "Failed to create booking group" }, { status: 500 });
  }
}
