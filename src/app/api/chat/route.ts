import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification, getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

function ensureChatTable(db: ReturnType<typeof getDb>) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_type TEXT NOT NULL CHECK (thread_type IN ('MANAGER_MECHANIC', 'MANAGER_OPERATOR')),
      sender_id INTEGER NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const thread = searchParams.get("thread") || (auth.role === "MECHANIC" ? "MANAGER_MECHANIC" : "MANAGER_OPERATOR");

  if (thread !== "MANAGER_MECHANIC" && thread !== "MANAGER_OPERATOR") {
    return NextResponse.json({ error: "Invalid thread type" }, { status: 400 });
  }
  if (auth.role === "MECHANIC" && thread !== "MANAGER_MECHANIC") {
    return NextResponse.json({ error: "Forbidden thread" }, { status: 403 });
  }
  if (auth.role === "OPERATOR" && thread !== "MANAGER_OPERATOR") {
    return NextResponse.json({ error: "Forbidden thread" }, { status: 403 });
  }

  const db = getDb();
  ensureChatTable(db);
  const messages = db
    .prepare("SELECT * FROM chat_messages WHERE thread_type = ? ORDER BY id ASC LIMIT 200")
    .all(thread);

  return NextResponse.json({ thread, messages });
}

const postSchema = z.object({
  thread_type: z.enum(["MANAGER_MECHANIC", "MANAGER_OPERATOR"]),
  message: z.string().trim().min(1, "Please enter a message").max(1000),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "MECHANIC", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid message" }, { status: 400 });
    }
    const { thread_type, message } = parsed.data;

    if (auth.role === "MECHANIC" && thread_type !== "MANAGER_MECHANIC") {
      return NextResponse.json({ error: "Mechanic can only post to MANAGER_MECHANIC" }, { status: 403 });
    }
    if (auth.role === "OPERATOR" && thread_type !== "MANAGER_OPERATOR") {
      return NextResponse.json({ error: "Operator can only post to MANAGER_OPERATOR" }, { status: 403 });
    }

    const db = getDb();
    ensureChatTable(db);

    const res = db.prepare(`
      INSERT INTO chat_messages (thread_type, sender_id, sender_name, sender_role, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(thread_type, auth.userId, auth.name, auth.role, message);

    const msgId = Number(res.lastInsertRowid);
    const targetRole =
      auth.role === "MECHANIC" || auth.role === "OPERATOR"
        ? "MANAGER"
        : thread_type === "MANAGER_MECHANIC"
          ? "MECHANIC"
          : "OPERATOR";

    createNotification(
      db,
      null,
      targetRole,
      `Chat from ${auth.name} (${auth.role})`,
      message,
      `${auth.name} का संदेश: ${message}`,
      "CHAT",
      "chat_messages",
      msgId
    );

    logAudit(db, auth.userId, "CHAT_MESSAGE", "chat_messages", msgId, { thread_type });

    return NextResponse.json({ ok: true, id: msgId }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to send message" }, { status: 500 });
  }
}
