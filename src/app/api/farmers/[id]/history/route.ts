import { NextResponse } from "next/server";
import { getDb, getOrCreateWallet } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  const { id } = await context.params;
  const farmerId = Number(id);
  if (!Number.isFinite(farmerId) || farmerId <= 0) {
    return NextResponse.json({ error: "Invalid farmer id" }, { status: 400 });
  }

  const db = getDb();
  const farmer = db.prepare(`
    SELECT f.*, v.name as village_name
    FROM farmers f
    LEFT JOIN villages v ON v.id = f.village_id
    WHERE f.id = ?
  `).get(farmerId) as Record<string, unknown> | undefined;

  if (!farmer) {
    return NextResponse.json({ error: "Farmer not found" }, { status: 404 });
  }

  const wallet = getOrCreateWallet(db, "FARMER", farmerId);
  const walletTxns = db.prepare(`
    SELECT * FROM wallet_transactions
    WHERE owner_type = 'FARMER' AND owner_id = ?
    ORDER BY id DESC LIMIT 10
  `).all(farmerId);

  const bookings = db.prepare(`
    SELECT b.id, b.booking_code, b.preferred_date, b.estimated_amount, b.status, b.notes,
           ec.name as category_name, fl.field_name
    FROM bookings b
    JOIN equipment_categories ec ON ec.id = b.category_id
    JOIN fields fl ON fl.id = b.field_id
    WHERE b.farmer_id = ?
    ORDER BY b.created_at DESC LIMIT 20
  `).all(farmerId) as Array<{ status: string }>;

  const invoices = db.prepare(`
    SELECT id, invoice_no, billing_basis, total_amount, paid_amount, balance_amount, status, issued_at, notes
    FROM invoices
    WHERE farmer_id = ?
    ORDER BY id DESC LIMIT 30
  `).all(farmerId) as Array<{
    total_amount: number; paid_amount: number; balance_amount: number; status: string;
  }>;

  const toolRentals = db.prepare(`
    SELECT tr.id, tr.rental_code, tr.checkout_date, tr.expected_return_date, tr.actual_return_date,
           tr.status, tr.damage_deduction, tr.late_fee, tr.notes,
           ti.tool_code, ti.name as tool_name
    FROM tool_rentals tr
    JOIN tool_inventory ti ON ti.id = tr.tool_id
    WHERE tr.farmer_id = ?
    ORDER BY tr.created_at DESC LIMIT 20
  `).all(farmerId) as Array<{
    actual_return_date: string | null; expected_return_date: string; damage_deduction: number; late_fee: number; status: string;
  }>;

  const confirmations = db.prepare(`
    SELECT fc.*, j.job_code
    FROM farmer_confirmations fc
    JOIN job_executions j ON j.id = fc.job_id
    WHERE fc.farmer_id = ?
    ORDER BY fc.confirmed_at DESC LIMIT 20
  `).all(farmerId) as Array<{ status: string; rating: number | null; comments: string | null; job_code: string; confirmed_at: string }>;

  const damages = db.prepare(`
    SELECT da.*, tr.rental_code, ti.tool_code, ti.name as tool_name
    FROM damage_assessments da
    JOIN tool_rentals tr ON tr.id = da.rental_id
    JOIN tool_inventory ti ON ti.id = tr.tool_id
    WHERE tr.farmer_id = ?
    ORDER BY da.created_at DESC LIMIT 10
  `).all(farmerId);

  const complaints = db.prepare(`
    SELECT id, subject, status, created_at FROM complaints WHERE farmer_id = ? ORDER BY created_at DESC LIMIT 10
  `).all(farmerId);

  // Compute dues metrics
  const totalInvoices = invoices.length;
  const paidInvoices = invoices.filter((i) => i.status === "PAID").length;
  const duesMissed = invoices.filter((i) => i.status === "UNPAID" || i.status === "PARTIAL").length;
  const lateToolReturns = toolRentals.filter((r) => (r.late_fee || 0) > 0 || (r.actual_return_date && r.actual_return_date > r.expected_return_date)).length;
  const badToolReturns = toolRentals.filter((r) => (r.damage_deduction || 0) > 0).length;
  const duesPaidOnTime = Math.max(0, paidInvoices - Math.min(paidInvoices, lateToolReturns));

  const totalBilled = invoices.reduce((s, i) => s + Number(i.total_amount || 0), 0);
  const totalPaid = invoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
  const pendingDues = invoices.reduce((s, i) => s + Number(i.balance_amount || 0), 0);

  const ratings = confirmations.filter((c) => c.rating != null).map((c) => Number(c.rating));
  const avgRating = ratings.length > 0 ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)) : null;
  const disputesCount = confirmations.filter((c) => c.status === "DISPUTED").length;

  const totalBookings = bookings.length;
  const completedBookings = bookings.filter((b) => b.status === "COMPLETED").length;
  const cancelledBookings = bookings.filter((b) => b.status === "CANCELLED").length;

  // Risk factor scoring (0–100)
  let riskScore = 0;
  const riskReasons: string[] = [];

  if (duesMissed >= 2) {
    riskScore += 35;
    riskReasons.push(`${duesMissed} unpaid / missed dues`);
  } else if (duesMissed === 1) {
    riskScore += 18;
    riskReasons.push("1 pending / missed due");
  }
  if (pendingDues >= 3000) {
    riskScore += 20;
    riskReasons.push(`High pending balance (₹${pendingDues})`);
  } else if (pendingDues > 0) {
    riskScore += 10;
    riskReasons.push(`Pending dues of ₹${pendingDues}`);
  }
  if (badToolReturns > 0) {
    riskScore += Math.min(25, badToolReturns * 15);
    riskReasons.push(`${badToolReturns} damaged / BAD tool return(s)`);
  }
  if (lateToolReturns > 0) {
    riskScore += Math.min(15, lateToolReturns * 8);
    riskReasons.push(`${lateToolReturns} late tool return(s)`);
  }
  if (disputesCount > 0) {
    riskScore += Math.min(15, disputesCount * 7);
    riskReasons.push(`${disputesCount} work dispute(s) / rework request(s)`);
  }
  if (Number(wallet.balance) < 3000) {
    riskScore += 15;
    riskReasons.push(`Low wallet balance (₹${Number(wallet.balance).toFixed(0)} < ₹3,000)`);
  }

  riskScore = Math.min(100, riskScore);
  const riskFactor: "LOW" | "MEDIUM" | "HIGH" =
    riskScore >= 50 ? "HIGH" : riskScore >= 20 ? "MEDIUM" : "LOW";

  if (riskReasons.length === 0) {
    riskReasons.push("Clean payment & rental track record");
  }

  return NextResponse.json({
    farmer,
    wallet,
    walletTxns,
    stats: {
      totalBookings,
      completedBookings,
      cancelledBookings,
      totalToolRentals: toolRentals.length,
      badToolReturns,
      lateToolReturns,
      totalInvoices,
      paidInvoices,
      duesPaidOnTime,
      duesMissed,
      totalBilled,
      totalPaid,
      pendingDues,
      avgRating,
      feedbackCount: confirmations.length,
      disputesCount,
      complaintsCount: complaints.length,
      riskScore,
      riskFactor,
      riskReasons,
    },
    confirmations,
    damages,
    bookings,
    invoices,
    toolRentals,
  });
}
