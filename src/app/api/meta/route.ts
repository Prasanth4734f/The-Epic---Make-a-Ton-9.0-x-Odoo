import { NextResponse } from "next/server";
import { getDb, logAudit } from "@/lib/db";
import { getSession, requireRole } from "@/lib/auth";

export async function GET() {
  try {
    const db = getDb();
    const session = await getSession();

    const villages = db.prepare("SELECT * FROM villages ORDER BY name").all();
    const crops = db.prepare("SELECT * FROM crops ORDER BY id").all();
    const categories = db.prepare("SELECT * FROM equipment_categories ORDER BY id").all();
    const mechanics = db.prepare("SELECT * FROM mechanics WHERE is_active = 1 ORDER BY name").all();
    const settingsRows = db.prepare("SELECT key, value FROM system_settings").all() as { key: string; value: string }[];
    const settings: Record<string, string> = {};
    settingsRows.forEach((r) => {
      settings[r.key] = r.value;
    });

    let unreadNotifications = 0;
    if (session) {
      const row = db.prepare(`
        SELECT COUNT(*) as c FROM notifications
        WHERE is_read = 0 AND (user_id = ? OR role_target = ? OR role_target = 'ALL')
      `).get(session.userId, session.role) as { c: number };
      unreadNotifications = row.c;
    }

    return NextResponse.json({
      villages,
      crops,
      categories,
      mechanics,
      settings,
      unreadNotifications,
    });
  } catch (err) {
    console.error("Meta error:", err);
    return NextResponse.json({ error: "Failed to load metadata" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json() as Record<string, string | number | boolean>;
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);
    for (const [k, v] of Object.entries(body)) {
      stmt.run(k, String(v));
    }
    logAudit(db, auth.userId, "UPDATE_SETTINGS", "system_settings", "global", body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update settings error:", err);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}
