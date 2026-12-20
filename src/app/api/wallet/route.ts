import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustWallet, createNotification, getDb, getOrCreateWallet, logAudit, withTransaction } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const db = getDb();

  if (auth.role === "FARMER" && auth.farmerId) {
    const wallet = getOrCreateWallet(db, "FARMER", auth.farmerId);
    const transactions = db.prepare(`
      SELECT * FROM wallet_transactions
      WHERE owner_type = 'FARMER' AND owner_id = ?
      ORDER BY id DESC LIMIT 100
    `).all(auth.farmerId);
    return NextResponse.json({ wallet, transactions, minBookingBalance: 3000 });
  }

  if (auth.role === "OPERATOR" && auth.operatorId) {
    const wallet = getOrCreateWallet(db, "OPERATOR", auth.operatorId);
    const transactions = db.prepare(`
      SELECT * FROM wallet_transactions
      WHERE owner_type = 'OPERATOR' AND owner_id = ?
      ORDER BY id DESC LIMIT 100
    `).all(auth.operatorId);
    return NextResponse.json({ wallet, transactions });
  }

  // Manager / Owner view: return all farmer & operator wallets (or filtered)
  const ownerType = searchParams.get("owner_type");
  const ownerId = searchParams.get("owner_id");
  if (ownerType && ownerId && (ownerType === "FARMER" || ownerType === "OPERATOR")) {
    const wallet = getOrCreateWallet(db, ownerType, Number(ownerId));
    const transactions = db.prepare(`
      SELECT * FROM wallet_transactions
      WHERE owner_type = ? AND owner_id = ?
      ORDER BY id DESC LIMIT 100
    `).all(ownerType, Number(ownerId));
    return NextResponse.json({ wallet, transactions, minBookingBalance: 3000 });
  }

  const farmers = db.prepare("SELECT id, farmer_code, name, phone FROM farmers ORDER BY name ASC").all() as Array<{
    id: number; farmer_code: string; name: string; phone: string;
  }>;
  const farmerWallets = farmers.map((f) => ({
    ...f,
    owner_type: "FARMER",
    owner_id: f.id,
    balance: getOrCreateWallet(db, "FARMER", f.id).balance,
  }));

  const operators = db.prepare("SELECT id, operator_code, name, phone FROM operators ORDER BY name ASC").all() as Array<{
    id: number; operator_code: string; name: string; phone: string;
  }>;
  const operatorWallets = operators.map((o) => ({
    ...o,
    owner_type: "OPERATOR",
    owner_id: o.id,
    balance: getOrCreateWallet(db, "OPERATOR", o.id).balance,
  }));

  const recentTransactions = db.prepare(`
    SELECT wt.*,
           CASE
             WHEN wt.owner_type = 'FARMER' THEN f.name
             WHEN wt.owner_type = 'OPERATOR' THEN o.name
             ELSE 'Dharti Company Wallet'
           END as owner_name
    FROM wallet_transactions wt
    LEFT JOIN farmers f ON wt.owner_type = 'FARMER' AND f.id = wt.owner_id
    LEFT JOIN operators o ON wt.owner_type = 'OPERATOR' AND o.id = wt.owner_id
    ORDER BY wt.id DESC LIMIT 50
  `).all();

  const companyWallet = getOrCreateWallet(db, "COMPANY", 1);

  return NextResponse.json({ farmerWallets, operatorWallets, companyWallet, recentTransactions, minBookingBalance: 3000 });
}

const walletActionSchema = z.object({
  action: z.enum(["FARMER_TOPUP", "MANAGER_CREDIT", "MANAGER_DEBIT", "OPERATOR_WITHDRAW"]),
  owner_type: z.enum(["FARMER", "OPERATOR"]).optional(),
  owner_id: z.coerce.number().int().positive().optional(),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  description: z.string().min(2, "Please provide a description / reference").optional(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = walletActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid wallet request" }, { status: 400 });
    }
    const d = parsed.data;

    const result = withTransaction((db) => {
      if (d.action === "FARMER_TOPUP") {
        if (auth.role !== "FARMER" || !auth.farmerId) throw new Error("FORBIDDEN:Only farmers can self top-up");
        const desc = d.description || "UPI Wallet Top-up";
        const r = adjustWallet(db, {
          ownerType: "FARMER",
          ownerId: auth.farmerId,
          txnType: "CREDIT",
          amount: d.amount,
          description: desc,
          referenceType: "TOPUP",
          createdBy: auth.userId,
        });
        logAudit(db, auth.userId, "FARMER_WALLET_TOPUP", "wallets", r.walletId, { amount: d.amount, balanceAfter: r.balanceAfter });
        return { balanceAfter: r.balanceAfter };
      }

      if (d.action === "OPERATOR_WITHDRAW") {
        if (auth.role !== "OPERATOR" || !auth.operatorId) throw new Error("FORBIDDEN:Only operators can withdraw salary");
        const desc = d.description || "Salary withdrawal to bank/UPI";
        const r = adjustWallet(db, {
          ownerType: "OPERATOR",
          ownerId: auth.operatorId,
          txnType: "WITHDRAWAL",
          amount: d.amount,
          description: desc,
          referenceType: "WITHDRAWAL",
          createdBy: auth.userId,
        });
        createNotification(
          db,
          null,
          "MANAGER",
          `Operator Withdrawal: ₹${d.amount}`,
          `${auth.name} withdrew ₹${d.amount} from salary wallet (${desc}). Remaining: ₹${r.balanceAfter}.`,
          `ऑपरेटर ${auth.name} ने वॉलेट से ₹${d.amount} निकाले। शेष: ₹${r.balanceAfter}।`,
          "PAYROLL",
          "wallets",
          r.walletId
        );
        logAudit(db, auth.userId, "OPERATOR_WALLET_WITHDRAW", "wallets", r.walletId, { amount: d.amount, balanceAfter: r.balanceAfter });
        return { balanceAfter: r.balanceAfter };
      }

      // MANAGER_CREDIT or MANAGER_DEBIT
      if (auth.role !== "MANAGER" && auth.role !== "OWNER") {
        throw new Error("FORBIDDEN:Only Manager/Owner can adjust wallets");
      }
      const ownerType = d.owner_type || "FARMER";
      const ownerId = d.owner_id;
      if (!ownerId) throw new Error("INVALID:Target farmer or operator is required");

      const txnType = d.action === "MANAGER_DEBIT" ? "DEBIT" : ownerType === "OPERATOR" ? "SALARY_CREDIT" : "CREDIT";
      const desc = d.description || (txnType === "DEBIT" ? `Debited by ${auth.name}` : `Credited by ${auth.name}`);

      const r = adjustWallet(db, {
        ownerType,
        ownerId,
        txnType,
        amount: d.amount,
        description: desc,
        referenceType: "MANAGER_ADJUSTMENT",
        createdBy: auth.userId,
      });

      const targetUser = ownerType === "FARMER"
        ? (db.prepare("SELECT user_id, name FROM farmers WHERE id = ?").get(ownerId) as { user_id: number | null; name: string } | undefined)
        : (db.prepare("SELECT user_id, name FROM operators WHERE id = ?").get(ownerId) as { user_id: number | null; name: string } | undefined);

      createNotification(
        db,
        targetUser?.user_id ?? null,
        null,
        txnType === "DEBIT" ? `Wallet Debited: ₹${d.amount}` : `Wallet Credited: ₹${d.amount}`,
        `${txnType === "DEBIT" ? "₹" + d.amount + " debited from" : "₹" + d.amount + " added to"} your wallet by ${auth.name}. Reason: ${desc}. Balance: ₹${r.balanceAfter}.`,
        `${txnType === "DEBIT" ? "आपके वॉलेट से ₹" + d.amount + " काटे गए" : "आपके वॉलेट में ₹" + d.amount + " जोड़े गए"}। कारण: ${desc}। शेष राशि: ₹${r.balanceAfter}।`,
        "WALLET",
        "wallets",
        r.walletId
      );

      logAudit(db, auth.userId, d.action, "wallets", r.walletId, { ownerType, ownerId, amount: d.amount, desc, balanceAfter: r.balanceAfter });
      return { balanceAfter: r.balanceAfter };
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Wallet operation failed";
    if (msg.startsWith("FORBIDDEN:")) return NextResponse.json({ error: msg.replace("FORBIDDEN:", "") }, { status: 403 });
    if (msg.startsWith("INVALID:")) return NextResponse.json({ error: msg.replace("INVALID:", "") }, { status: 400 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
