import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustWallet, getDb, logAudit, withTransaction } from "@/lib/db";
import { hashPassword, requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim().toLowerCase();
  const db = getDb();

  let sql = `
    SELECT f.*, v.name as village_name, v.distance_km, v.bigha_to_acre_factor,
      (SELECT COUNT(*) FROM fields fl WHERE fl.farmer_id = f.id) as fields_count,
      (SELECT COALESCE(SUM(fl.area_acres), 0) FROM fields fl WHERE fl.farmer_id = f.id) as total_acres,
      (SELECT COALESCE(SUM(inv.balance_amount), 0) FROM invoices inv WHERE inv.farmer_id = f.id AND inv.status IN ('UNPAID','PARTIAL')) as outstanding_dues,
      (SELECT COUNT(*) FROM bookings b WHERE b.farmer_id = f.id) as bookings_count
    FROM farmers f
    JOIN villages v ON v.id = f.village_id
  `;
  const params: (string | number)[] = [];

  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE f.id = ?";
    params.push(auth.farmerId);
  } else if (q) {
    sql += " WHERE lower(f.name) LIKE ? OR lower(f.farmer_code) LIKE ? OR f.phone LIKE ? OR lower(v.name) LIKE ?";
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  sql += " ORDER BY f.created_at DESC";
  const farmers = db.prepare(sql).all(...params);
  return NextResponse.json({ farmers });
}

const createFarmerSchema = z.object({
  name: z.string().min(2),
  phone: z.string().min(10).max(15),
  village_id: z.coerce.number().int().positive(),
  address: z.string().optional(),
  preferred_language: z.enum(["en", "hi"]).default("en"),
  password: z.string().min(4, "PIN / Password must be at least 4 characters"),
  initial_wallet_deposit: z.coerce.number().min(0).optional().default(0),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createFarmerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid farmer details" }, { status: 400 });
    }
    const d = parsed.data;

    const created = withTransaction((db) => {
      const existing = db.prepare("SELECT id FROM farmers WHERE phone = ?").get(d.phone.trim());
      if (existing) {
        throw new Error("DUPLICATE:A farmer with this phone number already exists.");
      }

      const roleId = (db.prepare("SELECT id FROM roles WHERE code = 'FARMER'").get() as { id: number }).id;
      const email = `${d.phone.trim()}@farmer.dharti.in`;
      const uRes = db.prepare(`
        INSERT INTO users (role_id, name, email, phone, password_hash, language)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(roleId, d.name.trim(), email, d.phone.trim(), hashPassword(d.password || "Dharti@2026"), d.preferred_language);
      const userId = Number(uRes.lastInsertRowid);

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 1000) as m FROM farmers").get() as { m: number };
      const farmerCode = `FRM-${maxRow.m + 1001}`;

      const fRes = db.prepare(`
        INSERT INTO farmers (farmer_code, user_id, name, phone, village_id, address, preferred_language)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(farmerCode, userId, d.name.trim(), d.phone.trim(), d.village_id, d.address || "", d.preferred_language);

      const farmerId = Number(fRes.lastInsertRowid);
      if (d.initial_wallet_deposit && d.initial_wallet_deposit > 0) {
        adjustWallet(db, {
          ownerType: "FARMER",
          ownerId: farmerId,
          txnType: "CREDIT",
          amount: d.initial_wallet_deposit,
          description: "Initial wallet deposit collected by Manager during registration",
          createdBy: auth.userId,
        });
      }
      logAudit(db, auth.userId, "CREATE_FARMER", "farmers", farmerId, {
        farmerCode,
        phone: d.phone,
        initial_wallet_deposit: d.initial_wallet_deposit || 0,
      });
      return db.prepare(`
        SELECT f.*, v.name as village_name FROM farmers f JOIN villages v ON v.id = f.village_id WHERE f.id = ?
      `).get(farmerId);
    });

    return NextResponse.json({ farmer: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create farmer";
    if (msg.startsWith("DUPLICATE:")) {
      return NextResponse.json({ error: msg.replace("DUPLICATE:", "") }, { status: 409 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
