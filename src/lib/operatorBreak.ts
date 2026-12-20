import type { DatabaseSync } from "node:sqlite";
import { createNotification, logAudit } from "@/lib/db";

export interface OperatorBreakRow {
  id: number;
  operator_id: number;
  break_date: string;
  previous_status: string;
  started_at: string;
  ends_at: string;
  ended_early_at: string | null;
  reason: string | null;
  status: "ACTIVE" | "ENDED";
}

const LUNCH_DURATION_MS = 60 * 60 * 1000; // 1 hour

export function ensureOperatorBreakTable(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS operator_breaks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      break_date TEXT NOT NULL,
      previous_status TEXT NOT NULL DEFAULT 'AVAILABLE',
      started_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      ended_early_at TEXT,
      reason TEXT DEFAULT 'Lunch Break (1 hr)',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (operator_id) REFERENCES operators(id)
    );
    CREATE INDEX IF NOT EXISTS idx_operator_breaks_op_date ON operator_breaks(operator_id, break_date);
  `);
}

function localDateStr(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatTimeShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

/**
 * Automatically ends any active lunch break whose ends_at has passed
 * and restores the operator's previous status.
 */
export function syncExpiredOperatorBreaks(db: DatabaseSync): number {
  ensureOperatorBreakTable(db);
  const nowIso = new Date().toISOString();
  const expired = db.prepare(`
    SELECT b.*, o.user_id, o.name as operator_name, o.operator_code
    FROM operator_breaks b
    JOIN operators o ON o.id = b.operator_id
    WHERE b.status = 'ACTIVE' AND b.ends_at <= ?
  `).all(nowIso) as unknown as Array<OperatorBreakRow & { user_id: number | null; operator_name: string; operator_code: string }>;

  for (const row of expired) {
    const restore = ["AVAILABLE", "ON_JOB", "LEAVE", "INACTIVE"].includes(row.previous_status)
      ? row.previous_status
      : "AVAILABLE";
    db.prepare("UPDATE operator_breaks SET status = 'ENDED' WHERE id = ?").run(row.id);
    db.prepare("UPDATE operators SET status = ? WHERE id = ?").run(restore, row.operator_id);
    createNotification(
      db,
      row.user_id,
      null,
      "Lunch Break Ended — Back Online",
      `Your 1-hour lunch break has ended. Your status is restored to ${restore}.`,
      `आपका 1 घंटे का लंच ब्रेक समाप्त हो गया है। अब आप फिर से ${restore} हैं।`,
      "OPERATIONS",
      "operator_breaks",
      row.id
    );
  }
  return expired.length;
}

export function getOperatorBreakState(db: DatabaseSync, operatorId: number) {
  syncExpiredOperatorBreaks(db);
  const today = localDateStr();
  const activeBreak = (db.prepare(`
    SELECT * FROM operator_breaks
    WHERE operator_id = ? AND status = 'ACTIVE'
    ORDER BY id DESC LIMIT 1
  `).get(operatorId) as OperatorBreakRow | undefined) || null;

  const todayRow = db.prepare(`
    SELECT COUNT(*) as c FROM operator_breaks
    WHERE operator_id = ? AND break_date = ?
  `).get(operatorId, today) as { c: number };

  const op = db.prepare("SELECT status, name, operator_code FROM operators WHERE id = ?").get(operatorId) as
    | { status: string; name: string; operator_code: string }
    | undefined;

  return {
    activeBreak,
    todayBreakUsed: todayRow.c > 0,
    operatorStatus: op?.status || "AVAILABLE",
    minsRemaining: activeBreak
      ? Math.max(0, Math.ceil((new Date(activeBreak.ends_at).getTime() - Date.now()) / 60000))
      : 0,
  };
}

export function startOperatorLunchBreak(db: DatabaseSync, operatorId: number, actorUserId: number | null) {
  syncExpiredOperatorBreaks(db);
  const today = localDateStr();

  const op = db.prepare("SELECT id, name, operator_code, status, user_id FROM operators WHERE id = ?").get(operatorId) as
    | { id: number; name: string; operator_code: string; status: string; user_id: number | null }
    | undefined;
  if (!op) {
    throw new Error("NOT_FOUND:Operator not found");
  }

  const existingActive = db.prepare(`
    SELECT * FROM operator_breaks WHERE operator_id = ? AND status = 'ACTIVE' LIMIT 1
  `).get(operatorId) as OperatorBreakRow | undefined;
  if (existingActive) {
    throw new Error(`CONFLICT:Already on lunch break until ${formatTimeShort(existingActive.ends_at)}`);
  }

  const usedToday = db.prepare(`
    SELECT COUNT(*) as c FROM operator_breaks WHERE operator_id = ? AND break_date = ?
  `).get(operatorId, today) as { c: number };
  if (usedToday.c > 0) {
    throw new Error("CONFLICT:You have already used your 1-hour lunch break for today.");
  }

  const startedAt = new Date();
  const endsAt = new Date(startedAt.getTime() + LUNCH_DURATION_MS);
  const prevStatus = op.status === "LEAVE" ? "AVAILABLE" : op.status;

  const res = db.prepare(`
    INSERT INTO operator_breaks (operator_id, break_date, previous_status, started_at, ends_at, reason, status)
    VALUES (?, ?, ?, ?, ?, 'Lunch Break (1 hr)', 'ACTIVE')
  `).run(operatorId, today, prevStatus, startedAt.toISOString(), endsAt.toISOString());
  const breakId = Number(res.lastInsertRowid);

  // Set status to LEAVE so operator is immediately hidden from all availability views & allocations
  db.prepare("UPDATE operators SET status = 'LEAVE' WHERE id = ?").run(operatorId);

  const endLabel = formatTimeShort(endsAt.toISOString());
  createNotification(
    db,
    null,
    "MANAGER",
    `Lunch Break (Offline): ${op.name} (${op.operator_code})`,
    `${op.name} took a 1-hour lunch break and is OFFLINE until ${endLabel}. Do not assign jobs during this hour.`,
    `${op.name} (${op.operator_code}) ने 1 घंटे का लंच ब्रेक लिया है और ${endLabel} तक ऑफ़लाइन हैं।`,
    "OPERATIONS",
    "operator_breaks",
    breakId
  );

  logAudit(db, actorUserId, "START_LUNCH_BREAK", "operator_breaks", breakId, {
    operator: op.name,
    operator_code: op.operator_code,
    previous_status: prevStatus,
    started_at: startedAt.toISOString(),
    ends_at: endsAt.toISOString(),
  });

  return getOperatorBreakState(db, operatorId);
}

export function endOperatorLunchBreak(db: DatabaseSync, operatorId: number, actorUserId: number | null) {
  syncExpiredOperatorBreaks(db);
  const op = db.prepare("SELECT id, name, operator_code, status FROM operators WHERE id = ?").get(operatorId) as
    | { id: number; name: string; operator_code: string; status: string }
    | undefined;
  if (!op) throw new Error("NOT_FOUND:Operator not found");

  const active = db.prepare(`
    SELECT * FROM operator_breaks WHERE operator_id = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1
  `).get(operatorId) as OperatorBreakRow | undefined;
  if (!active) {
    return getOperatorBreakState(db, operatorId);
  }

  const restore = ["AVAILABLE", "ON_JOB", "LEAVE", "INACTIVE"].includes(active.previous_status)
    ? active.previous_status
    : "AVAILABLE";
  const nowIso = new Date().toISOString();

  db.prepare("UPDATE operator_breaks SET status = 'ENDED', ended_early_at = ? WHERE id = ?").run(nowIso, active.id);
  db.prepare("UPDATE operators SET status = ? WHERE id = ?").run(restore, operatorId);

  createNotification(
    db,
    null,
    "MANAGER",
    `Back Online: ${op.name} (${op.operator_code})`,
    `${op.name} ended their lunch break early and is now back online (${restore}).`,
    `${op.name} (${op.operator_code}) लंच ब्रेक समाप्त करके वापस ऑनलाइन (${restore}) आ गए हैं।`,
    "OPERATIONS",
    "operator_breaks",
    active.id
  );

  logAudit(db, actorUserId, "END_LUNCH_BREAK", "operator_breaks", active.id, {
    operator: op.name,
    restored_status: restore,
  });

  return getOperatorBreakState(db, operatorId);
}
