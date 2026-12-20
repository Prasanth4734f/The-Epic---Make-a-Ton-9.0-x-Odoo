import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import {
  endOperatorLunchBreak,
  getOperatorBreakState,
  startOperatorLunchBreak,
} from "@/lib/operatorBreak";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const queryOpId = searchParams.get("operator_id");
  const operatorId = auth.role === "OPERATOR" ? auth.operatorId : (queryOpId ? Number(queryOpId) : null);

  if (!operatorId) {
    return NextResponse.json({ activeBreak: null, todayBreakUsed: false, operatorStatus: null, minsRemaining: 0 });
  }

  const db = getDb();
  const state = getOperatorBreakState(db, operatorId);
  return NextResponse.json(state);
}

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = (await req.json()) as { action?: "START" | "END"; operator_id?: number };
    const operatorId = auth.role === "OPERATOR" ? auth.operatorId : Number(body.operator_id || 0);
    if (!operatorId) {
      return NextResponse.json({ error: "Operator ID is required" }, { status: 400 });
    }

    const db = getDb();
    const action = body.action === "END" ? "END" : "START";
    const state =
      action === "START"
        ? startOperatorLunchBreak(db, operatorId, auth.userId)
        : endOperatorLunchBreak(db, operatorId, auth.userId);

    return NextResponse.json({ ok: true, ...state });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update lunch break";
    if (msg.startsWith("NOT_FOUND:")) {
      return NextResponse.json({ error: msg.replace("NOT_FOUND:", "") }, { status: 404 });
    }
    if (msg.startsWith("CONFLICT:")) {
      return NextResponse.json({ error: msg.replace("CONFLICT:", "") }, { status: 409 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
