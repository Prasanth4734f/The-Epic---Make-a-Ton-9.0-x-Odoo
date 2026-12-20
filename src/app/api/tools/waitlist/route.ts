import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const waitlistSchema = z.object({
  tool_type: z.enum(["BATTERY_SPRAYER", "WATER_PUMP", "POWER_WEEDER", "BRUSH_CUTTER", "OTHER"]),
});

export async function POST(req: Request) {
  const auth = await requireRole(["FARMER", "MANAGER", "OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = waitlistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid tool type" }, { status: 400 });
    }
    const farmerId = auth.farmerId;
    if (!farmerId) {
      return NextResponse.json({ error: "Farmer account required" }, { status: 400 });
    }

    const db = getDb();
    const existing = db.prepare(`
      SELECT id FROM tool_waitlist WHERE tool_type = ? AND farmer_id = ? AND status = 'WAITING'
    `).get(parsed.data.tool_type, farmerId) as { id: number } | undefined;

    if (existing) {
      return NextResponse.json({ error: "You are already on the waiting list for this tool type." }, { status: 409 });
    }

    const res = db.prepare(`
      INSERT INTO tool_waitlist (tool_type, farmer_id, status) VALUES (?, ?, 'WAITING')
    `).run(parsed.data.tool_type, farmerId);

    createNotification(
      db,
      null,
      "MANAGER",
      `Tool Waitlist Request: ${parsed.data.tool_type}`,
      `Farmer #${farmerId} joined the waiting list for ${parsed.data.tool_type}.`,
      `किसान #${farmerId} ने ${parsed.data.tool_type} की प्रतीक्षा सूची में नाम दर्ज कराया है।`,
      "TOOL",
      "tool_waitlist",
      Number(res.lastInsertRowid)
    );
    logAudit(db, auth.userId, "JOIN_TOOL_WAITLIST", "tool_waitlist", Number(res.lastInsertRowid), { tool_type: parsed.data.tool_type });

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed" }, { status: 500 });
  }
}
