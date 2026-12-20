import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  const db = getDb();
  const row = db.prepare("SELECT language FROM users WHERE id = ?").get(session.userId) as { language?: string } | undefined;
  return NextResponse.json({
    user: {
      ...session,
      language: row?.language === "hi" ? "hi" : "en",
    },
  });
}
