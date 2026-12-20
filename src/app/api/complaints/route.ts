import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT c.*, f.name as farmer_name, f.farmer_code, f.phone as farmer_phone, v.name as village_name
    FROM complaints c
    JOIN farmers f ON f.id = c.farmer_id
    JOIN villages v ON v.id = f.village_id
  `;
  const params: number[] = [];
  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE c.farmer_id = ?";
    params.push(auth.farmerId);
  }
  sql += " ORDER BY c.created_at DESC";
  return NextResponse.json({ complaints: db.prepare(sql).all(...params) });
}

const complaintSchema = z.object({
  subject: z.string().trim().min(1, "Please enter a subject"),
  description: z.string().trim().min(1, "Please enter a description"),
  booking_id: z.coerce.number().int().positive().optional().nullable(),
  job_id: z.coerce.number().int().positive().optional().nullable(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["FARMER", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  const body = await req.json();
  const parsed = complaintSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid query" }, { status: 400 });
  }
  const d = parsed.data;
  const farmerId = auth.farmerId || Number(body.farmer_id);
  if (!farmerId) return NextResponse.json({ error: "Farmer required" }, { status: 400 });

  const db = getDb();
  const farmer = db.prepare("SELECT name, farmer_code FROM farmers WHERE id = ?").get(farmerId) as { name: string; farmer_code: string } | undefined;
  const res = db.prepare(`
    INSERT INTO complaints (farmer_id, booking_id, job_id, subject, description)
    VALUES (?, ?, ?, ?, ?)
  `).run(farmerId, d.booking_id || null, d.job_id || null, d.subject.trim(), d.description.trim());

  createNotification(
    db, null, "MANAGER",
    `New Farmer Query: ${d.subject.trim()}`,
    `${farmer?.name || "Farmer"} (${farmer?.farmer_code || ""}): ${d.description.trim()}`,
    `नया किसान प्रश्न (${farmer?.name || "किसान"}): ${d.subject.trim()}`,
    "QUERY", "complaints", Number(res.lastInsertRowid)
  );
  logAudit(db, auth.userId, "CREATE_QUERY", "complaints", Number(res.lastInsertRowid), d);
  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) }, { status: 201 });
}

const resolveSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(["OPEN", "IN_REVIEW", "RESOLVED"]),
  resolution_notes: z.string().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  const body = await req.json();
  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid resolution data" }, { status: 400 });
  }
  const { id, status, resolution_notes } = parsed.data;

  const db = getDb();
  const existing = db.prepare(`
    SELECT c.id, c.subject, c.farmer_id, f.user_id as farmer_user_id
    FROM complaints c
    JOIN farmers f ON f.id = c.farmer_id
    WHERE c.id = ?
  `).get(id) as { id: number; subject: string; farmer_id: number; farmer_user_id: number | null } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Query not found" }, { status: 404 });
  }

  db.prepare("UPDATE complaints SET status = ?, resolution_notes = ? WHERE id = ?")
    .run(status, resolution_notes?.trim() || null, id);

  createNotification(
    db,
    existing.farmer_user_id,
    null,
    status === "RESOLVED" ? `Query Resolved: ${existing.subject}` : `Query Updated (${status}): ${existing.subject}`,
    resolution_notes?.trim() || `Your query status is now ${status}.`,
    status === "RESOLVED"
      ? `आपके प्रश्न "${existing.subject}" का समाधान हो गया है: ${resolution_notes?.trim() || "प्रबंधक द्वारा हल किया गया।"}`
      : `आपके प्रश्न "${existing.subject}" की स्थिति: ${status}`,
    "QUERY",
    "complaints",
    id
  );

  logAudit(db, auth.userId, "RESOLVE_QUERY", "complaints", id, { status, resolution_notes });
  return NextResponse.json({ ok: true });
}
