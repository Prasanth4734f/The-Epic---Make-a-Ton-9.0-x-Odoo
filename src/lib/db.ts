import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./auth";
import { INDORE_VILLAGES, PRICING } from "./constants";
import { pushSyncEvents, pushSyncEventsAwait, type SyncEventPayload } from "./supabase";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "dharti.db");

let rawDb: DatabaseSync | null = null;
let cachedDb: DatabaseSync | null = null;
let activeTxBuffer: SyncEventPayload[] | null = null;

const MUTATION_RE = /^\s*(INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-zA-Z0-9_]+)/i;

function captureMutationEvent(
  db: DatabaseSync,
  sql: string,
  params: unknown[],
  result: { changes: number | bigint; lastInsertRowid: number | bigint }
): SyncEventPayload | null {
  if (Number(result.changes) === 0) return null;
  const match = MUTATION_RE.exec(sql);
  if (!match) return null;

  const op = match[1].toUpperCase();
  const table = match[2];
  const action: SyncEventPayload["action"] = op.startsWith("INSERT")
    ? "INSERT"
    : op.startsWith("UPDATE")
      ? "UPDATE"
      : "DELETE";

  let recordId: string | null = null;
  let payload: Record<string, unknown> = {
    changes: Number(result.changes),
    params: params.map((p) => (typeof p === "bigint" ? Number(p) : p)),
  };

  try {
    if (action === "INSERT" && result.lastInsertRowid) {
      const rowId = Number(result.lastInsertRowid);
      recordId = String(rowId);
      const row = db.prepare(`SELECT * FROM ${table} WHERE rowid = ?`).get(rowId) as Record<string, unknown> | undefined;
      if (row) {
        if (row.id != null) recordId = String(row.id);
        payload = row;
      }
    } else if (action === "UPDATE") {
      const whereIdMatch = /WHERE\s+id\s*=\s*\?/i.exec(sql);
      if (whereIdMatch && params.length > 0) {
        const beforeWhere = sql.slice(0, whereIdMatch.index);
        const paramIdx = (beforeWhere.match(/\?/g) || []).length;
        const candidateId = params[paramIdx];
        if (candidateId != null) {
          recordId = String(candidateId);
          const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(candidateId as string | number) as Record<string, unknown> | undefined;
          if (row) payload = row;
        }
      }
      if (!recordId) {
        recordId = `update-${Date.now()}`;
      }
    } else if (action === "DELETE") {
      const whereIdMatch = /WHERE\s+id\s*=\s*\?/i.exec(sql);
      if (whereIdMatch && params.length > 0) {
        const candidateId = params[0];
        if (candidateId != null) recordId = String(candidateId);
      }
    }
  } catch {
    // Fallback to raw params payload if row lookup fails
  }

  return {
    entity_table: table,
    action,
    record_id: recordId,
    payload,
  };
}

function wrapDbForSync(db: DatabaseSync): DatabaseSync {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (sql: string) => {
          const stmt = target.prepare(sql);
          const isMutation = MUTATION_RE.test(sql);
          if (!isMutation) return stmt;

          return new Proxy(stmt, {
            get(stmtTarget, stmtProp, stmtReceiver) {
              if (stmtProp === "run") {
                return (...params: unknown[]) => {
                  const res = stmtTarget.run(...(params as Parameters<typeof stmtTarget.run>));
                  const evt = captureMutationEvent(target, sql, params, res);
                  if (evt) {
                    if (activeTxBuffer) {
                      activeTxBuffer.push(evt);
                    } else {
                      pushSyncEvents([evt]);
                    }
                  }
                  return res;
                };
              }
              const val = Reflect.get(stmtTarget, stmtProp, stmtReceiver);
              return typeof val === "function" ? val.bind(stmtTarget) : val;
            },
          });
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export function getDb(): DatabaseSync {
  if (cachedDb) return cachedDb;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  initializeSchema(db);
  seedMasterCatalog(db);

  rawDb = db;
  cachedDb = wrapDbForSync(db);
  return cachedDb;
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  const prevBuffer = activeTxBuffer;
  const txEvents: SyncEventPayload[] = [];
  activeTxBuffer = txEvents;

  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    activeTxBuffer = prevBuffer;
    if (prevBuffer) {
      prevBuffer.push(...txEvents);
    } else if (txEvents.length > 0) {
      pushSyncEvents(txEvents);
    }
    return result;
  } catch (err) {
    activeTxBuffer = prevBuffer;
    db.exec("ROLLBACK");
    throw err;
  }
}

export async function syncAllTablesToSupabase(): Promise<{ synced: number }> {
  getDb();
  if (!rawDb) return { synced: 0 };

  const tables = [
    "farmers",
    "fields",
    "equipment",
    "operators",
    "bookings",
    "booking_queue",
    "job_executions",
    "diesel_records",
    "tool_inventory",
    "tool_rentals",
    "invoices",
    "payments",
    "breakdowns",
    "maintenance_records",
    "rainfall_records",
    "complaints",
    "notifications",
  ];

  const events: SyncEventPayload[] = [];
  for (const table of tables) {
    const rows = rawDb.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    for (const row of rows) {
      events.push({
        entity_table: table,
        action: "UPSERT",
        record_id: row.id != null ? String(row.id) : null,
        payload: row,
      });
    }
  }

  let totalSynced = 0;
  for (let i = 0; i < events.length; i += 100) {
    const chunk = events.slice(i, i + 100);
    const res = await pushSyncEventsAwait(chunk);
    totalSynced += res.synced;
  }
  return { synced: totalSynced };
}

export function logAudit(
  db: DatabaseSync,
  actorUserId: number | null,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details: Record<string, unknown> | string
): void {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(
    actorUserId,
    action,
    entityType,
    entityId != null ? String(entityId) : null,
    typeof details === "string" ? details : JSON.stringify(details)
  );
}

export function createNotification(
  db: DatabaseSync,
  userId: number | null,
  roleTarget: string | null,
  title: string,
  message: string,
  messageHi: string,
  category: string = "GENERAL",
  relatedEntityType: string | null = null,
  relatedEntityId: string | number | null = null
): void {
  db.prepare(`
    INSERT INTO notifications (
      user_id, role_target, title, message, message_hi, category, related_entity_type, related_entity_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    roleTarget,
    title,
    message,
    messageHi,
    category,
    relatedEntityType,
    relatedEntityId != null ? String(relatedEntityId) : null
  );
}

export function getOrCreateWallet(
  db: DatabaseSync,
  ownerType: "FARMER" | "OPERATOR" | "COMPANY",
  ownerId: number
): { id: number; owner_type: string; owner_id: number; balance: number } {
  let w = db.prepare(
    "SELECT id, owner_type, owner_id, balance FROM wallets WHERE owner_type = ? AND owner_id = ?"
  ).get(ownerType, ownerId) as { id: number; owner_type: string; owner_id: number; balance: number } | undefined;
  if (!w) {
    const res = db.prepare(
      "INSERT INTO wallets (owner_type, owner_id, balance) VALUES (?, ?, 0)"
    ).run(ownerType, ownerId);
    w = { id: Number(res.lastInsertRowid), owner_type: ownerType, owner_id: ownerId, balance: 0 };
  }
  return w;
}

export function adjustWallet(
  db: DatabaseSync,
  params: {
    ownerType: "FARMER" | "OPERATOR" | "COMPANY";
    ownerId: number;
    txnType: "CREDIT" | "DEBIT" | "SALARY_CREDIT" | "WITHDRAWAL" | "REFUND";
    amount: number;
    description: string;
    referenceType?: string | null;
    referenceId?: string | number | null;
    createdBy?: number | null;
    allowNegative?: boolean;
  }
): { walletId: number; balanceAfter: number } {
  const amt = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error("INVALID:Wallet amount must be greater than zero");
  }
  const w = getOrCreateWallet(db, params.ownerType, params.ownerId);
  const isDebit = params.txnType === "DEBIT" || params.txnType === "WITHDRAWAL";
  if (isDebit && !params.allowNegative && Number(w.balance) < amt) {
    throw new Error(`INVALID:Insufficient wallet balance (Available: ₹${Number(w.balance).toFixed(2)}, Required: ₹${amt.toFixed(2)})`);
  }
  const balanceAfter = Math.round((isDebit ? Number(w.balance) - amt : Number(w.balance) + amt) * 100) / 100;
  db.prepare("UPDATE wallets SET balance = ?, updated_at = datetime('now') WHERE id = ?").run(balanceAfter, w.id);
  db.prepare(`
    INSERT INTO wallet_transactions (
      wallet_id, owner_type, owner_id, txn_type, amount, balance_after, reference_type, reference_id, description, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    w.id,
    params.ownerType,
    params.ownerId,
    params.txnType,
    amt,
    balanceAfter,
    params.referenceType ?? null,
    params.referenceId != null ? String(params.referenceId) : null,
    params.description,
    params.createdBy ?? null
  );
  return { walletId: w.id, balanceAfter };
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (role_id) REFERENCES roles(id)
    );

    CREATE TABLE IF NOT EXISTS villages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      district TEXT NOT NULL DEFAULT 'Indore',
      tehsil TEXT DEFAULT 'Indore',
      distance_km REAL NOT NULL DEFAULT 10,
      bigha_to_acre_factor REAL NOT NULL DEFAULT 0.625,
      sarpanch_name TEXT,
      sarpanch_phone TEXT
    );

    CREATE TABLE IF NOT EXISTS crops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      name_hi TEXT NOT NULL,
      season TEXT NOT NULL,
      requires_straw_reaper INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS farmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_code TEXT NOT NULL UNIQUE,
      user_id INTEGER UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      village_id INTEGER NOT NULL,
      address TEXT,
      preferred_language TEXT NOT NULL DEFAULT 'en',
      credit_limit REAL NOT NULL DEFAULT 25000,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS fields (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      field_name TEXT NOT NULL,
      village_id INTEGER NOT NULL,
      crop_id INTEGER,
      area_acres REAL NOT NULL CHECK (area_acres > 0),
      input_unit TEXT NOT NULL DEFAULT 'ACRE',
      original_input_value REAL,
      bigha_factor_used REAL,
      survey_number TEXT,
      soil_type TEXT DEFAULT 'Black Cotton',
      location_notes TEXT,
      gps_lat REAL,
      gps_lng REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id) ON DELETE CASCADE,
      FOREIGN KEY (village_id) REFERENCES villages(id),
      FOREIGN KEY (crop_id) REFERENCES crops(id)
    );

    CREATE TABLE IF NOT EXISTS equipment_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      billing_unit TEXT NOT NULL CHECK (billing_unit IN ('HOUR','ACRE','DAY')),
      default_rate REAL NOT NULL,
      default_deposit REAL NOT NULL DEFAULT 0,
      service_interval_hours REAL NOT NULL DEFAULT 250
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      registration_no TEXT,
      model TEXT,
      status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','RENTED','MAINTENANCE','BREAKDOWN','RETIRED')),
      engine_hours REAL NOT NULL DEFAULT 0,
      last_service_hours REAL NOT NULL DEFAULT 0,
      service_interval_hours REAL NOT NULL DEFAULT 250,
      expected_mileage_lph REAL NOT NULL DEFAULT 4.5,
      purchase_cost REAL NOT NULL DEFAULT 0,
      current_village_id INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES equipment_categories(id),
      FOREIGN KEY (current_village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS operators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_code TEXT NOT NULL UNIQUE,
      user_id INTEGER UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      license_no TEXT,
      hourly_wage_rate REAL NOT NULL DEFAULT 150,
      status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','ON_JOB','LEAVE','INACTIVE')),
      joined_date TEXT NOT NULL DEFAULT (date('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS booking_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      village_id INTEGER NOT NULL,
      sarpanch_name TEXT,
      sarpanch_phone TEXT,
      discount_pct REAL NOT NULL DEFAULT 5,
      target_date TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CONFIRMED','COMPLETED','CANCELLED')),
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (village_id) REFERENCES villages(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      field_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      crop_id INTEGER,
      group_id INTEGER,
      source TEXT NOT NULL DEFAULT 'PORTAL',
      preferred_date TEXT NOT NULL,
      estimated_units REAL NOT NULL DEFAULT 1,
      rate_per_unit REAL NOT NULL,
      estimated_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','ALLOCATED','IN_PROGRESS','COMPLETED','CANCELLED','WAITING')),
      notes TEXT,
      voice_note_ref TEXT,
      hindi_confirmation TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (field_id) REFERENCES fields(id),
      FOREIGN KEY (category_id) REFERENCES equipment_categories(id),
      FOREIGN KEY (crop_id) REFERENCES crops(id),
      FOREIGN KEY (group_id) REFERENCES booking_groups(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS booking_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE,
      queue_position INTEGER NOT NULL,
      original_position INTEGER NOT NULL,
      is_overridden INTEGER NOT NULL DEFAULT 0,
      override_reason TEXT,
      override_by INTEGER,
      override_at TEXT,
      status TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','ALLOCATED','CANCELLED','COMPLETED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (override_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS machine_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      scheduled_date TEXT NOT NULL,
      travel_time_mins INTEGER NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','RELEASED','CANCELLED')),
      allocated_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (allocated_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS operator_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      scheduled_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','RELEASED','CANCELLED')),
      allocated_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (allocated_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS job_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_code TEXT NOT NULL UNIQUE,
      booking_id INTEGER NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      field_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      scheduled_time TEXT,
      actual_start_time TEXT,
      actual_end_time TEXT,
      start_hour_meter REAL,
      end_hour_meter REAL,
      actual_hours REAL NOT NULL DEFAULT 0,
      stuck_hours REAL NOT NULL DEFAULT 0,
      area_covered_acres REAL NOT NULL DEFAULT 0,
      diesel_liters REAL NOT NULL DEFAULT 0,
      diesel_cost REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED','ACCEPTED','ON_THE_WAY','IN_PROGRESS','STUCK_IN_SOIL','PAUSED','COMPLETED','VERIFIED','DISPUTED','CANCELLED')),
      bill_stuck_time INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      gps_lat REAL,
      gps_lng REAL,
      offline_synced INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (field_id) REFERENCES fields(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id)
    );

    CREATE TABLE IF NOT EXISTS hour_meter_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL,
      job_id INTEGER,
      reading_type TEXT NOT NULL CHECK (reading_type IN ('START','END','SERVICE','AUDIT')),
      meter_value REAL NOT NULL,
      recorded_by INTEGER,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS vehicle_warehouse_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('COLLECTED','DEPLOYED')),
      log_date TEXT NOT NULL,
      log_time TEXT NOT NULL,
      meter_reading REAL,
      notes TEXT,
      logged_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (logged_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS stuck_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      incident_time TEXT NOT NULL DEFAULT (datetime('now')),
      location_text TEXT,
      duration_hours REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      recovery_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (recovery_status IN ('OPEN','RECOVERED','NEEDS_TOW')),
      photo_url TEXT,
      reported_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (reported_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS diesel_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL,
      job_id INTEGER,
      operator_id INTEGER,
      liters REAL NOT NULL CHECK (liters > 0),
      rate_per_liter REAL NOT NULL DEFAULT 96,
      total_cost REAL NOT NULL,
      hour_meter_reading REAL,
      fill_date TEXT NOT NULL DEFAULT (date('now')),
      anomaly_flagged INTEGER NOT NULL DEFAULT 0,
      anomaly_reason TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id)
    );

    CREATE TABLE IF NOT EXISTS field_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      evidence_type TEXT NOT NULL CHECK (evidence_type IN ('BEFORE','AFTER','METER','STUCK','DAMAGE','OTHER')),
      file_url TEXT NOT NULL,
      caption TEXT,
      gps_lat REAL,
      gps_lng REAL,
      uploaded_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (uploaded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS farmer_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('CONFIRMED','DISPUTED')),
      comments TEXT,
      rating INTEGER,
      confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS tool_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tool_type TEXT NOT NULL CHECK (tool_type IN ('BATTERY_SPRAYER','WATER_PUMP','OTHER')),
      daily_rate REAL NOT NULL DEFAULT 300,
      deposit_amount REAL NOT NULL DEFAULT 1000,
      status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','RENTED','DAMAGED','MAINTENANCE','MISSING')),
      condition_notes TEXT
    );

    CREATE TABLE IF NOT EXISTS tool_rentals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rental_code TEXT NOT NULL UNIQUE,
      tool_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      checkout_date TEXT NOT NULL,
      expected_return_date TEXT NOT NULL,
      actual_return_date TEXT,
      daily_rate REAL NOT NULL,
      deposit_collected REAL NOT NULL,
      late_fee REAL NOT NULL DEFAULT 0,
      damage_deduction REAL NOT NULL DEFAULT 0,
      refund_amount REAL NOT NULL DEFAULT 0,
      checkout_photo_url TEXT,
      status TEXT NOT NULL DEFAULT 'RENTED' CHECK (status IN ('RENTED','RETURNED','MISSING')),
      notes TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (tool_id) REFERENCES tool_inventory(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS tool_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rental_id INTEGER NOT NULL UNIQUE,
      return_date TEXT NOT NULL,
      days_rented INTEGER NOT NULL,
      late_days INTEGER NOT NULL DEFAULT 0,
      late_fee REAL NOT NULL DEFAULT 0,
      damage_deduction REAL NOT NULL DEFAULT 0,
      rental_charge REAL NOT NULL DEFAULT 0,
      refund_issued REAL NOT NULL DEFAULT 0,
      return_photo_url TEXT,
      condition_notes TEXT,
      processed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (rental_id) REFERENCES tool_rentals(id),
      FOREIGN KEY (processed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rental_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      deducted_amount REAL NOT NULL DEFAULT 0,
      refunded_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD','PARTIAL_REFUND','REFUNDED','FORFEITED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (rental_id) REFERENCES tool_rentals(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS damage_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rental_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      estimated_cost REAL NOT NULL DEFAULT 0,
      photo_url TEXT,
      assessed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (rental_id) REFERENCES tool_rentals(id),
      FOREIGN KEY (assessed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      farmer_id INTEGER NOT NULL,
      job_id INTEGER,
      tool_rental_id INTEGER,
      billing_basis TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_rate REAL NOT NULL,
      subtotal REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID','PARTIAL','PAID','CANCELLED')),
      notes TEXT,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (tool_rental_id) REFERENCES tool_rentals(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_ref TEXT NOT NULL UNIQUE,
      invoice_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      method TEXT NOT NULL CHECK (method IN ('CASH','UPI','BANK_TRANSFER')),
      upi_ref TEXT,
      received_by INTEGER,
      notes TEXT,
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (received_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS farmer_ledgers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('INVOICE_DEBIT','PAYMENT_CREDIT','DEPOSIT_CREDIT','REFUND_DEBIT','ADJUSTMENT')),
      reference_type TEXT NOT NULL,
      reference_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS operator_wages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      job_id INTEGER,
      work_date TEXT NOT NULL,
      hours_worked REAL NOT NULL,
      hourly_rate REAL NOT NULL,
      gross_wage REAL NOT NULL,
      paid_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (paid_status IN ('PENDING','PAID')),
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id)
    );

    CREATE TABLE IF NOT EXISTS mechanics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      specialty TEXT NOT NULL,
      workshop_location TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS spare_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      part_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      stock_qty REAL NOT NULL DEFAULT 0,
      min_stock_qty REAL NOT NULL DEFAULT 5,
      unit_cost REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'PCS'
    );

    CREATE TABLE IF NOT EXISTS inventory_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      part_id INTEGER NOT NULL,
      txn_type TEXT NOT NULL CHECK (txn_type IN ('IN','OUT','ADJUST')),
      quantity REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      reference_type TEXT,
      reference_id INTEGER,
      notes TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (part_id) REFERENCES spare_parts(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS breakdowns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      breakdown_code TEXT NOT NULL UNIQUE,
      equipment_id INTEGER NOT NULL,
      job_id INTEGER,
      reported_by INTEGER,
      mechanic_id INTEGER,
      alt_equipment_id INTEGER,
      severity TEXT NOT NULL DEFAULT 'HIGH' CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ASSIGNED','REPAIRING','RESOLVED')),
      downtime_hours REAL NOT NULL DEFAULT 0,
      repair_cost REAL NOT NULL DEFAULT 0,
      reported_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (reported_by) REFERENCES users(id),
      FOREIGN KEY (mechanic_id) REFERENCES mechanics(id),
      FOREIGN KEY (alt_equipment_id) REFERENCES equipment(id)
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL,
      mechanic_id INTEGER,
      service_type TEXT NOT NULL,
      engine_hours_at_service REAL NOT NULL,
      next_due_hours REAL NOT NULL,
      parts_cost REAL NOT NULL DEFAULT 0,
      labor_cost REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED')),
      service_date TEXT NOT NULL DEFAULT (date('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (mechanic_id) REFERENCES mechanics(id)
    );

    CREATE TABLE IF NOT EXISTS rainfall_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      village_id INTEGER,
      reading_date TEXT NOT NULL,
      rainfall_mm REAL NOT NULL CHECK (rainfall_mm >= 0),
      cumulative_season_mm REAL NOT NULL DEFAULT 0,
      threshold_reached INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      recorded_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (village_id) REFERENCES villages(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER,
      lender_name TEXT NOT NULL,
      loan_account_no TEXT NOT NULL,
      principal_amount REAL NOT NULL,
      interest_rate_pct REAL NOT NULL,
      emi_amount REAL NOT NULL,
      paid_emis INTEGER NOT NULL DEFAULT 0,
      total_emis INTEGER NOT NULL,
      next_due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CLOSED')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id)
    );

    CREATE TABLE IF NOT EXISTS subsidy_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER,
      scheme_name TEXT NOT NULL,
      claim_pct REAL NOT NULL DEFAULT 40,
      equipment_cost REAL NOT NULL,
      claim_amount REAL NOT NULL,
      received_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CLAIMED' CHECK (status IN ('DRAFT','CLAIMED','UNDER_REVIEW','APPROVED','RECEIVED','REJECTED')),
      application_ref TEXT,
      submitted_date TEXT,
      received_date TEXT,
      notes TEXT,
      FOREIGN KEY (equipment_id) REFERENCES equipment(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      role_target TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      message_hi TEXT,
      category TEXT NOT NULL DEFAULT 'GENERAL',
      related_entity_type TEXT,
      related_entity_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      booking_id INTEGER,
      job_id INTEGER,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED')),
      resolution_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (booking_id) REFERENCES bookings(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id)
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (actor_user_id) REFERENCES users(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_machine_alloc
      ON machine_allocations(equipment_id, scheduled_date)
      WHERE status = 'ACTIVE';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_operator_alloc
      ON operator_allocations(operator_id, scheduled_date)
      WHERE status = 'ACTIVE';

    CREATE TABLE IF NOT EXISTS wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('FARMER','OPERATOR','COMPANY')),
      owner_id INTEGER NOT NULL,
      balance REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(owner_type, owner_id)
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id INTEGER NOT NULL,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('FARMER','OPERATOR','COMPANY')),
      owner_id INTEGER NOT NULL,
      txn_type TEXT NOT NULL CHECK (txn_type IN ('CREDIT','DEBIT','SALARY_CREDIT','WITHDRAWAL','REFUND')),
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      reference_type TEXT,
      reference_id TEXT,
      description TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (wallet_id) REFERENCES wallets(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS operator_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      leave_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      leave_type TEXT NOT NULL DEFAULT 'PLANNED' CHECK (leave_type IN ('PLANNED','SUDDEN')),
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
      job_id INTEGER,
      decided_by INTEGER,
      decided_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (decided_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS slot_extensions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      next_booking_id INTEGER,
      next_farmer_id INTEGER,
      extra_minutes INTEGER NOT NULL DEFAULT 60,
      operator_message TEXT NOT NULL,
      manager_note TEXT,
      farmer_response_note TEXT,
      status TEXT NOT NULL DEFAULT 'OP_REQUESTED' CHECK (status IN ('OP_REQUESTED','SENT_TO_FARMER','FARMER_ACCEPTED','FARMER_REJECTED','NOTIFIED_OPERATOR')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES job_executions(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (next_booking_id) REFERENCES bookings(id),
      FOREIGN KEY (next_farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS operator_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      job_id INTEGER,
      event_type TEXT NOT NULL CHECK (event_type IN ('LOGIN','LOGOUT','PAUSED','RESUMED')),
      event_time TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (job_id) REFERENCES job_executions(id)
    );

    CREATE TABLE IF NOT EXISTS service_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL,
      mechanic_id INTEGER,
      service_date TEXT NOT NULL,
      service_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','CHECKED_IN','COMPLETED','CANCELLED')),
      notes TEXT,
      checked_in_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (mechanic_id) REFERENCES mechanics(id)
    );

    CREATE TABLE IF NOT EXISTS cash_payment_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      recipient_role TEXT NOT NULL CHECK (recipient_role IN ('OPERATOR','MANAGER')),
      operator_id INTEGER,
      otp_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','CANCELLED')),
      verified_by INTEGER,
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (farmer_id) REFERENCES farmers(id),
      FOREIGN KEY (operator_id) REFERENCES operators(id)
    );
  `);

  // Migrate existing wallets / wallet_transactions CHECK constraint to include 'COMPANY' if needed
  const wSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='wallets'").get() as { sql: string } | undefined;
  if (wSchema && !wSchema.sql.includes("'COMPANY'")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE wallets_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_type TEXT NOT NULL CHECK (owner_type IN ('FARMER','OPERATOR','COMPANY')),
        owner_id INTEGER NOT NULL,
        balance REAL NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(owner_type, owner_id)
      );
      INSERT INTO wallets_new SELECT * FROM wallets;
      DROP TABLE wallets;
      ALTER TABLE wallets_new RENAME TO wallets;

      CREATE TABLE wallet_transactions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wallet_id INTEGER NOT NULL,
        owner_type TEXT NOT NULL CHECK (owner_type IN ('FARMER','OPERATOR','COMPANY')),
        owner_id INTEGER NOT NULL,
        txn_type TEXT NOT NULL CHECK (txn_type IN ('CREDIT','DEBIT','SALARY_CREDIT','WITHDRAWAL','REFUND')),
        amount REAL NOT NULL,
        balance_after REAL NOT NULL,
        reference_type TEXT,
        reference_id TEXT,
        description TEXT NOT NULL,
        created_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (wallet_id) REFERENCES wallets(id),
        FOREIGN KEY (created_by) REFERENCES users(id)
      );
      INSERT INTO wallet_transactions_new SELECT * FROM wallet_transactions;
      DROP TABLE wallet_transactions;
      ALTER TABLE wallet_transactions_new RENAME TO wallet_transactions;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Migrate tool_inventory CHECK constraint to include 'DAMAGED' if needed
  const tSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='tool_inventory'").get() as { sql: string } | undefined;
  if (tSchema && !tSchema.sql.includes("'DAMAGED'")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE tool_inventory_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tool_code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        tool_type TEXT NOT NULL CHECK (tool_type IN ('BATTERY_SPRAYER','WATER_PUMP','OTHER')),
        daily_rate REAL NOT NULL DEFAULT 300,
        deposit_amount REAL NOT NULL DEFAULT 1000,
        status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','RENTED','DAMAGED','MAINTENANCE','MISSING')),
        condition_notes TEXT
      );
      INSERT INTO tool_inventory_new SELECT * FROM tool_inventory;
      DROP TABLE tool_inventory;
      ALTER TABLE tool_inventory_new RENAME TO tool_inventory;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Ensure MECHANIC role and mechanic login accounts exist
  db.prepare("INSERT OR IGNORE INTO roles (code, name) VALUES ('MECHANIC', 'Equipment Mechanic')").run();
  const mechRole = db.prepare("SELECT id FROM roles WHERE code = 'MECHANIC'").get() as { id: number } | undefined;
  if (mechRole) {
    const mechs = db.prepare("SELECT id, name, phone FROM mechanics ORDER BY id ASC").all() as Array<{ id: number; name: string; phone: string }>;
    const defaultPass = hashPassword("Dharti@2026");
    mechs.forEach((m, idx) => {
      const email = `mechanic${idx + 1}@dharti.in`;
      const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
      if (!exists) {
        db.prepare(`
          INSERT INTO users (role_id, name, email, phone, password_hash, language)
          VALUES (?, ?, ?, ?, ?, 'en')
        `).run(mechRole.id, m.name, email, m.phone, defaultPass);
      }
    });
  }
}

function seedMasterCatalog(db: DatabaseSync): void {
  const existingRoles = db.prepare("SELECT COUNT(*) as c FROM roles").get() as { c: number };
  if (existingRoles.c > 0) return;

  // 1. Roles
  const insertRole = db.prepare("INSERT INTO roles (code, name, description) VALUES (?, ?, ?)");
  insertRole.run("OWNER", "Owner / Super Admin", "Full business intelligence, finance, and system access");
  insertRole.run("MANAGER", "Rental Manager", "Day-to-day bookings, queue, allocations, maintenance, and billing");
  insertRole.run("OPERATOR", "Equipment Operator", "Mobile-first field execution, diesel logs, evidence, and wages");
  insertRole.run("FARMER", "Farmer", "Bilingual self-service bookings, queue status, bills, and confirmations");

  const getRoleId = (code: string) =>
    (db.prepare("SELECT id FROM roles WHERE code = ?").get(code) as { id: number }).id;

  // 2. Villages (40 villages near Indore)
  const insertVillage = db.prepare(`
    INSERT INTO villages (name, district, tehsil, distance_km, bigha_to_acre_factor)
    VALUES (?, 'Indore', 'Indore', ?, ?)
  `);
  INDORE_VILLAGES.forEach((v, i) => {
    const dist = 4 + (i % 18) * 1.5;
    const factor = i % 3 === 0 ? 0.625 : i % 3 === 1 ? 0.619 : 0.625;
    insertVillage.run(v, dist, factor);
  });

  // 3. Crops
  const insertCrop = db.prepare("INSERT INTO crops (name, name_hi, season, requires_straw_reaper) VALUES (?, ?, ?, ?)");
  insertCrop.run("Soybean", "सोयाबीन", "Kharif", 0);
  insertCrop.run("Wheat", "गेहूं", "Rabi", 1);
  insertCrop.run("Gram (Chana)", "चना", "Rabi", 0);
  insertCrop.run("Maize", "मक्का", "Kharif", 0);
  insertCrop.run("Other Crop", "अन्य फसल", "All", 0);

  // 4. Equipment Categories (Exact pricing from business context, GST 0%)
  const insertCat = db.prepare(`
    INSERT INTO equipment_categories (code, name, name_hi, billing_unit, default_rate, default_deposit, service_interval_hours)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertCat.run("TRACTOR", "Tractor + Rotavator", "ट्रैक्टर + रोटावेटर", "HOUR", PRICING.TRACTOR_HOURLY, 0, 250);
  insertCat.run("SEED_DRILL", "Seed Drill", "सीड ड्रिल", "ACRE", PRICING.SEED_DRILL_ACRE, 0, 200);
  insertCat.run("HARVESTER", "Combine Harvester", "कंबाइन हार्वेस्टर", "ACRE", PRICING.HARVESTER_ACRE, 0, 150);
  insertCat.run("STRAW_REAPER", "Straw Reaper", "स्ट्रॉ रीपर", "ACRE", PRICING.STRAW_REAPER_ACRE, 0, 150);

  const getCatId = (code: string) =>
    (db.prepare("SELECT id FROM equipment_categories WHERE code = ?").get(code) as { id: number }).id;

  // 5. Fleet Inventory (8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers)
  const insertEq = db.prepare(`
    INSERT INTO equipment (asset_code, category_id, name, registration_no, model, status, engine_hours, last_service_hours, service_interval_hours, expected_mileage_lph, purchase_cost)
    VALUES (?, ?, ?, ?, ?, 'AVAILABLE', 0, 0, ?, ?, ?)
  `);

  const tractorModels = [
    "Mahindra 575 DI XP Plus", "Swaraj 744 FE", "John Deere 5310",
    "Sonalika DI 50", "Massey Ferguson 241 DI", "Mahindra Arjun 555",
    "Swaraj 855 FE", "John Deere 5050 D",
  ];
  for (let i = 1; i <= 8; i++) {
    insertEq.run(
      `TR-0${i}`,
      getCatId("TRACTOR"),
      `Tractor #${i} (${tractorModels[i - 1]})`,
      `MP-09-TR-${1000 + i}`,
      tractorModels[i - 1],
      250,
      4.5,
      850000
    );
  }
  for (let i = 1; i <= 5; i++) {
    insertEq.run(
      `SD-0${i}`,
      getCatId("SEED_DRILL"),
      `Seed Drill #${i} (11-Tyne Zero-Till)`,
      `MP-09-SD-${2000 + i}`,
      "Fieldking Multi-Crop",
      200,
      3.5,
      95000
    );
  }
  insertEq.run("CH-01", getCatId("HARVESTER"), "Combine Harvester #1 (Kartar 4000)", "MP-09-CH-3001", "Kartar 4000", 150, 12.0, 2200000);
  insertEq.run("CH-02", getCatId("HARVESTER"), "Combine Harvester #2 (Preet 987 - New)", "MP-09-CH-3002", "Preet 987", 150, 11.5, 2500000);
  insertEq.run("SR-01", getCatId("STRAW_REAPER"), "Straw Reaper #1 (Vishwakarma)", "MP-09-SR-4001", "Vishwakarma 5ft", 150, 5.5, 320000);
  insertEq.run("SR-02", getCatId("STRAW_REAPER"), "Straw Reaper #2 (KS Agrotech)", "MP-09-SR-4002", "KS 56", 150, 5.5, 340000);

  // 6. Small Tools Inventory
  const insertTool = db.prepare(`
    INSERT INTO tool_inventory (tool_code, name, tool_type, daily_rate, deposit_amount, status, condition_notes)
    VALUES (?, ?, ?, ?, ?, 'AVAILABLE', 'Good working condition')
  `);
  for (let i = 1; i <= 5; i++) {
    insertTool.run(`BS-0${i}`, `Battery Sprayer 16L #${i}`, "BATTERY_SPRAYER", PRICING.SMALL_TOOL_DAILY, PRICING.SMALL_TOOL_DEPOSIT);
  }
  for (let i = 1; i <= 4; i++) {
    insertTool.run(`WP-0${i}`, `Water Pump 5HP #${i}`, "WATER_PUMP", PRICING.SMALL_TOOL_DAILY, PRICING.SMALL_TOOL_DEPOSIT);
  }

  // 7. Users (4 role accounts so every portal is testable immediately)
  const defaultPass = hashPassword("Dharti@2026");
  const insertUser = db.prepare(`
    INSERT INTO users (role_id, name, email, phone, password_hash, language)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertUser.run(getRoleId("OWNER"), "Rajesh Patidar (Owner)", "owner@dharti.in", "9826000001", defaultPass, "en");
  insertUser.run(getRoleId("MANAGER"), "Suresh Verma (Manager)", "manager@dharti.in", "9826000002", defaultPass, "en");

  // 10 Operators
  const operatorNames = [
    "Ramesh Yadav", "Mahesh Chouhan", "Dinesh Patel", "Mukesh Parmar", "Vikram Singh",
    "Anil Solanki", "Prakash Rathore", "Gopal Malviya", "Santosh Jat", "Harish Verma",
  ];
  const insertOp = db.prepare(`
    INSERT INTO operators (operator_code, user_id, name, phone, license_no, hourly_wage_rate, status)
    VALUES (?, ?, ?, ?, ?, ?, 'AVAILABLE')
  `);
  operatorNames.forEach((opName, idx) => {
    const email = `operator${idx + 1}@dharti.in`;
    const phone = `98260000${String(11 + idx).padStart(2, "0")}`;
    const uRes = insertUser.run(getRoleId("OPERATOR"), opName, email, phone, defaultPass, "en");
    insertOp.run(
      `OP-${String(idx + 1).padStart(2, "0")}`,
      Number(uRes.lastInsertRowid),
      opName,
      phone,
      `MP09-DRV-${2020 + idx}`,
      idx < 2 ? 200 : 150
    );
  });

  // Initial Farmer profile for testing self-service (NO fake bookings/bills)
  const farmerUserRes = insertUser.run(getRoleId("FARMER"), "Kishanlal Patidar", "farmer@dharti.in", "9826001001", defaultPass, "en");
  const firstVillageId = (db.prepare("SELECT id FROM villages ORDER BY id LIMIT 1").get() as { id: number }).id;
  db.prepare(`
    INSERT INTO farmers (farmer_code, user_id, name, phone, village_id, address, preferred_language)
    VALUES ('FRM-1001', ?, 'Kishanlal Patidar', '9826001001', ?, 'Ward 4, Near Panchayat Bhawan', 'en')
  `).run(Number(farmerUserRes.lastInsertRowid), firstVillageId);

  // 8. Mechanics catalog
  const insertMech = db.prepare("INSERT INTO mechanics (name, phone, specialty, workshop_location) VALUES (?, ?, ?, ?)");
  insertMech.run("Bablu Mistri", "9826005001", "Tractor Engine & Hydraulics", "Sanwer Road Workshop");
  insertMech.run("Imran Shaikh", "9826005002", "Combine Harvester & Thresher", "Depalpur Chowk");
  insertMech.run("Kailash Sharma", "9826005003", "Electrical, Battery & Pumps", "Mhow Naka");

  // 9. Spare Parts catalog (structural inventory ready for real OUT/IN transactions)
  const insertPart = db.prepare(`
    INSERT INTO spare_parts (part_code, name, category, stock_qty, min_stock_qty, unit_cost, unit)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertPart.run("SP-001", "Engine Oil Filter", "Filters", 12, 4, 380, "PCS");
  insertPart.run("SP-002", "Diesel Fuel Filter", "Filters", 10, 4, 290, "PCS");
  insertPart.run("SP-003", "Rotavator L-Blade", "Tillage", 36, 12, 220, "PCS");
  insertPart.run("SP-004", "Harvester V-Belt B72", "Belts", 6, 3, 650, "PCS");
  insertPart.run("SP-005", "Hydraulic Hose 1.5m", "Hydraulics", 4, 3, 950, "PCS");
  insertPart.run("SP-006", "15W-40 Engine Oil (1L)", "Lubricants", 40, 15, 340, "LTR");
  insertPart.run("SP-007", "Sprayer Battery 12V 12Ah", "Electrical", 3, 2, 1150, "PCS");

  // 10. System Settings
  const insertSetting = db.prepare("INSERT INTO system_settings (key, value) VALUES (?, ?)");
  insertSetting.run("business_name", "Dharti Agri Rentals");
  insertSetting.run("tagline", "Empowering Farmers. Optimizing Machinery. Ensuring Fair Access.");
  insertSetting.run("service_district", "Indore");
  insertSetting.run("total_target_farmers", "1200");
  insertSetting.run("total_target_villages", "40");
  insertSetting.run("rainfall_threshold_mm", String(PRICING.RAINFALL_THRESHOLD_MM));
  insertSetting.run("diesel_rate_per_liter", "96");
  insertSetting.run("gst_rate", "0");
  insertSetting.run("late_fee_per_day", String(PRICING.LATE_FEE_DAILY));
  insertSetting.run("stuck_billing_default", "false");
  insertSetting.run("whatsapp_webhook_configured", "false");
}
