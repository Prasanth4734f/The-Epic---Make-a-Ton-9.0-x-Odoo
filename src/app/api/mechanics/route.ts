import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit, withTransaction } from "@/lib/db";
import { hashPassword, requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const mechanics = db.prepare("SELECT * FROM mechanics ORDER BY id DESC").all();
  return NextResponse.json({ mechanics });
}

const createMechSchema = z.object({
  name: z.string().trim().min(2, "Mechanic name is required"),
  phone: z.string().trim().min(10, "Valid mobile number required").max(15),
  email: z.string().trim().optional(),
  password: z.string().min(4, "PIN / Password must be at least 4 characters"),
  specialty: z.string().trim().optional().default("Engine & Hydraulics"),
  workshop_location: z.string().trim().optional().default("Indore Main Workshop"),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createMechSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid mechanic details" }, { status: 400 });
    }
    const d = parsed.data;

    const created = withTransaction((db) => {
      const existing = db.prepare("SELECT id FROM users WHERE phone = ?").get(d.phone);
      if (existing) throw new Error("DUPLICATE:A user with this phone number already exists.");

      const roleId = (db.prepare("SELECT id FROM roles WHERE code = 'MECHANIC'").get() as { id: number }).id;
      const loginEmail = d.email?.trim() ? d.email.trim().toLowerCase() : `${d.phone}@mechanic.dharti.in`;
      const existingEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(loginEmail);
      if (existingEmail) throw new Error("DUPLICATE:A user with this email already exists.");

      db.prepare(`
        INSERT INTO users (role_id, name, email, phone, password_hash, language)
        VALUES (?, ?, ?, ?, ?, 'en')
      `).run(roleId, d.name, loginEmail, d.phone, hashPassword(d.password));

      const mRes = db.prepare(`
        INSERT INTO mechanics (name, phone, specialty, workshop_location, is_active)
        VALUES (?, ?, ?, ?, 1)
      `).run(d.name, d.phone, d.specialty, d.workshop_location);

      const mechId = Number(mRes.lastInsertRowid);
      logAudit(db, auth.userId, "CREATE_MECHANIC", "mechanics", mechId, { phone: d.phone, email: loginEmail });
      return {
        ...(db.prepare("SELECT * FROM mechanics WHERE id = ?").get(mechId) as Record<string, unknown>),
        email: loginEmail,
      };
    });

    return NextResponse.json({ mechanic: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create mechanic";
    if (msg.startsWith("DUPLICATE:")) return NextResponse.json({ error: msg.replace("DUPLICATE:", "") }, { status: 409 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
