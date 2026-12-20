import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const currentMonth = new Date().toISOString().slice(0, 7);
    const currentYear = currentMonth.slice(0, 4);
    const selectedMonth = searchParams.get("month") || currentMonth;
    const selectedYear = searchParams.get("year") || "ALL";
    const isYearFiltered = /^\d{4}$/.test(selectedYear);

    const totalFarmers = (db.prepare("SELECT COUNT(*) as c FROM farmers").get() as { c: number }).c;
    const totalVillages = (db.prepare("SELECT COUNT(*) as c FROM villages").get() as { c: number }).c;
    const eqStats = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as available,
        SUM(CASE WHEN status = 'RENTED' THEN 1 ELSE 0 END) as rented,
        SUM(CASE WHEN status = 'BREAKDOWN' THEN 1 ELSE 0 END) as breakdown,
        SUM(CASE WHEN status = 'MAINTENANCE' THEN 1 ELSE 0 END) as maintenance
      FROM equipment
    `).get() as { total: number; available: number; rented: number; breakdown: number; maintenance: number };

    const bookingStats = db.prepare(`
      SELECT
        SUM(CASE WHEN status IN ('ALLOCATED','IN_PROGRESS') THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status IN ('QUEUED','WAITING') THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as completed,
        COUNT(*) as total
      FROM bookings
    `).get() as { active: number; pending: number; completed: number; total: number };

    const todayRevenue = (db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE date(paid_at) = date('now')
    `).get() as { s: number }).s;

    const monthlyRevenue = (db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as s FROM payments
      WHERE strftime('%Y-%m', paid_at) = strftime('%Y-%m', 'now')
    `).get() as { s: number }).s;

    const totalRevenue = (db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM payments").get() as { s: number }).s;

    const methodStatsMonth = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN UPPER(method) = 'UPI' THEN amount ELSE 0 END), 0) as upi,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'CASH' THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'WALLET' THEN amount ELSE 0 END), 0) as wallet,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'CASH' AND (notes LIKE '%OPERATOR%' OR notes LIKE '%Operator%') THEN amount ELSE 0 END), 0) as cash_operator,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'CASH' AND (notes LIKE '%MANAGER%' OR notes LIKE '%Manager%') THEN amount ELSE 0 END), 0) as cash_manager,
        COALESCE(SUM(amount), 0) as total,
        COUNT(*) as count
      FROM payments
      WHERE strftime('%Y-%m', paid_at) = ?
    `).get(selectedMonth) as {
      upi: number; cash: number; wallet: number; cash_operator: number; cash_manager: number; total: number; count: number;
    };

    const methodStatsAll = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN UPPER(method) = 'UPI' THEN amount ELSE 0 END), 0) as upi,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'CASH' THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN UPPER(method) = 'WALLET' THEN amount ELSE 0 END), 0) as wallet,
        COALESCE(SUM(amount), 0) as total,
        COUNT(*) as count
      FROM payments
    `).get() as { upi: number; cash: number; wallet: number; total: number; count: number };

    const recentMethodPayments = db.prepare(`
      SELECT p.id, p.payment_ref, p.amount, p.method, p.upi_ref, p.notes, p.paid_at,
             i.invoice_no, f.name as farmer_name, f.farmer_code
      FROM payments p
      JOIN invoices i ON i.id = p.invoice_id
      JOIN farmers f ON f.id = p.farmer_id
      WHERE strftime('%Y-%m', p.paid_at) = ?
      ORDER BY p.paid_at DESC, p.id DESC
      LIMIT 20
    `).all(selectedMonth);

    const outstandingDues = (db.prepare(`
      SELECT COALESCE(SUM(balance_amount), 0) as s FROM invoices WHERE status IN ('UNPAID','PARTIAL')
    `).get() as { s: number }).s;

    const dieselExpense = (db.prepare("SELECT COALESCE(SUM(total_cost), 0) as s FROM diesel_records").get() as { s: number }).s;
    const maintenanceExpense = (db.prepare("SELECT COALESCE(SUM(total_cost), 0) as s FROM maintenance_records").get() as { s: number }).s;
    const breakdownExpense = (db.prepare("SELECT COALESCE(SUM(repair_cost), 0) as s FROM breakdowns").get() as { s: number }).s;
    const totalMaintenanceExpense = maintenanceExpense + breakdownExpense;
    const operatorWages = (db.prepare("SELECT COALESCE(SUM(gross_wage), 0) as s FROM operator_wages").get() as { s: number }).s;
    const totalOperatingExpenses = dieselExpense + totalMaintenanceExpense + operatorWages;

    const machineProfitability = db.prepare(`
      SELECT
        e.id, e.asset_code, e.name, e.status, e.engine_hours,
        ec.name as category_name,
        COALESCE((SELECT SUM(j.actual_hours) FROM job_executions j WHERE j.equipment_id = e.id), 0) as job_hours,
        COALESCE((SELECT COUNT(*) FROM job_executions j WHERE j.equipment_id = e.id), 0) as job_count,
        COALESCE((SELECT SUM(inv.total_amount) FROM invoices inv JOIN job_executions j ON j.id = inv.job_id WHERE j.equipment_id = e.id), 0) as revenue,
        COALESCE((SELECT SUM(d.total_cost) FROM diesel_records d WHERE d.equipment_id = e.id), 0) as diesel_cost,
        COALESCE((SELECT SUM(m.total_cost) FROM maintenance_records m WHERE m.equipment_id = e.id), 0) +
        COALESCE((SELECT SUM(b.repair_cost) FROM breakdowns b WHERE b.equipment_id = e.id), 0) as maintenance_cost
      FROM equipment e
      JOIN equipment_categories ec ON ec.id = e.category_id
      ORDER BY revenue DESC, e.asset_code ASC
    `).all() as Array<{
      id: number; asset_code: string; name: string; status: string; engine_hours: number;
      category_name: string; job_hours: number; job_count: number;
      revenue: number; diesel_cost: number; maintenance_cost: number;
    }>;

    const enrichedMachines = machineProfitability.map((m) => ({
      ...m,
      profit: m.revenue - m.diesel_cost - m.maintenance_cost,
    }));

    const mostProfitable = enrichedMachines.length > 0
      ? [...enrichedMachines].sort((a, b) => b.profit - a.profit)[0]
      : null;

    const leastUtilized = enrichedMachines.length > 0
      ? [...enrichedMachines].sort((a, b) => a.job_hours - b.job_hours || a.engine_hours - b.engine_hours)[0]
      : null;

    const utilizationPct = eqStats.total > 0
      ? Math.round(((eqStats.rented || 0) / eqStats.total) * 100)
      : 0;

    const breakdownAlerts = db.prepare(`
      SELECT b.*, e.asset_code, e.name as equipment_name, m.name as mechanic_name
      FROM breakdowns b
      JOIN equipment e ON e.id = b.equipment_id
      LEFT JOIN mechanics m ON m.id = b.mechanic_id
      WHERE b.status != 'RESOLVED'
      ORDER BY b.reported_at DESC
    `).all();

    const criticalMaintenanceAlerts = db.prepare(`
      SELECT id, asset_code, name, engine_hours, last_service_hours, service_interval_hours,
             (engine_hours - last_service_hours) as hours_since_service
      FROM equipment
      WHERE (engine_hours - last_service_hours) >= (service_interval_hours * 0.85)
      ORDER BY (engine_hours - last_service_hours) DESC
    `).all();

    const dieselAnomalies = db.prepare(`
      SELECT d.*, e.asset_code, e.name as equipment_name, o.name as operator_name
      FROM diesel_records d
      JOIN equipment e ON e.id = d.equipment_id
      LEFT JOIN operators o ON o.id = d.operator_id
      WHERE d.anomaly_flagged = 1
      ORDER BY d.created_at DESC LIMIT 10
    `).all();

    const latestRainfall = db.prepare(`
      SELECT r.*, v.name as village_name
      FROM rainfall_records r
      LEFT JOIN villages v ON v.id = r.village_id
      ORDER BY r.reading_date DESC, r.id DESC LIMIT 1
    `).get() ?? null;

    const subsidySummary = db.prepare(`
      SELECT
        COALESCE(SUM(claim_amount), 0) as total_claimed,
        COALESCE(SUM(received_amount), 0) as total_received,
        COALESCE(SUM(claim_amount - received_amount), 0) as receivable
      FROM subsidy_claims
      WHERE status != 'REJECTED'
    `).get() as { total_claimed: number; total_received: number; receivable: number };

    const loanSummary = db.prepare(`
      SELECT COUNT(*) as active_loans,
             COALESCE(SUM(emi_amount), 0) as monthly_emi,
             COALESCE(SUM(emi_amount * paid_emis), 0) as total_emi_paid
      FROM loans WHERE status = 'ACTIVE'
    `).get() as { active_loans: number; monthly_emi: number; total_emi_paid: number };

    const profitWithoutOperator = totalRevenue - dieselExpense - totalMaintenanceExpense;
    const operatingProfit = profitWithoutOperator - operatorWages;
    const loanEmiPaid = loanSummary.total_emi_paid || 0;
    const cashRemaining = operatingProfit - loanEmiPaid;

    // Growth & Profit comparison breakdown for chart
    const growthBreakdownChart = [
      { label: "Total Revenue", amount: totalRevenue },
      { label: "Diesel", amount: dieselExpense },
      { label: "Maintenance", amount: totalMaintenanceExpense },
      { label: "Op. Wages", amount: operatorWages },
      { label: "Profit (No Op.)", amount: profitWithoutOperator },
      { label: "Profit (With Op.)", amount: operatingProfit },
      { label: "Loan EMI", amount: loanEmiPaid },
      { label: "Cash Remaining", amount: cashRemaining },
    ];

    const recentUpdates = db.prepare(`
      SELECT id, title, message, category, created_at
      FROM notifications
      WHERE role_target IN ('OWNER', 'ALL') OR user_id = ?
      ORDER BY created_at DESC LIMIT 12
    `).all(auth.userId);

    const toolSummary = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as available,
        SUM(CASE WHEN status = 'RENTED' THEN 1 ELSE 0 END) as rented,
        SUM(CASE WHEN status = 'MISSING' THEN 1 ELSE 0 END) as missing
      FROM tool_inventory
    `).get() as { total: number; available: number; rented: number; missing: number };

    const lowStockParts = db.prepare(`
      SELECT * FROM spare_parts WHERE stock_qty <= min_stock_qty ORDER BY stock_qty ASC
    `).all();

    // Revenue trend series (real DB rows grouped by day)
    const dailySeries = db.prepare(`
      SELECT date(paid_at) as period, SUM(amount) as revenue
      FROM payments
      GROUP BY date(paid_at)
      ORDER BY period ASC
      LIMIT 30
    `).all() as Array<{ period: string; revenue: number }>;

    const monthlySeries = db.prepare(`
      SELECT strftime('%Y-%m', paid_at) as period, SUM(amount) as revenue
      FROM payments
      GROUP BY strftime('%Y-%m', paid_at)
      ORDER BY period ASC
      LIMIT 12
    `).all() as Array<{ period: string; revenue: number }>;

    const weeklySeries = db.prepare(`
      SELECT strftime('%Y-W%W', paid_at) as period, SUM(amount) as revenue
      FROM payments
      GROUP BY strftime('%Y-W%W', paid_at)
      ORDER BY period ASC
      LIMIT 12
    `).all() as Array<{ period: string; revenue: number }>;

    const seasonalSeries = db.prepare(`
      SELECT
        CASE
          WHEN CAST(strftime('%m', paid_at) AS INTEGER) BETWEEN 6 AND 10 THEN 'Kharif (Soybean)'
          WHEN CAST(strftime('%m', paid_at) AS INTEGER) IN (11,12,1,2,3) THEN 'Rabi (Wheat)'
          ELSE 'Zaid / Summer'
        END as period,
        SUM(amount) as revenue
      FROM payments
      GROUP BY period
    `).all() as Array<{ period: string; revenue: number }>;

    const villageDues = db.prepare(`
      SELECT v.name as village_name, COUNT(DISTINCT f.id) as farmers_count,
             COALESCE(SUM(i.balance_amount), 0) as due_amount
      FROM invoices i
      JOIN farmers f ON f.id = i.farmer_id
      JOIN villages v ON v.id = f.village_id
      WHERE i.status IN ('UNPAID','PARTIAL')
      GROUP BY v.id
      ORDER BY due_amount DESC
      LIMIT 15
    `).all();

    // Multi-year ERP history & growth rollups (100% live DB rows)
    const yearsRows = db.prepare(`
      SELECT DISTINCT yr FROM (
        SELECT strftime('%Y', paid_at) as yr FROM payments WHERE paid_at IS NOT NULL
        UNION SELECT strftime('%Y', preferred_date) as yr FROM bookings WHERE preferred_date IS NOT NULL
        UNION SELECT strftime('%Y', created_at) as yr FROM job_executions WHERE created_at IS NOT NULL
        UNION SELECT strftime('%Y', issued_at) as yr FROM invoices WHERE issued_at IS NOT NULL
      ) WHERE yr IS NOT NULL ORDER BY yr DESC
    `).all() as Array<{ yr: string }>;
    const availableYears = Array.from(new Set([currentYear, ...yearsRows.map((r) => r.yr)])).sort((a, b) => b.localeCompare(a));

    const payByYear = db.prepare(`
      SELECT strftime('%Y', paid_at) as year, COALESCE(SUM(amount), 0) as revenue, COUNT(*) as payment_count
      FROM payments WHERE paid_at IS NOT NULL GROUP BY year ORDER BY year ASC
    `).all() as Array<{ year: string; revenue: number; payment_count: number }>;
    const bookByYear = db.prepare(`
      SELECT strftime('%Y', preferred_date) as year, COUNT(*) as bookings
      FROM bookings WHERE preferred_date IS NOT NULL GROUP BY year
    `).all() as Array<{ year: string; bookings: number }>;
    const jobsByYear = db.prepare(`
      SELECT strftime('%Y', created_at) as year, COUNT(*) as jobs, COALESCE(SUM(area_covered_acres), 0) as acres, COALESCE(SUM(actual_hours), 0) as hours
      FROM job_executions WHERE created_at IS NOT NULL GROUP BY year
    `).all() as Array<{ year: string; jobs: number; acres: number; hours: number }>;
    const expByYear = db.prepare(`
      SELECT year, SUM(expense) as expense FROM (
        SELECT strftime('%Y', created_at) as year, COALESCE(total_cost, 0) as expense FROM diesel_records WHERE created_at IS NOT NULL
        UNION ALL SELECT strftime('%Y', service_date) as year, COALESCE(total_cost, 0) as expense FROM maintenance_records WHERE service_date IS NOT NULL
        UNION ALL SELECT strftime('%Y', reported_at) as year, COALESCE(repair_cost, 0) as expense FROM breakdowns WHERE reported_at IS NOT NULL
        UNION ALL SELECT strftime('%Y', created_at) as year, COALESCE(gross_wage, 0) as expense FROM operator_wages WHERE created_at IS NOT NULL
      ) GROUP BY year
    `).all() as Array<{ year: string; expense: number }>;

    const yearlySeries = [...availableYears].sort((a, b) => a.localeCompare(b)).map((yr) => {
      const revenue = payByYear.find((r) => r.year === yr)?.revenue || 0;
      const expenses = expByYear.find((r) => r.year === yr)?.expense || 0;
      const bk = bookByYear.find((r) => r.year === yr)?.bookings || 0;
      const jb = jobsByYear.find((r) => r.year === yr);
      return {
        year: yr,
        revenue,
        expenses,
        profit: revenue - expenses,
        bookings: bk,
        jobs: jb?.jobs || 0,
        acres: Number((jb?.acres || 0).toFixed(1)),
        hours: Number((jb?.hours || 0).toFixed(1)),
      };
    });

    const categoryRevenue = db.prepare(`
      SELECT ec.name as category, ec.code,
             COUNT(DISTINCT b.id) as bookings,
             COALESCE(SUM(inv.total_amount), 0) as revenue
      FROM equipment_categories ec
      LEFT JOIN bookings b ON b.category_id = ec.id ${isYearFiltered ? "AND strftime('%Y', b.preferred_date) = ?" : ""}
      LEFT JOIN job_executions j ON j.booking_id = b.id
      LEFT JOIN invoices inv ON inv.job_id = j.id
      GROUP BY ec.id
      ORDER BY revenue DESC, bookings DESC
    `).all(...(isYearFiltered ? [selectedYear] : [])) as Array<{ category: string; code: string; bookings: number; revenue: number }>;

    let overdueTools = 0;
    try {
      overdueTools = (db.prepare("SELECT COUNT(*) as c FROM tool_rentals WHERE status = 'RENTED' AND expected_return_date < date('now')").get() as { c: number }).c;
    } catch { overdueTools = 0; }
    let pendingLeaves = 0;
    try {
      pendingLeaves = (db.prepare("SELECT COUNT(*) as c FROM operator_leaves WHERE status = 'PENDING'").get() as { c: number }).c;
    } catch { pendingLeaves = 0; }
    const activeJobsCount = (db.prepare("SELECT COUNT(*) as c FROM job_executions WHERE status IN ('ASSIGNED','ACCEPTED','ON_THE_WAY','IN_PROGRESS','STUCK_IN_SOIL','PAUSED')").get() as { c: number }).c;

    const liveOps = {
      activeJobs: activeJobsCount,
      queuedBookings: bookingStats.pending || 0,
      openBreakdowns: breakdownAlerts.length,
      overdueTools,
      pendingLeaves,
    };

    return NextResponse.json({
      kpis: {
        totalFarmers,
        totalVillages,
        totalEquipment: eqStats.total || 0,
        availableEquipment: eqStats.available || 0,
        rentedEquipment: eqStats.rented || 0,
        breakdownEquipment: eqStats.breakdown || 0,
        maintenanceEquipment: eqStats.maintenance || 0,
        activeBookings: bookingStats.active || 0,
        pendingBookings: bookingStats.pending || 0,
        completedBookings: bookingStats.completed || 0,
        totalBookings: bookingStats.total || 0,
        todayRevenue,
        monthlyRevenue,
        totalRevenue,
        outstandingDues,
        dieselExpense,
        maintenanceExpense: totalMaintenanceExpense,
        operatorWages,
        totalOperatingExpenses,
        profitWithoutOperator,
        operatingProfit,
        loanEmiPaid,
        cashRemaining,
        utilizationPct,
      },
      growthBreakdownChart,
      recentUpdates,
      mostProfitable,
      leastUtilized,
      machineProfitability: enrichedMachines,
      breakdownAlerts,
      criticalMaintenanceAlerts,
      dieselAnomalies,
      latestRainfall,
      subsidySummary,
      loanSummary,
      toolSummary,
      lowStockParts,
      villageDues,
      paymentMethodBreakdown: {
        selectedMonth,
        monthly: methodStatsMonth,
        allTime: methodStatsAll,
        recentMonthPayments: recentMethodPayments,
      },
      charts: {
        daily: dailySeries,
        weekly: weeklySeries,
        monthly: monthlySeries,
        seasonal: seasonalSeries,
      },
      selectedYear,
      availableYears,
      yearlySeries,
      categoryRevenue,
      liveOps,
    });
  } catch (err) {
    console.error("Dashboard owner error:", err);
    return NextResponse.json({ error: "Failed to load dashboard metrics" }, { status: 500 });
  }
}
