import { NextResponse } from "next/server";
import { adjustWallet, createNotification, getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET() {
  const auth = await requireRole(["OWNER", "MANAGER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const db = getDb();
  let sql = `
    SELECT w.*, o.operator_code, o.name as operator_name, o.phone as operator_phone,
           j.job_code, j.area_covered_acres
    FROM operator_wages w
    JOIN operators o ON o.id = w.operator_id
    LEFT JOIN job_executions j ON j.id = w.job_id
  `;
  const params: number[] = [];
  if (auth.role === "OPERATOR" && auth.operatorId) {
    sql += " WHERE w.operator_id = ?";
    params.push(auth.operatorId);
  }
  sql += " ORDER BY w.created_at DESC";
  const wages = db.prepare(sql).all(...params) as Array<{
    id: number; operator_id: number; hours_worked: number; gross_wage: number; paid_status: string;
  }>;

  const totalEarned = wages.reduce((s, w) => s + Number(w.gross_wage || 0), 0);
  const totalPaid = wages.filter((w) => w.paid_status === "PAID").reduce((s, w) => s + Number(w.gross_wage || 0), 0);
  const totalPending = totalEarned - totalPaid;
  const totalHours = wages.reduce((s, w) => s + Number(w.hours_worked || 0), 0);

  let operatorInfo = null;
  if (auth.role === "OPERATOR" && auth.operatorId) {
    operatorInfo = db.prepare("SELECT operator_code, name, hourly_wage_rate, status FROM operators WHERE id = ?").get(auth.operatorId);
  }

  return NextResponse.json({
    wages,
    summary: { totalEarned, totalPaid, totalPending, totalHours },
    operatorInfo,
  });
}

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json() as {
      wage_id?: number;
      action?: string;
      operator_id?: number;
      amount?: number;
      hours_worked?: number;
    };
    const db = getDb();

    if (body.action === "PAY_OPERATOR" && body.operator_id && Number(body.amount) > 0) {
      const op = db.prepare("SELECT id, name, user_id, hourly_wage_rate FROM operators WHERE id = ?").get(Number(body.operator_id)) as {
        id: number; name: string; user_id: number | null; hourly_wage_rate: number;
      } | undefined;
      if (!op) return NextResponse.json({ error: "Operator not found" }, { status: 404 });

      const pendingRows = db.prepare("SELECT id, gross_wage FROM operator_wages WHERE operator_id = ? AND paid_status = 'PENDING' ORDER BY id ASC").all(op.id) as { id: number; gross_wage: number }[];
      let settled = 0;
      for (const row of pendingRows) {
        if (settled < Number(body.amount)) {
          db.prepare("UPDATE operator_wages SET paid_status = 'PAID', paid_at = datetime('now') WHERE id = ?").run(row.id);
          settled += row.gross_wage;
        }
      }
      const remaining = Number(body.amount) - settled;
      if (remaining > 0) {
        const hrs = body.hours_worked && Number(body.hours_worked) > 0
          ? Number(body.hours_worked)
          : Number((remaining / Math.max(1, op.hourly_wage_rate)).toFixed(2));
        db.prepare(`
          INSERT INTO operator_wages (operator_id, job_id, work_date, hours_worked, hourly_rate, gross_wage, paid_status, paid_at)
          VALUES (?, NULL, date('now'), ?, ?, ?, 'PAID', datetime('now'))
        `).run(op.id, hrs, op.hourly_wage_rate, Math.round(remaining));
      }

      const payAmt = Math.round(Number(body.amount));
      const walletRes = adjustWallet(db, {
        ownerType: "OPERATOR",
        ownerId: op.id,
        txnType: "SALARY_CREDIT",
        amount: payAmt,
        description: `Salary paid by ${auth.name}${body.hours_worked ? ` (${body.hours_worked} hrs)` : ""}`,
        referenceType: "operator_wages",
        referenceId: op.id,
        createdBy: auth.userId,
      });

      createNotification(
        db,
        op.user_id,
        null,
        `Salary Credited to Wallet: ₹${payAmt}`,
        `${auth.name} added ₹${payAmt} salary directly to your wallet. New wallet balance: ₹${walletRes.balanceAfter}. You can withdraw it from My Earnings.`,
        `वेतन वॉलेट में जमा: ₹${payAmt} आपके वॉलेट में जमा हो गए हैं। नया बैलेंस: ₹${walletRes.balanceAfter}।`,
        "PAYROLL",
        "wallets",
        walletRes.walletId
      );
      createNotification(
        db,
        null,
        "OWNER",
        `Operator Paid: ${op.name} (₹${payAmt})`,
        `${auth.name} paid ₹${payAmt} to ${op.name}'s salary wallet.`,
        `ऑपरेटर वेतन भुगतान: ${op.name} — ₹${payAmt}`,
        "PAYROLL",
        "operator_wages",
        op.id
      );

      logAudit(db, auth.userId, "PAY_OPERATOR_DIRECT", "operator_wages", op.id, {
        operator: op.name, amount: Number(body.amount),
      });
      return NextResponse.json({ ok: true });
    }

    const wage_id = Number(body.wage_id);
    const wage = db.prepare(`
      SELECT w.*, o.user_id as operator_user_id, o.name as operator_name, j.job_code
      FROM operator_wages w
      JOIN operators o ON o.id = w.operator_id
      LEFT JOIN job_executions j ON j.id = w.job_id
      WHERE w.id = ?
    `).get(wage_id) as {
      id: number; gross_wage: number; hours_worked: number; operator_user_id: number | null;
      operator_name: string; job_code: string | null;
    } | undefined;

    if (!wage) {
      return NextResponse.json({ error: "Wage record not found" }, { status: 404 });
    }

    db.prepare("UPDATE operator_wages SET paid_status = 'PAID', paid_at = datetime('now') WHERE id = ?").run(wage_id);

    const wageRow = db.prepare("SELECT operator_id FROM operator_wages WHERE id = ?").get(wage_id) as { operator_id: number };
    const walletRes = adjustWallet(db, {
      ownerType: "OPERATOR",
      ownerId: wageRow.operator_id,
      txnType: "SALARY_CREDIT",
      amount: wage.gross_wage,
      description: `Salary for ${wage.job_code || `wage #${wage_id}`} (${wage.hours_worked} hrs) paid by ${auth.name}`,
      referenceType: "operator_wages",
      referenceId: wage_id,
      createdBy: auth.userId,
    });

    createNotification(
      db,
      wage.operator_user_id,
      null,
      `Wage Credited to Wallet: ₹${wage.gross_wage}`,
      `Your wage of ₹${wage.gross_wage} (${wage.hours_worked} hrs${wage.job_code ? `, ${wage.job_code}` : ""}) has been added to your wallet. Balance: ₹${walletRes.balanceAfter}.`,
      `वेतन वॉलेट में जमा: ₹${wage.gross_wage} (${wage.hours_worked} घंटे${wage.job_code ? `, ${wage.job_code}` : ""}) आपके वॉलेट में जोड़े गए हैं। बैलेंस: ₹${walletRes.balanceAfter}।`,
      "PAYROLL",
      "wallets",
      walletRes.walletId
    );

    logAudit(db, auth.userId, "PAY_OPERATOR_WAGE", "operator_wages", wage_id, {
      paid_status: "PAID", operator: wage.operator_name, amount: wage.gross_wage,
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to mark wage paid" }, { status: 500 });
  }
}
