import { NextResponse } from "next/server";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { createNotification, getDb, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

function ensureLeaveColumns(db: DatabaseSync) {
  const cols = new Set(
    (db.prepare("PRAGMA table_info(operator_leaves)").all() as Array<{ name: string }>).map((c) => c.name)
  );
  const addCol = (name: string, def: string) => {
    if (!cols.has(name)) {
      try {
        db.exec(`ALTER TABLE operator_leaves ADD COLUMN ${name} ${def}`);
      } catch {
        // Ignore if already added concurrently
      }
    }
  };
  addCol("leave_code", "TEXT");
  addCol("start_date", "TEXT");
  addCol("start_time", "TEXT DEFAULT '08:00'");
  addCol("end_date", "TEXT");
  addCol("end_time", "TEXT DEFAULT '18:00'");
  addCol("manager_note", "TEXT");
}

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const dateFilter = searchParams.get("date");
  const db = getDb();
  ensureLeaveColumns(db);

  let sql = `
    SELECT l.*,
           COALESCE(l.leave_code, 'LV-' || (1000 + l.id)) as leave_code,
           COALESCE(l.start_date, l.leave_date) as start_date,
           COALESCE(l.start_time, '08:00') as start_time,
           COALESCE(l.end_date, l.leave_date) as end_date,
           COALESCE(l.end_time, '18:00') as end_time,
           o.operator_code, o.name as operator_name, o.phone as operator_phone,
           j.job_code, j.booking_id, j.status as job_status,
           u.name as decided_by_name
    FROM operator_leaves l
    JOIN operators o ON o.id = l.operator_id
    LEFT JOIN job_executions j ON j.id = l.job_id
    LEFT JOIN users u ON u.id = l.decided_by
  `;
  const conds: string[] = [];
  const params: (string | number)[] = [];

  if (auth.role === "OPERATOR" && auth.operatorId) {
    conds.push("l.operator_id = ?");
    params.push(auth.operatorId);
  }
  if (dateFilter) {
    conds.push("(l.leave_date = ? OR l.start_date = ?)");
    params.push(dateFilter, dateFilter);
  }
  if (conds.length > 0) sql += " WHERE " + conds.join(" AND ");
  sql += " ORDER BY CASE l.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END, l.created_at DESC";

  const leaves = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const summary = {
    total: leaves.length,
    pending: leaves.filter((l) => l.status === "PENDING").length,
    approved: leaves.filter((l) => l.status === "APPROVED").length,
    rejected: leaves.filter((l) => l.status === "REJECTED").length,
  };
  return NextResponse.json({ leaves, summary });
}

const leaveSchema = z.object({
  action: z.enum(["REQUEST", "APPROVE", "REJECT", "CANCEL", "MANAGER_ADD"]).default("REQUEST"),
  leave_id: z.coerce.number().int().positive().optional(),
  operator_id: z.coerce.number().int().positive().optional(),
  leave_date: z.string().min(8).optional(),
  start_date: z.string().min(8).optional(),
  start_time: z.string().optional(),
  end_date: z.string().min(8).optional(),
  end_time: z.string().optional(),
  reason: z.string().min(2).optional(),
  manager_note: z.string().optional(),
  leave_type: z.enum(["PLANNED", "SUDDEN", "FARM_WORK", "PERSONAL", "SICK", "EMERGENCY"]).optional(),
  job_id: z.coerce.number().int().positive().optional().nullable(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = leaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid leave request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      ensureLeaveColumns(db);

      if (d.action === "APPROVE" || d.action === "REJECT" || d.action === "CANCEL") {
        if (!d.leave_id) throw new Error("INVALID:leave_id is required");
        const leave = db.prepare(`
          SELECT l.*, o.name as operator_name, o.user_id as operator_user_id
          FROM operator_leaves l JOIN operators o ON o.id = l.operator_id
          WHERE l.id = ?
        `).get(d.leave_id) as {
          id: number; operator_id: number; operator_name: string; operator_user_id: number | null;
          leave_date: string; leave_type: string; job_id: number | null;
        } | undefined;
        if (!leave) throw new Error("NOTFOUND:Leave record not found");

        if (d.action === "CANCEL") {
          if (auth.role === "OPERATOR" && auth.operatorId !== leave.operator_id) {
            throw new Error("FORBIDDEN:Cannot cancel another operator's leave");
          }
          db.prepare("UPDATE operator_leaves SET status = 'CANCELLED', decided_by = ?, decided_at = datetime('now') WHERE id = ?")
            .run(auth.userId, d.leave_id);
          return { id: d.leave_id, status: "CANCELLED" };
        }

        if (auth.role !== "MANAGER" && auth.role !== "OWNER") {
          throw new Error("FORBIDDEN:Only Manager can approve or reject leave");
        }
        const newStatus = d.action === "APPROVE" ? "APPROVED" : "REJECTED";
        db.prepare("UPDATE operator_leaves SET status = ?, manager_note = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?")
          .run(newStatus, d.manager_note || null, auth.userId, d.leave_id);

        if (d.action === "APPROVE" && leave.job_id) {
          const job = db.prepare("SELECT id, booking_id, equipment_id, job_code FROM job_executions WHERE id = ?").get(leave.job_id) as {
            id: number; booking_id: number; equipment_id: number; job_code: string;
          } | undefined;
          if (job) {
            db.prepare("UPDATE operator_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
            db.prepare("UPDATE machine_allocations SET status = 'RELEASED' WHERE booking_id = ? AND status = 'ACTIVE'").run(job.booking_id);
            db.prepare("UPDATE operators SET status = 'AVAILABLE' WHERE id = ?").run(leave.operator_id);
            db.prepare("UPDATE equipment SET status = 'AVAILABLE' WHERE id = ?").run(job.equipment_id);
            db.prepare("UPDATE bookings SET status = 'QUEUED', notes = COALESCE(notes || ' ', '') || ? WHERE id = ?")
              .run(`[SUDDEN LEAVE: ${leave.operator_name}]`, job.booking_id);
            db.prepare("UPDATE booking_queue SET status = 'WAITING' WHERE booking_id = ?").run(job.booking_id);
            db.prepare("UPDATE job_executions SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(job.id);
          }
        }

        createNotification(
          db, leave.operator_user_id, null,
          `Leave ${newStatus}: ${leave.leave_date}`,
          `Your ${leave.leave_type} leave for ${leave.leave_date} was ${newStatus} by ${auth.name}.`,
          `आपका ${leave.leave_date} का अवकाश ${newStatus === "APPROVED" ? "स्वीकृत" : "अस्वीकृत"} किया गया है।`,
          "LEAVE", "operator_leaves", d.leave_id
        );
        logAudit(db, auth.userId, `LEAVE_${newStatus}`, "operator_leaves", d.leave_id, { operator: leave.operator_name, leave_date: leave.leave_date });
        return { id: d.leave_id, status: newStatus };
      }

      // REQUEST or MANAGER_ADD
      const targetOpId = auth.role === "OPERATOR" ? auth.operatorId : d.operator_id;
      if (!targetOpId) throw new Error("INVALID:Operator is required");

      const startDate = d.start_date || d.leave_date;
      if (!startDate || !d.reason) throw new Error("INVALID:Leave date and reason are required");
      const endDate = d.end_date || startDate;
      const startTime = d.start_time || "08:00";
      const endTime = d.end_time || "18:00";
      if (`${endDate} ${endTime}` <= `${startDate} ${startTime}`) {
        throw new Error("INVALID:End date & time must be after start date & time.");
      }

      const op = db.prepare("SELECT id, name, operator_code, user_id FROM operators WHERE id = ?").get(targetOpId) as {
        id: number; name: string; operator_code: string; user_id: number | null;
      } | undefined;
      if (!op) throw new Error("NOTFOUND:Operator not found");

      const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM operator_leaves").get() as { m: number };
      const leaveCode = `LV-${1001 + maxRow.m}`;
      const status = d.action === "MANAGER_ADD" && (auth.role === "MANAGER" || auth.role === "OWNER") ? "APPROVED" : "PENDING";
      const leaveType = d.leave_type || "PERSONAL";

      const res = db.prepare(`
        INSERT INTO operator_leaves (
          operator_id, leave_date, start_date, start_time, end_date, end_time,
          leave_code, leave_type, reason, status, job_id, decided_by, decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        targetOpId,
        startDate,
        startDate,
        startTime,
        endDate,
        endTime,
        leaveCode,
        leaveType,
        d.reason.trim(),
        status,
        d.job_id || null,
        status === "APPROVED" ? auth.userId : null,
        status === "APPROVED" ? new Date().toISOString() : null
      );
      const id = Number(res.lastInsertRowid);

      createNotification(
        db, null, "MANAGER",
        `Leave Request ${leaveCode}: ${op.name} (${op.operator_code})`,
        `${op.name} requested ${leaveType.replace("_", " ")} leave (${startDate} ${startTime} → ${endDate} ${endTime}). Reason: ${d.reason}`,
        `${op.name} (${op.operator_code}) ने ${startDate} ${startTime} से ${endDate} ${endTime} तक अवकाश मांगा है। कारण: ${d.reason}`,
        "LEAVE", "operator_leaves", id
      );
      logAudit(db, auth.userId, "LEAVE_REQUEST", "operator_leaves", id, { leaveCode, operator: op.name, startDate, endDate, leaveType, status });

      return { id, leave_code: leaveCode, status };
    });

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.slice(10) }, { status: 403 });
    if (msg.startsWith("NOTFOUND:")) return NextResponse.json({ error: msg.slice(9) }, { status: 404 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.slice(8) }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  return POST(req);
}
