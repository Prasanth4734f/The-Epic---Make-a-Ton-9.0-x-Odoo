import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  const notifications = db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ? OR role_target = ? OR role_target = 'ALL'
    ORDER BY created_at DESC LIMIT 80
  `).all(auth.userId, auth.role);

  return NextResponse.json({ notifications });
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  const body = await req.json() as { id?: number; markAll?: boolean };
  const db = getDb();
  if (body.markAll) {
    db.prepare(`
      UPDATE notifications SET is_read = 1
      WHERE user_id = ? OR role_target = ? OR role_target = 'ALL'
    `).run(auth.userId, auth.role);
  } else if (body.id) {
    db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ?").run(body.id);
  }
  return NextResponse.json({ ok: true });
}
