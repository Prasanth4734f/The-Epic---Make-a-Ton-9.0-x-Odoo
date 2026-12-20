import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, logAudit, withTransaction } from "@/lib/db";
import { hashPassword, setSessionCookie, signSession } from "@/lib/auth";

const registerSchema = z.object({
  name: z.string().min(2),
  phone: z.string().min(10).max(15),
  email: z.string().email().optional().or(z.literal("")),
  password: z.string().min(6),
  village_id: z.coerce.number().int().positive(),
  address: z.string().optional(),
  preferred_language: z.enum(["en", "hi"]).default("en"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
    }
    const data = parsed.data;
    const email = data.email && data.email.trim() ? data.email.trim().toLowerCase() : `${data.phone}@farmer.dharti.in`;

    const result = withTransaction((db) => {
      const existing = db.prepare("SELECT id FROM users WHERE email = ? OR phone = ?").get(email, data.phone);
      if (existing) {
        throw new Error("DUPLICATE:Phone number or email is already registered.");
      }

      const roleId = (db.prepare("SELECT id FROM roles WHERE code = 'FARMER'").get() as { id: number }).id;
      const uRes = db.prepare(`
        INSERT INTO users (role_id, name, email, phone, password_hash, language)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(roleId, data.name.trim(), email, data.phone.trim(), hashPassword(data.password), data.preferred_language);
      const userId = Number(uRes.lastInsertRowid);

      const countRow = db.prepare("SELECT COALESCE(MAX(id), 1000) as m FROM farmers").get() as { m: number };
      const farmerCode = `FRM-${countRow.m + 1001}`;

      const fRes = db.prepare(`
        INSERT INTO farmers (farmer_code, user_id, name, phone, village_id, address, preferred_language)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(farmerCode, userId, data.name.trim(), data.phone.trim(), data.village_id, data.address ?? "", data.preferred_language);
      const farmerId = Number(fRes.lastInsertRowid);

      logAudit(db, userId, "REGISTER_FARMER", "farmers", farmerId, { farmerCode, phone: data.phone });
      createNotification(
        db,
        userId,
        null,
        "Welcome to DHARTI",
        `Your farmer ID is ${farmerCode}. You can now save fields and book equipment.`,
        `धरती में आपका स्वागत है! आपका किसान आईडी ${farmerCode} है। अब आप खेत जोड़कर मशीन बुक कर सकते हैं।`,
        "FARMER",
        "farmers",
        farmerId
      );
      createNotification(
        db,
        null,
        "MANAGER",
        "New Farmer Registered",
        `${data.name} (${farmerCode}) registered via self-service portal.`,
        `नया किसान पंजीकृत: ${data.name} (${farmerCode})`,
        "FARMER",
        "farmers",
        farmerId
      );

      return { userId, farmerId, farmerCode, email };
    });

    const token = signSession({
      userId: result.userId,
      email: result.email,
      name: data.name.trim(),
      role: "FARMER",
      farmerId: result.farmerId,
      language: data.preferred_language,
    });

    const res = NextResponse.json({
      user: {
        userId: result.userId,
        email: result.email,
        name: data.name.trim(),
        role: "FARMER",
        farmerId: result.farmerId,
        farmerCode: result.farmerCode,
        language: data.preferred_language,
      },
    }, { status: 201 });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Registration failed";
    if (msg.startsWith("DUPLICATE:")) {
      return NextResponse.json({ error: msg.replace("DUPLICATE:", "") }, { status: 409 });
    }
    console.error("Register farmer error:", err);
    return NextResponse.json({ error: "Registration failed." }, { status: 500 });
  }
}
