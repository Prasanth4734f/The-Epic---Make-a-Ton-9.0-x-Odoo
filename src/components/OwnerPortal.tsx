"use client";

import React, { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity, AlertTriangle, BarChart3, Bell, Boxes, CalendarCheck2,
  CreditCard, Download, FileSpreadsheet, FileText, Fuel, IndianRupee,
  Landmark, LayoutDashboard, ListOrdered, MapPin, Plus, ReceiptText,
  Settings, Tractor, TrendingUp, Users, Wallet, Wrench,
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { PortalShell, type NavItem } from "./PortalShell";
import { EmptyState, Modal, StatCard, StatusBadge, Toast } from "./ui";
import { EQUIPMENT_IMAGES, formatDate, formatDateTime, formatINR } from "@/lib/constants";
import { exportToExcel, exportToPDF } from "@/lib/exportReports";

interface UserInfo {
  userId: number;
  name: string;
  email: string;
  role: string;
}

const OWNER_NAV: NavItem[] = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "equipment", label: "Equipments", icon: Tractor },
  { id: "analytics", label: "Profit & Analytics", icon: BarChart3 },
  { id: "finance", label: "Finance & Dues", icon: IndianRupee },
  { id: "loans", label: "Loans & Subsidies", icon: Landmark },
  { id: "reports", label: "Export Reports", icon: FileText },
  { id: "settings", label: "Settings", icon: Settings },
];

const PIE_COLORS = ["#1D5637", "#A3E635", "#C26D2D", "#DC2626"];

export function OwnerPortal({ user }: { user: UserInfo }) {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [chartPeriod, setChartPeriod] = useState<"daily" | "weekly" | "monthly" | "seasonal">("monthly");
  const [execView, setExecView] = useState<"growth" | "cashflow" | "categories" | "fleet">("growth");
  const [selectedMonth, setSelectedMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [liveSync, setLiveSync] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  // Live DB state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [dash, setDash] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [farmers, setFarmers] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bookings, setBookings] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [equipment, setEquipment] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [operators, setOperators] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [jobs, setJobs] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [invoices, setInvoices] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [payments, setPayments] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [wages, setWages] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [loans, setLoans] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [subsidies, setSubsidies] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [maint, setMaint] = useState<any>({ breakdowns: [], records: [], serviceAlerts: [], spareParts: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [audit, setAudit] = useState<any>({ logs: [], dieselRecords: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [notifications, setNotifications] = useState<any[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});

  // Modals
  const [subsidyModal, setSubsidyModal] = useState(false);
  const [loanModal, setLoanModal] = useState(false);
  const [eqCategoryFilter, setEqCategoryFilter] = useState<string>("ALL");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [selectedEq, setSelectedEq] = useState<any>(null);
  const [subForm, setSubForm] = useState({ equipment_id: "", scheme_name: "SMAM 40% Harvester Subsidy", claim_pct: "40", equipment_cost: "2500000", application_ref: "" });
  const [loanForm, setLoanForm] = useState({ equipment_id: "", lender_name: "SBI Agri Finance", loan_account_no: "", principal_amount: "1500000", interest_rate_pct: "8.5", emi_amount: "32000", total_emis: "60", next_due_date: new Date().toISOString().slice(0, 10) });

  const loadAll = useCallback(async () => {
    try {
      const [dRes, fRes, bRes, eRes, oRes, jRes, iRes, wRes, lRes, mRes, aRes, nRes, metaRes] = await Promise.all([
        fetch(`/api/dashboard/owner?month=${encodeURIComponent(selectedMonth)}&year=${encodeURIComponent(selectedYear)}`),
        fetch("/api/farmers"),
        fetch("/api/bookings"),
        fetch("/api/equipment"),
        fetch("/api/operators"),
        fetch("/api/jobs"),
        fetch("/api/finance/invoices"),
        fetch("/api/finance/wages"),
        fetch("/api/finance/loans"),
        fetch("/api/maintenance"),
        fetch("/api/audit"),
        fetch("/api/notifications"),
        fetch("/api/meta"),
      ]);
      if (dRes.ok) setDash(await dRes.json());
      if (fRes.ok) setFarmers((await fRes.json()).farmers || []);
      if (bRes.ok) setBookings((await bRes.json()).bookings || []);
      if (eRes.ok) setEquipment((await eRes.json()).equipment || []);
      if (oRes.ok) setOperators((await oRes.json()).operators || []);
      if (jRes.ok) setJobs((await jRes.json()).jobs || []);
      if (iRes.ok) {
        const invData = await iRes.json();
        setInvoices(invData.invoices || []);
        setPayments(invData.payments || []);
      }
      if (wRes.ok) setWages((await wRes.json()).wages || []);
      if (lRes.ok) {
        const lData = await lRes.json();
        setLoans(lData.loans || []);
        setSubsidies(lData.subsidies || []);
      }
      if (mRes.ok) setMaint(await mRes.json());
      if (aRes.ok) setAudit(await aRes.json());
      if (nRes.ok) setNotifications((await nRes.json()).notifications || []);
      if (metaRes.ok) setSettings((await metaRes.json()).settings || {});
      setLastSyncedAt(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch {
      setToast({ msg: "Failed to refresh dashboard data", type: "error" });
    }
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    if (!liveSync) return;
    const t = window.setInterval(() => {
      loadAll();
    }, 15000);
    return () => window.clearInterval(t);
  }, [liveSync, loadAll]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const payWage = async (wageId: number) => {
    const res = await fetch("/api/finance/wages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wage_id: wageId }),
    });
    if (res.ok) {
      setToast({ msg: "Operator wage marked PAID", type: "success" });
      loadAll();
    }
  };

  const createSubsidy = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/finance/subsidies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subForm),
    });
    if (res.ok) {
      setSubsidyModal(false);
      setToast({ msg: "Subsidy claim recorded (separated from received income)", type: "success" });
      loadAll();
    } else {
      const d = await res.json();
      setToast({ msg: d.error || "Failed", type: "error" });
    }
  };

  const updateSubsidyStatus = async (id: number, status: string, amount?: number) => {
    const res = await fetch("/api/finance/subsidies", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, received_amount: amount }),
    });
    if (res.ok) {
      setToast({ msg: `Subsidy updated to ${status}`, type: "success" });
      loadAll();
    }
  };

  const createLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/finance/loans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loanForm),
    });
    if (res.ok) {
      setLoanModal(false);
      setToast({ msg: "Loan added to tracker", type: "success" });
      loadAll();
    }
  };

  const payLoanEmi = async (loanId: number) => {
    const res = await fetch("/api/finance/loans", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loan_id: loanId }),
    });
    if (res.ok) {
      setToast({ msg: "EMI payment recorded", type: "success" });
      loadAll();
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/meta", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) setToast({ msg: "Settings saved to database", type: "success" });
  };

  const kpis = dash?.kpis;
  const chartData = dash?.charts?.[chartPeriod] || [];
  const fleetPie = kpis ? [
    { name: "Available", value: kpis.availableEquipment },
    { name: "Rented", value: kpis.rentedEquipment },
    { name: "Maintenance", value: kpis.maintenanceEquipment },
    { name: "Breakdown", value: kpis.breakdownEquipment },
  ].filter((d) => d.value > 0) : [];

  const q = search.trim().toLowerCase();
  const matchQ = (...vals: unknown[]) =>
    !q || vals.some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
  const fFarmers = farmers.filter((f: any) => matchQ(f.farmer_code, f.name, f.village_name, f.phone));
  const fBookings = bookings.filter((b: any) => matchQ(b.booking_code, b.farmer_name, b.village_name, b.category_name, b.allocated_asset_code, b.allocated_operator_name, b.preferred_date, b.status));
  const fEquipment = equipment.filter((e: any) => matchQ(e.asset_code, e.name, e.category_name, e.model, e.registration_no, e.status));
  const fOperators = operators.filter((o: any) => matchQ(o.operator_code, o.name, o.phone, o.status));
  const fJobs = jobs.filter((j: any) => matchQ(j.job_code, j.booking_code, j.farmer_name, j.village_name, j.asset_code, j.operator_name, j.category_name, j.status));
  const fInvoices = invoices.filter((i: any) => matchQ(i.invoice_no, i.farmer_name, i.village_name, i.asset_code, i.job_code, i.status));
  const fPayments = payments.filter((p: any) => matchQ(p.payment_ref, p.invoice_no, p.farmer_name, p.method));
  const fWages = wages.filter((w: any) => matchQ(w.operator_name, w.job_code, w.work_date, w.paid_status));
  const fBreakdowns = (maint.breakdowns || []).filter((b: any) => matchQ(b.breakdown_code, b.asset_code, b.description, b.mechanic_name, b.status));
  const fMaintRecords = (maint.records || []).filter((r: any) => matchQ(r.asset_code, r.service_type, r.service_date));
  const fAuditLogs = (audit.logs || []).filter((l: any) => matchQ(l.action, l.actor_name, l.details));

  return (
    <PortalShell
      roleTitle="Owner / Super Admin"
      roleSubtitle="Dharti Agri Rentals · Executive BI"
      userName={user.name}
      userEmail={user.email}
      navItems={OWNER_NAV}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* DASHBOARD */}
      {activeTab === "dashboard" && (
        <div className="space-y-5">
          {/* Interactive Spline 3D + Executive Command Hero */}
          <div className="relative rounded-2xl overflow-hidden bg-forest-950 text-white shadow-card-3d grid grid-cols-1 lg:grid-cols-12 border border-forest-800">
            <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4 relative z-10">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-limeaccent-300">Indore Region · 3D Live Analytics</span>
                  {(() => {
                    const ys = dash?.yearlySeries || [];
                    if (ys.length < 2) return null;
                    const curr = ys[ys.length - 1];
                    const prev = ys[ys.length - 2];
                    const pct = prev.revenue > 0 ? (((curr.revenue - prev.revenue) / prev.revenue) * 100).toFixed(1) : "0";
                    return (
                      <span className="px-2 py-0.5 rounded-full bg-limeaccent-400/20 border border-limeaccent-400/40 text-[10px] font-bold text-limeaccent-300">
                        +{pct}% YoY ({prev.year} → {curr.year})
                      </span>
                    );
                  })()}
                </div>
                <h2 className="font-display font-bold text-2xl sm:text-3xl mt-1.5 tracking-tight">Dharti Agri Rentals — Executive Overview</h2>
                <p className="text-xs text-forest-100/80 mt-1.5 max-w-lg">
                  Interactive 4-year financial growth, live fleet operations, and real-time profitability across 40 Indore villages.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLiveSync((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    liveSync
                      ? "bg-emerald-900/80 border-limeaccent-400/50 text-limeaccent-300"
                      : "bg-forest-800 border-forest-700 text-forest-100/80"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${liveSync ? "bg-limeaccent-400 animate-pulse" : "bg-charcoal-400"}`} />
                  {liveSync ? "Live 15s" : "Paused"}{lastSyncedAt ? ` · ${lastSyncedAt}` : ""}
                </button>
                <button onClick={() => setActiveTab("reports")} className="dharti-btn-lime">
                  <Download className="w-4 h-4" /> Export Reports
                </button>
                <button onClick={loadAll} className="rounded-xl bg-forest-800 border border-forest-700 px-3.5 py-2 text-xs font-semibold hover:bg-forest-700 transition">
                  Refresh
                </button>
              </div>
            </div>
            <div className="lg:col-span-5 relative min-h-[210px] lg:min-h-[230px] bg-[#091810] border-t lg:border-t-0 lg:border-l border-forest-800/80">
              <iframe
                src="https://my.spline.design/dhartianalyticshub-f3UH2EzTz70NrtptrpRynY0q/"
                title="DHARTI 3D Analytics Hub"
                className="w-full h-full min-h-[210px] border-0"
                loading="lazy"
              />
              <span className="pointer-events-none absolute bottom-2 right-2.5 rounded-full bg-black/50 backdrop-blur px-2.5 py-0.5 text-[10px] font-semibold text-limeaccent-200 border border-white/10">
                Interactive 3D · Drag to orbit
              </span>
            </div>
          </div>

          {/* ERP Year Selector + Live Operations Command Board */}
          <div className="dharti-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-forest-900">ERP Live Operations Board</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Real-Time SQLite + Supabase</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-charcoal-500 mr-1">History Year:</span>
                {["ALL", ...(dash?.availableYears || [])].map((yr: string) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedYear(yr)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                      selectedYear === yr
                        ? "bg-forest-900 text-limeaccent-300 border-forest-900"
                        : "bg-cream-50 text-charcoal-700 border-cream-300 hover:bg-cream-200"
                    }`}
                  >
                    {yr === "ALL" ? "All Years" : yr}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: "Active Jobs", val: dash?.liveOps?.activeJobs ?? 0, tone: "bg-forest-50 border-forest-200 text-forest-900" },
                { label: "Fair Queue", val: dash?.liveOps?.queuedBookings ?? 0, tone: "bg-limeaccent-50 border-limeaccent-300 text-forest-950" },
                { label: "Open Breakdowns", val: dash?.liveOps?.openBreakdowns ?? 0, tone: (dash?.liveOps?.openBreakdowns ?? 0) > 0 ? "bg-red-50 border-red-300 text-red-900" : "bg-cream-50 border-cream-200 text-charcoal-800" },
                { label: "Overdue Tools", val: dash?.liveOps?.overdueTools ?? 0, tone: (dash?.liveOps?.overdueTools ?? 0) > 0 ? "bg-amber-50 border-amber-300 text-amber-950" : "bg-cream-50 border-cream-200 text-charcoal-800" },
                { label: "Pending Leaves", val: dash?.liveOps?.pendingLeaves ?? 0, tone: (dash?.liveOps?.pendingLeaves ?? 0) > 0 ? "bg-sky-50 border-sky-300 text-sky-900" : "bg-cream-50 border-cream-200 text-charcoal-800" },
              ].map((tile) => (
                <div key={tile.label} className={`rounded-xl border px-3 py-2.5 flex items-center justify-between ${tile.tone}`}>
                  <span className="text-[11px] font-semibold">{tile.label}</span>
                  <span className="font-display font-extrabold text-lg leading-none">{tile.val}</span>
                </div>
              ))}
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="grid grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <StatCard label="Total Revenue" value={formatINR(kpis?.totalRevenue)} sublabel={`Today: ${formatINR(kpis?.todayRevenue)} · Dues: ${formatINR(kpis?.outstandingDues)}`} icon={IndianRupee} accent="lime" />
            <StatCard label="Net Profit" value={formatINR(kpis?.operatingProfit)} sublabel={`Expenses: ${formatINR(kpis?.totalOperatingExpenses)}`} icon={TrendingUp} accent="forest" />
            <StatCard label="Active / Queue" value={`${kpis?.activeBookings ?? 0} / ${kpis?.pendingBookings ?? 0}`} sublabel={`${kpis?.totalFarmers ?? 0} farmers · ${kpis?.totalVillages ?? 40} villages`} icon={CalendarCheck2} accent="forest" />
            <StatCard label="Fleet Utilization" value={`${kpis?.utilizationPct ?? 0}%`} sublabel={`${kpis?.availableEquipment ?? 0} of ${kpis?.totalEquipment ?? 0} ready`} icon={Activity} accent={kpis?.breakdownEquipment > 0 ? "red" : "lime"} />
          </motion.div>

          {/* Single Focused Executive Chart Board (Tabbed + Animated with Framer Motion) */}
          <div className="dharti-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">
                  {execView === "growth" ? "All-Years Growth Trend"
                    : execView === "cashflow" ? "Profit & Cash Flow Breakdown"
                    : execView === "categories" ? "Revenue by Machine Type"
                    : "Live Fleet Status"}
                </h3>
                <p className="text-xs text-charcoal-500">
                  {execView === "growth" ? "Revenue vs Expenses vs Net Profit across 2023–2026"
                    : execView === "cashflow" ? "Revenue, diesel, maintenance, operator wages, and cash remaining"
                    : execView === "categories" ? (selectedYear === "ALL" ? "All-years revenue share by equipment category" : `${selectedYear} category share`)
                    : `${kpis?.totalEquipment ?? 0} total machines across Indore`}
                </p>
              </div>
              <div className="flex flex-wrap rounded-xl bg-cream-200 p-1 gap-0.5">
                {([
                  { id: "growth", label: "Growth" },
                  { id: "cashflow", label: "Cash Flow" },
                  { id: "categories", label: "Categories" },
                  { id: "fleet", label: "Fleet" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setExecView(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      execView === tab.id ? "bg-forest-900 text-limeaccent-300 shadow-sm" : "text-charcoal-600 hover:text-forest-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={execView + selectedYear}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
              >
                {execView === "growth" && (
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={dash?.yearlySeries || []}>
                        <defs>
                          <linearGradient id="erpRevGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#1D5637" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#1D5637" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="erpProfitGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#84CC16" stopOpacity={0.4} />
                            <stop offset="95%" stopColor="#84CC16" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E1E5D6" />
                        <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(v: number) => formatINR(v)} />
                        <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#1D5637" strokeWidth={2.5} fill="url(#erpRevGrad)" />
                        <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#C26D2D" strokeWidth={2} fillOpacity={0} />
                        <Area type="monotone" dataKey="profit" name="Net Profit" stroke="#65A30D" strokeWidth={2.5} fill="url(#erpProfitGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {execView === "cashflow" && (
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dash?.growthBreakdownChart || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E1E5D6" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(v: number) => formatINR(v)} />
                        <Bar dataKey="amount" fill="#1D5637" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {execView === "categories" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={(dash?.categoryRevenue || []).filter((c: { revenue: number; bookings: number }) => c.revenue > 0 || c.bookings > 0).map((c: { category: string; revenue: number; bookings: number }) => ({ name: c.category, value: c.revenue > 0 ? c.revenue : c.bookings }))}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={56}
                            outerRadius={90}
                            paddingAngle={3}
                          >
                            {(dash?.categoryRevenue || []).map((_: unknown, idx: number) => (
                              <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v: number) => v >= 100 ? formatINR(v) : `${v} booking(s)`} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-2 text-xs">
                      {(dash?.categoryRevenue || []).map((c: { category: string; bookings: number; revenue: number }, idx: number) => (
                        <div key={c.category} className="flex items-center justify-between p-2.5 rounded-xl bg-cream-50 border border-cream-200">
                          <span className="flex items-center gap-2 font-semibold text-charcoal-800">
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                            {c.category}
                          </span>
                          <span className="font-bold text-forest-900">{formatINR(c.revenue)} <span className="text-[10px] font-normal text-charcoal-500">({c.bookings} bk)</span></span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {execView === "fleet" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={fleetPie} dataKey="value" nameKey="name" innerRadius={56} outerRadius={90} paddingAngle={3}>
                            {fleetPie.map((_, idx) => (
                              <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      {fleetPie.map((f, idx) => (
                        <div key={f.name} className="p-3 rounded-xl bg-cream-50 border border-cream-200">
                          <div className="flex items-center gap-1.5 text-charcoal-600 font-semibold">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                            {f.name}
                          </div>
                          <div className="font-display font-extrabold text-2xl text-forest-900 mt-1">{f.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Collections by Payment Method (UPI vs Cash vs Wallet) */}
          <div className="dharti-card p-5 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">Collections by Payment Method (UPI vs Cash vs Wallet)</h3>
                <p className="text-xs text-charcoal-500">Track total farmer payments collected via UPI, Cash (Operator / Manager), and Wallet for any month or all time</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-charcoal-600">Month:</label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value || new Date().toISOString().slice(0, 7))}
                  className="dharti-input py-1.5 px-2.5 text-xs w-auto"
                />
                <button
                  type="button"
                  onClick={() => setSelectedMonth(new Date().toISOString().slice(0, 7))}
                  className="px-2.5 py-1.5 rounded-xl bg-forest-50 border border-forest-200 text-forest-800 text-xs font-bold hover:bg-forest-100"
                >
                  This Month
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-indigo-800">UPI Collected ({selectedMonth})</span>
                  <CreditCard className="w-4 h-4 text-indigo-700" />
                </div>
                <div className="font-display font-extrabold text-2xl text-indigo-950">
                  {formatINR(dash?.paymentMethodBreakdown?.monthly?.upi ?? 0)}
                </div>
                <div className="text-[11px] text-indigo-700 font-semibold">
                  All-Time UPI: {formatINR(dash?.paymentMethodBreakdown?.allTime?.upi ?? 0)}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-emerald-800">Cash Collected ({selectedMonth})</span>
                  <IndianRupee className="w-4 h-4 text-emerald-700" />
                </div>
                <div className="font-display font-extrabold text-2xl text-emerald-950">
                  {formatINR(dash?.paymentMethodBreakdown?.monthly?.cash ?? 0)}
                </div>
                <div className="text-[11px] text-emerald-800 font-semibold">
                  All-Time Cash: {formatINR(dash?.paymentMethodBreakdown?.allTime?.cash ?? 0)}
                  {(dash?.paymentMethodBreakdown?.monthly?.cash_operator > 0 || dash?.paymentMethodBreakdown?.monthly?.cash_manager > 0) && (
                    <span className="block text-[10px] text-emerald-700 mt-0.5">
                      Op: {formatINR(dash.paymentMethodBreakdown.monthly.cash_operator)} · Mgr: {formatINR(dash.paymentMethodBreakdown.monthly.cash_manager)}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-amber-800">Wallet Collected ({selectedMonth})</span>
                  <Wallet className="w-4 h-4 text-amber-700" />
                </div>
                <div className="font-display font-extrabold text-2xl text-amber-950">
                  {formatINR(dash?.paymentMethodBreakdown?.monthly?.wallet ?? 0)}
                </div>
                <div className="text-[11px] text-amber-800 font-semibold">
                  All-Time Wallet: {formatINR(dash?.paymentMethodBreakdown?.allTime?.wallet ?? 0)}
                </div>
              </div>
            </div>

            {(dash?.paymentMethodBreakdown?.recentMonthPayments || []).length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-cream-200">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                    <tr>
                      <th className="text-left px-3 py-2">Date</th>
                      <th className="text-left px-3 py-2">Farmer</th>
                      <th className="text-left px-3 py-2">Invoice</th>
                      <th className="text-left px-3 py-2">Method</th>
                      <th className="text-left px-3 py-2">Ref / Notes</th>
                      <th className="text-right px-3 py-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {(dash?.paymentMethodBreakdown?.recentMonthPayments || []).map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 text-charcoal-500">{formatDateTime(p.paid_at)}</td>
                        <td className="px-3 py-2 font-semibold">{p.farmer_name}</td>
                        <td className="px-3 py-2 font-mono">{p.invoice_no}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            p.method === "UPI" ? "bg-indigo-100 text-indigo-800"
                              : p.method === "CASH" ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                          }`}>
                            {p.method}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-charcoal-600">{p.upi_ref || p.notes || p.payment_ref}</td>
                        <td className="px-3 py-2 text-right font-bold text-forest-900">{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-charcoal-500 py-2">No payments recorded in {selectedMonth}.</div>
            )}
          </div>

          {/* Most Profitable & Least Utilized */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="dharti-card p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-forest-700 mb-2">Most Profitable Machine</div>
              {dash?.mostProfitable ? (
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-display font-bold text-lg text-charcoal-900">{dash.mostProfitable.asset_code} — {dash.mostProfitable.name}</div>
                    <div className="text-xs text-charcoal-500 mt-1">
                      Revenue: {formatINR(dash.mostProfitable.revenue)} · Jobs: {dash.mostProfitable.job_count} · Hours: {dash.mostProfitable.job_hours}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-charcoal-500">Net Profit</div>
                    <div className="font-display font-extrabold text-xl text-forest-700">{formatINR(dash.mostProfitable.profit)}</div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-charcoal-500">No machine activity yet.</div>
              )}
            </div>

            <div className="dharti-card p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-earth-600 mb-2">Least Utilized Machine</div>
              {dash?.leastUtilized ? (
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-display font-bold text-lg text-charcoal-900">{dash.leastUtilized.asset_code} — {dash.leastUtilized.name}</div>
                    <div className="text-xs text-charcoal-500 mt-1">
                      Category: {dash.leastUtilized.category_name} · Engine hrs: {dash.leastUtilized.engine_hours}
                    </div>
                  </div>
                  <StatusBadge status={dash.leastUtilized.status} />
                </div>
              ) : (
                <div className="text-xs text-charcoal-500">No machines registered.</div>
              )}
            </div>
          </div>

          {/* Interactive Revenue Chart + Fleet Pie */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="dharti-card p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="font-display font-bold text-base text-forest-900">Business Revenue Performance</h3>
                  <p className="text-xs text-charcoal-500">Live payment collections by selected period</p>
                </div>
                <div className="flex rounded-xl bg-cream-200 p-1">
                  {(["daily", "weekly", "monthly", "seasonal"] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setChartPeriod(p)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold capitalize transition ${chartPeriod === p ? "bg-forest-800 text-limeaccent-300" : "text-charcoal-600"}`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              {chartData.length === 0 ? (
                <EmptyState title="No payments recorded yet" description="Once farmers pay their invoices (Cash or UPI), daily, weekly, monthly, and seasonal charts populate automatically." />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E1E5D6" />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: number) => formatINR(v)} />
                      <Area type="monotone" dataKey="revenue" stroke="#1D5637" fill="#A3E635" fillOpacity={0.35} strokeWidth={2.5} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="dharti-card p-5">
              <h3 className="font-display font-bold text-base text-forest-900 mb-1">Fleet Status</h3>
              <p className="text-xs text-charcoal-500 mb-4">{kpis?.totalEquipment ?? 0} total machines</p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={fleetPie} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3}>
                      {fleetPie.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
                {fleetPie.map((item, i) => (
                  <div key={item.name} className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="text-charcoal-600">{item.name}: <b>{item.value}</b></span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Alerts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="dharti-card p-5">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-red-700 mb-3">
                <AlertTriangle className="w-4 h-4" /> Breakdown Alerts ({dash?.breakdownAlerts?.length ?? 0})
              </div>
              {(dash?.breakdownAlerts?.length ?? 0) === 0 ? (
                <div className="text-xs text-charcoal-500 py-4">All machines operational. No open breakdowns.</div>
              ) : (
                <div className="space-y-2">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {dash.breakdownAlerts.map((b: any) => (
                    <div key={b.id} className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs flex justify-between items-start gap-2">
                      <div>
                        <div className="font-bold text-red-900">{b.asset_code} — {b.description}</div>
                        <div className="text-red-700 mt-0.5">Mechanic: {b.mechanic_name || "Unassigned"} · {b.breakdown_code}</div>
                      </div>
                      <StatusBadge status={b.severity} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="dharti-card p-5">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-amber-800 mb-3">
                <Wrench className="w-4 h-4" /> Critical Maintenance Alerts ({dash?.criticalMaintenanceAlerts?.length ?? 0})
              </div>
              {(dash?.criticalMaintenanceAlerts?.length ?? 0) === 0 ? (
                <div className="text-xs text-charcoal-500 py-4">All equipment is within engine-hour service intervals.</div>
              ) : (
                <div className="space-y-2">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {dash.criticalMaintenanceAlerts.map((m: any) => (
                    <div key={m.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs flex justify-between items-center">
                      <div>
                        <div className="font-bold text-amber-900">{m.asset_code} — {m.name}</div>
                        <div className="text-amber-700">{m.hours_since_service} / {m.service_interval_hours} hrs since service</div>
                      </div>
                      <StatusBadge status={m.hours_since_service >= m.service_interval_hours ? "OVERDUE" : "UPCOMING"} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="dharti-card p-5 space-y-2.5">
            <div className="font-display font-bold text-sm text-forest-900">Recent Important Business Updates ({dash?.recentUpdates?.length ?? 0})</div>
            {(dash?.recentUpdates?.length ?? 0) === 0 ? (
              <div className="text-xs text-charcoal-500">All bookings, allocations, leaves, service blocks, and payments appear here in real time.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {dash.recentUpdates.map((u: any) => (
                  <div key={u.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200">
                    <div className="flex justify-between items-start gap-2">
                      <b className="text-forest-900">{u.title}</b>
                      <span className="text-[10px] text-charcoal-500 shrink-0">{formatDateTime(u.created_at)}</span>
                    </div>
                    <div className="text-charcoal-600 mt-0.5">{u.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ANALYTICS */}
      {activeTab === "analytics" && (
        <div className="space-y-5">
          <div className="dharti-card p-5">
            <h3 className="font-display font-bold text-base text-forest-900 mb-1">Machine-wise Revenue vs Cost</h3>
            <p className="text-xs text-charcoal-500 mb-4">Comparing real invoiced revenue against logged diesel and maintenance costs</p>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash?.machineProfitability || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E1E5D6" />
                  <XAxis dataKey="asset_code" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                  <Bar dataKey="revenue" name="Revenue" fill="#1D5637" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="diesel_cost" name="Diesel" fill="#C26D2D" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="maintenance_cost" name="Maintenance" fill="#DC2626" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Machine Profitability Matrix</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                  <tr>
                    <th className="text-left px-4 py-3">Asset</th>
                    <th className="text-left px-4 py-3">Category</th>
                    <th className="text-right px-4 py-3">Jobs</th>
                    <th className="text-right px-4 py-3">Hours</th>
                    <th className="text-right px-4 py-3">Revenue</th>
                    <th className="text-right px-4 py-3">Diesel</th>
                    <th className="text-right px-4 py-3">Maint.</th>
                    <th className="text-right px-4 py-3">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {(dash?.machineProfitability || []).map((m: any) => (
                    <tr key={m.id} className="hover:bg-cream-50">
                      <td className="px-4 py-2.5 font-bold text-forest-900">{m.asset_code}</td>
                      <td className="px-4 py-2.5">{m.category_name}</td>
                      <td className="px-4 py-2.5 text-right">{m.job_count}</td>
                      <td className="px-4 py-2.5 text-right">{m.job_hours}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatINR(m.revenue)}</td>
                      <td className="px-4 py-2.5 text-right text-earth-600">{formatINR(m.diesel_cost)}</td>
                      <td className="px-4 py-2.5 text-right text-red-600">{formatINR(m.maintenance_cost)}</td>
                      <td className={`px-4 py-2.5 text-right font-bold ${m.profit >= 0 ? "text-forest-700" : "text-red-700"}`}>{formatINR(m.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* FARMERS */}
      {activeTab === "farmers" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-forest-900">Registered Farmers ({farmers.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                <tr>
                  <th className="text-left px-4 py-3">Farmer ID</th>
                  <th className="text-left px-4 py-3">Name</th>
                  <th className="text-left px-4 py-3">Village</th>
                  <th className="text-left px-4 py-3">Phone</th>
                  <th className="text-right px-4 py-3">Fields</th>
                  <th className="text-right px-4 py-3">Acres</th>
                  <th className="text-right px-4 py-3">Bookings</th>
                  <th className="text-right px-4 py-3">Dues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fFarmers.map((f: any) => (
                  <tr key={f.id} className="hover:bg-cream-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{f.farmer_code}</td>
                    <td className="px-4 py-2.5 font-semibold">{f.name}</td>
                    <td className="px-4 py-2.5">{f.village_name}</td>
                    <td className="px-4 py-2.5">{f.phone}</td>
                    <td className="px-4 py-2.5 text-right">{f.fields_count}</td>
                    <td className="px-4 py-2.5 text-right">{Number(f.total_acres || 0).toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right">{f.bookings_count}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-earth-600">{formatINR(f.outstanding_dues)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* BOOKINGS & FAIR ALLOCATION */}
      {(activeTab === "bookings" || activeTab === "allocation") && (
        <div className="space-y-4">
          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
              {activeTab === "allocation" ? `Fair Booking Queue & Override Audit (${fBookings.length})` : `All Bookings (${fBookings.length})`}
            </div>
            {fBookings.length === 0 ? (
              <div className="p-6"><EmptyState title="No bookings yet" description="When farmers or the manager create booking requests, they appear here in fair chronological queue order." /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                    <tr>
                      <th className="text-left px-4 py-3">Queue</th>
                      <th className="text-left px-4 py-3">Code</th>
                      <th className="text-left px-4 py-3">Farmer / Village</th>
                      <th className="text-left px-4 py-3">Machine</th>
                      <th className="text-left px-4 py-3">Source</th>
                      <th className="text-left px-4 py-3">Date</th>
                      <th className="text-left px-4 py-3">Allocated</th>
                      <th className="text-right px-4 py-3">Est. Amount</th>
                      <th className="text-left px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {fBookings.map((b: any) => (
                      <tr key={b.id} className="hover:bg-cream-50">
                        <td className="px-4 py-2.5 font-bold">
                          #{b.queue_position}
                          {b.is_overridden === 1 && (
                            <span className="ml-1 text-[10px] text-amber-700" title={`Original #${b.original_position}: ${b.override_reason}`}>(was #{b.original_position})</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{b.booking_code}</td>
                        <td className="px-4 py-2.5">{b.farmer_name} <span className="text-charcoal-500">· {b.village_name}</span></td>
                        <td className="px-4 py-2.5">{b.category_name}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={b.source} /></td>
                        <td className="px-4 py-2.5">{b.preferred_date}</td>
                        <td className="px-4 py-2.5">{b.allocated_asset_code ? `${b.allocated_asset_code} / ${b.allocated_operator_name}` : "Unassigned"}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{formatINR(b.estimated_amount)}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={b.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {activeTab === "allocation" && (
            <div className="dharti-card p-5">
              <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Queue & Allocation Audit Log</h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fAuditLogs.filter((l: any) => l.action.includes("QUEUE") || l.action.includes("ALLOC") || l.action.includes("BOOKING")).map((l: any) => (
                  <div key={l.id} className="p-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs flex justify-between gap-2">
                    <div>
                      <span className="font-bold text-forest-800">{l.action}</span> · <span className="text-charcoal-600">{l.actor_name || "System"}</span>
                      <div className="text-[11px] text-charcoal-500 mt-0.5 font-mono truncate max-w-2xl">{l.details}</div>
                    </div>
                    <div className="text-[10px] text-charcoal-500 whitespace-nowrap">{formatDateTime(l.created_at)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* EQUIPMENTS GALLERY & FULL HISTORY */}
      {activeTab === "equipment" && (() => {
        const categories = ["ALL", "TRACTOR", "SEED_DRILL", "HARVESTER", "STRAW_REAPER"];
        const filteredEq = fEquipment.filter((e) => eqCategoryFilter === "ALL" || e.category_code === eqCategoryFilter);
        return (
          <div className="space-y-4">
            <div className="dharti-card p-4 flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">All Equipments ({filteredEq.length})</h3>
                <p className="text-xs text-charcoal-500">Click any tractor, seed drill, harvester, or straw reaper to view full earnings, profit/loss, jobs &amp; service history</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setEqCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      eqCategoryFilter === cat ? "bg-forest-800 text-limeaccent-300 border-forest-800" : "bg-cream-50 text-charcoal-700 border-cream-300 hover:bg-cream-200"
                    }`}
                  >
                    {cat === "ALL" ? "All" : cat.replace(/_/g, " ")}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {filteredEq.map((e: any) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setSelectedEq(e)}
                  className="dharti-card overflow-hidden text-left hover:ring-2 hover:ring-forest-600 transition group"
                >
                  <div className="h-36 w-full relative bg-forest-900 overflow-hidden">
                    <img
                      src={EQUIPMENT_IMAGES[e.category_code] || "/images/tractor.jpg"}
                      alt={e.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <div className="absolute top-2.5 right-2.5"><StatusBadge status={e.status} /></div>
                    <div className="absolute bottom-2 left-3 px-2 py-0.5 rounded bg-forest-950/80 text-limeaccent-300 font-mono text-[11px] font-bold">
                      {e.asset_code}
                    </div>
                  </div>
                  <div className="p-4 space-y-2 text-xs">
                    <div>
                      <div className="font-display font-bold text-sm text-charcoal-900 truncate">{e.name}</div>
                      <div className="text-[11px] text-charcoal-500">{e.category_name} · {e.model || e.registration_no || "Standard"}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-cream-200">
                      <div>
                        <div className="text-[10px] text-charcoal-500">Total Revenue</div>
                        <div className="font-bold text-forest-800">{formatINR(e.total_revenue)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-charcoal-500">Net Profit</div>
                        <div className={`font-bold ${Number(e.profit_with_operator || 0) >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                          {formatINR(e.profit_with_operator)}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-between items-center text-[11px] text-charcoal-600 pt-1">
                      <span>{e.total_jobs || 0} jobs · {e.engine_hours} hrs</span>
                      <StatusBadge status={e.service_status} />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* OPERATORS */}
      {activeTab === "operators" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Operators ({fOperators.length})</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                <tr>
                  <th className="text-left px-4 py-3">Code</th>
                  <th className="text-left px-4 py-3">Name</th>
                  <th className="text-left px-4 py-3">Phone</th>
                  <th className="text-right px-4 py-3">Wage Rate</th>
                  <th className="text-right px-4 py-3">Jobs</th>
                  <th className="text-right px-4 py-3">Hours</th>
                  <th className="text-right px-4 py-3">Pending Wage</th>
                  <th className="text-left px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fOperators.map((op: any) => (
                  <tr key={op.id} className="hover:bg-cream-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{op.operator_code}</td>
                    <td className="px-4 py-2.5 font-semibold">{op.name}</td>
                    <td className="px-4 py-2.5">{op.phone}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(op.hourly_wage_rate)}/hr</td>
                    <td className="px-4 py-2.5 text-right">{op.total_jobs}</td>
                    <td className="px-4 py-2.5 text-right">{Number(op.total_hours || 0).toFixed(1)}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-earth-600">{formatINR(op.pending_wages)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={op.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FIELD OPERATIONS */}
      {activeTab === "operations" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Field Execution Lifecycle ({fJobs.length})</div>
          {fJobs.length === 0 ? (
            <div className="p-6"><EmptyState title="No active field jobs" description="Allocate a booking from the Manager portal to start tracking field execution, hours, stuck time, and evidence." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                  <tr>
                    <th className="text-left px-4 py-3">Job</th>
                    <th className="text-left px-4 py-3">Farmer</th>
                    <th className="text-left px-4 py-3">Machine / Op</th>
                    <th className="text-right px-4 py-3">Actual Hrs</th>
                    <th className="text-right px-4 py-3">Stuck Hrs</th>
                    <th className="text-right px-4 py-3">Acres</th>
                    <th className="text-right px-4 py-3">Diesel</th>
                    <th className="text-left px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {fJobs.map((j: any) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{j.job_code}</td>
                      <td className="px-4 py-2.5">{j.farmer_name} <span className="text-charcoal-500">· {j.village_name}</span></td>
                      <td className="px-4 py-2.5">{j.asset_code} · {j.operator_name}</td>
                      <td className="px-4 py-2.5 text-right">{j.actual_hours}</td>
                      <td className="px-4 py-2.5 text-right text-red-600 font-semibold">{j.stuck_hours}</td>
                      <td className="px-4 py-2.5 text-right">{j.area_covered_acres}</td>
                      <td className="px-4 py-2.5 text-right">{j.diesel_liters}L ({formatINR(j.diesel_cost)})</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={j.status} />
                          {String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status) && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-300 whitespace-nowrap">
                              SUB NEEDED
                            </span>
                          )}
                          {String(j.notes || "").includes("[HANDOVER:") && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-900 border border-sky-300 whitespace-nowrap">
                              HANDOVER
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* FUEL INTELLIGENCE */}
      {activeTab === "fuel" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
            Diesel Records & Anomaly Intelligence ({(audit.dieselRecords || []).filter((d: any) => matchQ(d.asset_code, d.job_code, d.fill_date, d.operator_name)).length})
          </div>
          {(audit.dieselRecords || []).filter((d: any) => matchQ(d.asset_code, d.job_code, d.fill_date, d.operator_name)).length === 0 ? (
            <div className="p-6"><EmptyState title="No diesel fills logged" description="Operators log diesel fillings during jobs. High consumption (>30% above expected L/hr) is flagged automatically." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                  <tr>
                    <th className="text-left px-4 py-3">Date</th>
                    <th className="text-left px-4 py-3">Machine</th>
                    <th className="text-left px-4 py-3">Job</th>
                    <th className="text-left px-4 py-3">Operator</th>
                    <th className="text-right px-4 py-3">Liters</th>
                    <th className="text-right px-4 py-3">Cost</th>
                    <th className="text-left px-4 py-3">Anomaly</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {(audit.dieselRecords || []).filter((d: any) => matchQ(d.asset_code, d.job_code, d.fill_date, d.operator_name)).map((d: any) => (
                    <tr key={d.id} className={d.anomaly_flagged ? "bg-red-50/70" : ""}>
                      <td className="px-4 py-2.5">{d.fill_date}</td>
                      <td className="px-4 py-2.5 font-bold">{d.asset_code}</td>
                      <td className="px-4 py-2.5 font-mono">{d.job_code || "—"}</td>
                      <td className="px-4 py-2.5">{d.operator_name || "—"}</td>
                      <td className="px-4 py-2.5 text-right">{d.liters} L</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatINR(d.total_cost)}</td>
                      <td className="px-4 py-2.5">{d.anomaly_flagged ? <span className="text-red-700 font-semibold">{d.anomaly_reason}</span> : <span className="text-emerald-700">Normal</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* INVENTORY */}
      {activeTab === "inventory" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Spare Parts Inventory</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                <tr>
                  <th className="text-left px-4 py-3">Code</th>
                  <th className="text-left px-4 py-3">Part Name</th>
                  <th className="text-left px-4 py-3">Category</th>
                  <th className="text-right px-4 py-3">Stock</th>
                  <th className="text-right px-4 py-3">Min Stock</th>
                  <th className="text-right px-4 py-3">Unit Cost</th>
                  <th className="text-left px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(maint.spareParts || []).map((p: any) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono font-bold">{p.part_code}</td>
                    <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                    <td className="px-4 py-2.5">{p.category}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{p.stock_qty} {p.unit}</td>
                    <td className="px-4 py-2.5 text-right">{p.min_stock_qty}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(p.unit_cost)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={p.stock_qty <= p.min_stock_qty ? "CRITICAL" : "AVAILABLE"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MAINTENANCE */}
      {activeTab === "maintenance" && (
        <div className="space-y-4">
          <div className="dharti-card p-5">
            <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Breakdowns ({fBreakdowns.length})</h3>
            {fBreakdowns.length === 0 ? (
              <div className="text-xs text-charcoal-500">No breakdown incidents recorded.</div>
            ) : (
              <div className="space-y-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fBreakdowns.map((b: any) => (
                  <div key={b.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-bold text-forest-900">{b.breakdown_code} · {b.asset_code} — {b.description}</div>
                      <div className="text-charcoal-500">Mechanic: {b.mechanic_name || "Unassigned"} · Repair cost: {formatINR(b.repair_cost)} · Downtime: {b.downtime_hours}h</div>
                    </div>
                    <StatusBadge status={b.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="dharti-card p-5">
            <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Service History ({fMaintRecords.length})</h3>
            {fMaintRecords.length === 0 ? (
              <div className="text-xs text-charcoal-500">No service records logged yet.</div>
            ) : (
              <div className="space-y-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fMaintRecords.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-xs flex justify-between">
                    <div>
                      <div className="font-bold">{r.asset_code} — {r.service_type}</div>
                      <div className="text-charcoal-500">{r.service_date} · Engine hrs: {r.engine_hours_at_service} · Next due: {r.next_due_hours}h</div>
                    </div>
                    <div className="font-bold text-forest-800">{formatINR(r.total_cost)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FINANCE / DUES / PAYMENTS */}
      {(activeTab === "finance" || activeTab === "dues" || activeTab === "payments") && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Total Revenue Collected" value={formatINR(kpis?.totalRevenue)} sublabel="Actual received cash & UPI" icon={IndianRupee} accent="lime" />
            <StatCard label="Outstanding Farmer Dues" value={formatINR(kpis?.outstandingDues)} sublabel="Pending invoice balances" icon={ReceiptText} accent="earth" />
            <StatCard label="Subsidy Receivable (Separate)" value={formatINR(dash?.subsidySummary?.receivable)} sublabel={`Received: ${formatINR(dash?.subsidySummary?.total_received)}`} icon={Landmark} accent="forest" />
          </div>

          {activeTab !== "payments" && (
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900 flex flex-wrap justify-between items-center gap-2">
                <span>Invoices ({activeTab === "dues" ? fInvoices.filter((i) => i.balance_amount > 0).length : fInvoices.length}) — GST ₹0 Exempt</span>
                {invoices.some((i) => Number(i.balance_amount || 0) > 0) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch("/api/finance/remind", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
                      const d = await res.json();
                      if (res.ok) setToast({ msg: `Sent ${d.result.sent} payment reminder(s) to farmers with pending dues.`, type: "success" });
                      else setToast({ msg: d.error || "Failed to send reminders", type: "error" });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-900 text-white text-xs font-bold hover:bg-amber-950 inline-flex items-center gap-1.5"
                  >
                    <Bell className="w-3.5 h-3.5" /> Send Payment Reminders
                  </button>
                )}
              </div>
              {invoices.length === 0 ? (
                <div className="p-6"><EmptyState title="No invoices issued yet" description="When a farmer confirms a completed job or returns a small tool, a GST-exempt invoice is automatically created." /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                      <tr>
                        <th className="text-left px-4 py-3">Invoice</th>
                        <th className="text-left px-4 py-3">Farmer / Village</th>
                        <th className="text-right px-4 py-3">Qty</th>
                        <th className="text-right px-4 py-3">GST</th>
                        <th className="text-right px-4 py-3">Total</th>
                        <th className="text-right px-4 py-3">Paid</th>
                        <th className="text-right px-4 py-3">Balance</th>
                        <th className="text-left px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {(activeTab === "dues" ? fInvoices.filter((i) => i.balance_amount > 0) : fInvoices).map((inv: any) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{inv.invoice_no}</td>
                          <td className="px-4 py-2.5">{inv.farmer_name} · {inv.village_name}</td>
                          <td className="px-4 py-2.5 text-right">{inv.quantity} {inv.billing_basis}</td>
                          <td className="px-4 py-2.5 text-right">₹0</td>
                          <td className="px-4 py-2.5 text-right font-bold">{formatINR(inv.total_amount)}</td>
                          <td className="px-4 py-2.5 text-right text-emerald-700">{formatINR(inv.paid_amount)}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-earth-600">{formatINR(inv.balance_amount)}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={inv.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab !== "dues" && (
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Payment Transactions ({fPayments.length})</div>
              {fPayments.length === 0 ? (
                <div className="p-6"><EmptyState title="No payments yet" description="Cash and UPI payments appear here in real time." /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                      <tr>
                        <th className="text-left px-4 py-3">Ref</th>
                        <th className="text-left px-4 py-3">Invoice</th>
                        <th className="text-left px-4 py-3">Farmer</th>
                        <th className="text-left px-4 py-3">Method</th>
                        <th className="text-right px-4 py-3">Amount</th>
                        <th className="text-left px-4 py-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {fPayments.map((p: any) => (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{p.payment_ref}</td>
                          <td className="px-4 py-2.5">{p.invoice_no}</td>
                          <td className="px-4 py-2.5">{p.farmer_name}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={p.method} /></td>
                          <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatINR(p.amount)}</td>
                          <td className="px-4 py-2.5">{formatDateTime(p.paid_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* PAYROLL */}
      {activeTab === "payroll" && (
        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Operator Wages & Payroll ({fWages.length})</div>
          {fWages.length === 0 ? (
            <div className="p-6"><EmptyState title="No wage entries yet" description="Operator wages are automatically calculated when jobs are completed with actual working hours." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                  <tr>
                    <th className="text-left px-4 py-3">Operator</th>
                    <th className="text-left px-4 py-3">Job</th>
                    <th className="text-left px-4 py-3">Date</th>
                    <th className="text-right px-4 py-3">Hours</th>
                    <th className="text-right px-4 py-3">Rate</th>
                    <th className="text-right px-4 py-3">Gross Wage</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-right px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {fWages.map((w: any) => (
                    <tr key={w.id}>
                      <td className="px-4 py-2.5 font-semibold">{w.operator_name}</td>
                      <td className="px-4 py-2.5 font-mono">{w.job_code || "—"}</td>
                      <td className="px-4 py-2.5">{w.work_date}</td>
                      <td className="px-4 py-2.5 text-right">{w.hours_worked}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(w.hourly_rate)}/hr</td>
                      <td className="px-4 py-2.5 text-right font-bold">{formatINR(w.gross_wage)}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={w.paid_status} /></td>
                      <td className="px-4 py-2.5 text-right">
                        {w.paid_status === "PENDING" && (
                          <button onClick={() => payWage(w.id)} className="text-forest-700 font-bold hover:underline">Mark Paid</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* LOANS & SUBSIDIES */}
      {activeTab === "loans" && (
        <div className="space-y-5">
          <div className="dharti-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">Harvester Subsidy Claims (40% Receivable)</h3>
                <p className="text-xs text-charcoal-500">Tracked separately from received operating income</p>
              </div>
              <button onClick={() => setSubsidyModal(true)} className="dharti-btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Add Subsidy Claim
              </button>
            </div>
            {subsidies.length === 0 ? (
              <EmptyState title="No subsidy claims tracked" description="Track the 40% subsidy claim for the new combine harvester separately from earned rental income." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-charcoal-600 uppercase text-[11px]">
                    <tr>
                      <th className="text-left px-4 py-3">Scheme</th>
                      <th className="text-left px-4 py-3">Machine</th>
                      <th className="text-right px-4 py-3">Cost</th>
                      <th className="text-right px-4 py-3">Claim ({40}%)</th>
                      <th className="text-right px-4 py-3">Received</th>
                      <th className="text-left px-4 py-3">Status</th>
                      <th className="text-right px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {subsidies.map((s: any) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-semibold">{s.scheme_name}</td>
                        <td className="px-4 py-2.5">{s.asset_code || "General"}</td>
                        <td className="px-4 py-2.5 text-right">{formatINR(s.equipment_cost)}</td>
                        <td className="px-4 py-2.5 text-right font-bold">{formatINR(s.claim_amount)}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 font-bold">{formatINR(s.received_amount)}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={s.status} /></td>
                        <td className="px-4 py-2.5 text-right space-x-2">
                          {s.status !== "RECEIVED" && (
                            <button onClick={() => updateSubsidyStatus(s.id, "RECEIVED", s.claim_amount)} className="text-forest-700 font-bold hover:underline">Mark Received</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="dharti-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">Equipment Loans & EMIs</h3>
                <p className="text-xs text-charcoal-500">Monthly EMI obligation: {formatINR(dash?.loanSummary?.monthly_emi)}</p>
              </div>
              <button onClick={() => setLoanModal(true)} className="dharti-btn-secondary text-xs">
                <Plus className="w-3.5 h-3.5" /> Add Loan
              </button>
            </div>
            {loans.length === 0 ? (
              <EmptyState title="No active loans" description="Add equipment financing loans to track EMI schedules." />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {loans.map((l: any) => (
                  <div key={l.id} className="p-4 rounded-xl border border-cream-300 bg-cream-50 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-bold text-forest-900">{l.lender_name} ({l.asset_code || "Fleet"})</div>
                      <div className="text-charcoal-500 mt-0.5">A/C: {l.loan_account_no} · EMI: <b>{formatINR(l.emi_amount)}</b> · Paid: {l.paid_emis}/{l.total_emis}</div>
                      <div className="text-charcoal-500">Next due: {formatDate(l.next_due_date)}</div>
                    </div>
                    {l.status === "ACTIVE" ? (
                      <button onClick={() => payLoanEmi(l.id)} className="dharti-btn-primary text-xs py-1.5 px-3">Pay EMI</button>
                    ) : <StatusBadge status="PAID" />}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* REPORTS */}
      {activeTab === "reports" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              title: "Financial Invoices Report",
              desc: "All GST-exempt invoices, paid amounts, and balances due.",
              onExcel: () => exportToExcel("Invoices", "dharti-invoices", invoices),
              onPdf: () => exportToPDF(
                "Invoices Report",
                "GST Exempt Agri Machinery Hire",
                ["Invoice", "Farmer", "Village", "Qty", "Total", "Paid", "Balance", "Status"],
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                invoices.map((i: any) => [i.invoice_no, i.farmer_name, i.village_name, `${i.quantity} ${i.billing_basis}`, i.total_amount, i.paid_amount, i.balance_amount, i.status]),
                "dharti-invoices"
              ),
            },
            {
              title: "Machine Profitability Report",
              desc: "Revenue vs diesel vs maintenance profit per machine.",
              onExcel: () => exportToExcel("Profitability", "dharti-machine-profitability", dash?.machineProfitability || []),
              onPdf: () => exportToPDF(
                "Machine Profitability",
                "Indore Fleet P&L",
                ["Asset", "Category", "Jobs", "Hours", "Revenue", "Diesel", "Maint.", "Profit"],
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (dash?.machineProfitability || []).map((m: any) => [m.asset_code, m.category_name, m.job_count, m.job_hours, m.revenue, m.diesel_cost, m.maintenance_cost, m.profit]),
                "dharti-machine-profitability"
              ),
            },
            {
              title: "Village-wise Outstanding Dues",
              desc: "Pending receivables grouped by village for mandi-season follow-up.",
              onExcel: () => exportToExcel("VillageDues", "dharti-village-dues", dash?.villageDues || []),
              onPdf: () => exportToPDF(
                "Village-wise Dues",
                "Mandi Season Recovery",
                ["Village", "Farmers", "Outstanding Due (INR)"],
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (dash?.villageDues || []).map((v: any) => [v.village_name, v.farmers_count, v.due_amount]),
                "dharti-village-dues"
              ),
            },
            {
              title: "Diesel & Fuel Intelligence Log",
              desc: "Machine-wise diesel filling records and anomaly flags.",
              onExcel: () => exportToExcel("Diesel", "dharti-diesel-log", audit.dieselRecords || []),
              onPdf: () => exportToPDF(
                "Diesel Report",
                "Consumption & Anomalies",
                ["Date", "Machine", "Job", "Operator", "Liters", "Cost", "Flag"],
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (audit.dieselRecords || []).map((d: any) => [d.fill_date, d.asset_code, d.job_code || "-", d.operator_name || "-", d.liters, d.total_cost, d.anomaly_flagged ? "ALERT" : "OK"]),
                "dharti-diesel-log"
              ),
            },
          ].map((r) => (
            <div key={r.title} className="dharti-card p-5 flex flex-col justify-between gap-4">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">{r.title}</h3>
                <p className="text-xs text-charcoal-500 mt-1">{r.desc}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={r.onPdf} className="dharti-btn-primary text-xs py-2">
                  <FileText className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button onClick={r.onExcel} className="dharti-btn-lime text-xs py-2">
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* NOTIFICATIONS */}
      {activeTab === "notifications" && (
        <div className="dharti-card p-5 space-y-2.5">
          {notifications.length === 0 ? <EmptyState title="No notifications" description="System alerts appear here." /> : (
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            notifications.map((n: any) => (
              <div key={n.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-forest-900">{n.title}</span>
                  <span className="text-[10px] text-charcoal-500">{formatDateTime(n.created_at)}</span>
                </div>
                <div className="text-charcoal-600 mt-1">{n.message}</div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SETTINGS */}
      {activeTab === "settings" && (
        <form onSubmit={saveSettings} className="dharti-card p-6 max-w-2xl space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-base text-forest-900">
            <MapPin className="w-4 h-4 text-forest-700" /> System & Operational Rules
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="dharti-label">Business Name</label>
              <input className="dharti-input" value={settings.business_name || ""} onChange={(e) => setSettings({ ...settings, business_name: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Soybean Rainfall Threshold (mm)</label>
              <input className="dharti-input" type="number" value={settings.rainfall_threshold_mm || "100"} onChange={(e) => setSettings({ ...settings, rainfall_threshold_mm: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Diesel Rate (₹/Liter)</label>
              <input className="dharti-input" type="number" value={settings.diesel_rate_per_liter || "96"} onChange={(e) => setSettings({ ...settings, diesel_rate_per_liter: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Tool Late Fee (₹/Day)</label>
              <input className="dharti-input" type="number" value={settings.late_fee_per_day || "100"} onChange={(e) => setSettings({ ...settings, late_fee_per_day: e.target.value })} />
            </div>
          </div>
          <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 text-xs text-forest-900">
            <b>GST Policy:</b> Agricultural machinery hire is configured as <b>0% GST (Exempt)</b> on all invoices.
            WhatsApp voice-note webhook integration: <b>{settings.whatsapp_webhook_configured === "true" ? "Connected" : "Manual Fallback Active (no external API key set)"}</b>.
          </div>
          <button type="submit" className="dharti-btn-primary">Save Settings</button>
        </form>
      )}

      {/* Modals */}
      <Modal open={subsidyModal} onClose={() => setSubsidyModal(false)} title="Add Harvester Subsidy Claim">
        <form onSubmit={createSubsidy} className="space-y-3">
          <div>
            <label className="dharti-label">Equipment</label>
            <select className="dharti-input" value={subForm.equipment_id} onChange={(e) => setSubForm({ ...subForm, equipment_id: e.target.value })}>
              <option value="">Select Harvester</option>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {equipment.map((e: any) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
            </select>
          </div>
          <div>
            <label className="dharti-label">Scheme Name</label>
            <input className="dharti-input" required value={subForm.scheme_name} onChange={(e) => setSubForm({ ...subForm, scheme_name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Equipment Cost (₹)</label>
              <input className="dharti-input" type="number" required value={subForm.equipment_cost} onChange={(e) => setSubForm({ ...subForm, equipment_cost: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Subsidy %</label>
              <input className="dharti-input" type="number" required value={subForm.claim_pct} onChange={(e) => setSubForm({ ...subForm, claim_pct: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="dharti-label">Application Reference</label>
            <input className="dharti-input" value={subForm.application_ref} onChange={(e) => setSubForm({ ...subForm, application_ref: e.target.value })} placeholder="MP-AGRI-SUB-..." />
          </div>
          <div className="p-3 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs font-semibold text-forest-900">
            Claim Amount Preview: {formatINR((Number(subForm.equipment_cost || 0) * Number(subForm.claim_pct || 0)) / 100)}
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Subsidy Claim</button>
        </form>
      </Modal>

      <Modal open={loanModal} onClose={() => setLoanModal(false)} title="Add Equipment Loan">
        <form onSubmit={createLoan} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Lender</label>
              <input className="dharti-input" required value={loanForm.lender_name} onChange={(e) => setLoanForm({ ...loanForm, lender_name: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Account No</label>
              <input className="dharti-input" required value={loanForm.loan_account_no} onChange={(e) => setLoanForm({ ...loanForm, loan_account_no: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Principal (₹)</label>
              <input className="dharti-input" type="number" required value={loanForm.principal_amount} onChange={(e) => setLoanForm({ ...loanForm, principal_amount: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">EMI (₹)</label>
              <input className="dharti-input" type="number" required value={loanForm.emi_amount} onChange={(e) => setLoanForm({ ...loanForm, emi_amount: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Total EMIs</label>
              <input className="dharti-input" type="number" required value={loanForm.total_emis} onChange={(e) => setLoanForm({ ...loanForm, total_emis: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Next Due Date</label>
              <input className="dharti-input" type="date" required value={loanForm.next_due_date} onChange={(e) => setLoanForm({ ...loanForm, next_due_date: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Loan</button>
        </form>
      </Modal>

      <Modal open={!!selectedEq} onClose={() => setSelectedEq(null)} title={`Equipment Dossier — ${selectedEq?.asset_code || ""} ${selectedEq?.name || ""}`}>
        {selectedEq && (
          <div className="space-y-4 text-xs max-h-[78vh] overflow-y-auto pr-1">
            <div className="rounded-xl overflow-hidden border border-cream-300 relative h-40 bg-forest-900">
              <img src={EQUIPMENT_IMAGES[selectedEq.category_code] || "/images/tractor.jpg"} alt={selectedEq.name} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
              <div className="absolute bottom-3 left-4 text-white">
                <div className="font-mono text-limeaccent-300 font-bold">{selectedEq.asset_code} · {selectedEq.registration_no || "Unregistered"}</div>
                <div className="font-display font-bold text-lg">{selectedEq.name}</div>
                <div className="text-[11px] text-forest-100/80">{selectedEq.category_name} · Model: {selectedEq.model || "—"} · Rate: {formatINR(selectedEq.default_rate)}/{selectedEq.billing_unit?.toLowerCase()}</div>
              </div>
              <div className="absolute top-3 right-3 flex gap-1.5">
                <StatusBadge status={selectedEq.status} />
                <StatusBadge status={selectedEq.service_status} />
              </div>
            </div>

            {/* Profit & Loss Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100"><div className="text-[10px] text-charcoal-500">Total Revenue</div><div className="font-bold text-sm text-forest-900">{formatINR(selectedEq.total_revenue)}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Diesel + Maint.</div><div className="font-bold text-sm text-red-700">{formatINR(Number(selectedEq.total_diesel_cost || 0) + Number(selectedEq.total_maintenance_cost || 0))}</div></div>
              <div className="p-2.5 rounded-xl bg-limeaccent-50 border border-limeaccent-200"><div className="text-[10px] text-forest-800">Profit (No Op.)</div><div className="font-bold text-sm text-forest-900">{formatINR(selectedEq.profit_without_operator)}</div></div>
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200"><div className="text-[10px] text-emerald-800">Net Profit (With Op.)</div><div className="font-bold text-sm text-emerald-900">{formatINR(selectedEq.profit_with_operator)}</div></div>
            </div>

            <div className="p-3 rounded-xl bg-cream-100 border border-cream-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div>Jobs Done: <b>{selectedEq.total_jobs || 0}</b></div>
              <div>Hours Worked: <b>{Number(selectedEq.total_hours || 0).toFixed(1)} hrs</b></div>
              <div>Area Covered: <b>{Number(selectedEq.total_acres || 0).toFixed(1)} ac</b></div>
              <div>Engine Hrs: <b>{selectedEq.engine_hours} hrs</b></div>
              <div>Operator Wages: <b>{formatINR(selectedEq.operator_wages)}</b></div>
              <div>Diesel Used: <b>{selectedEq.total_diesel_liters || 0} L</b></div>
              <div>Collected: <b>{formatINR(selectedEq.total_collected)}</b></div>
              <div>Purchase Cost: <b>{formatINR(selectedEq.purchase_cost)}</b></div>
            </div>

            {/* Job & Earning History */}
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 space-y-1.5">
              <div className="font-bold text-forest-900">Earning &amp; Job History ({selectedEq.job_history?.length || 0})</div>
              {(selectedEq.job_history?.length || 0) === 0 ? (
                <div className="text-[11px] text-charcoal-500">No jobs completed with this machine yet.</div>
              ) : (
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                selectedEq.job_history.map((jh: any) => (
                  <div key={jh.id} className="p-2 rounded-lg bg-white border border-forest-100 flex flex-wrap justify-between items-center gap-2 text-[11px]">
                    <div>
                      <b className="font-mono text-forest-800">{jh.job_code}</b> · {jh.farmer_name} · Op: {jh.operator_name}
                      <div className="text-[10px] text-charcoal-500">{jh.scheduled_time} · {jh.actual_hours} hrs · {jh.area_covered_acres} ac · {jh.diesel_liters}L diesel</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-forest-900">{formatINR(jh.invoice_total)}</div>
                      <StatusBadge status={jh.status} />
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Repair & Service History */}
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1.5">
              <div className="font-bold text-red-900">
                Service &amp; Repair History ({(selectedEq.repair_history?.services?.length || 0) + (selectedEq.repair_history?.breakdowns?.length || 0)})
              </div>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(selectedEq.repair_history?.breakdowns || []).map((b: any) => (
                <div key={`bd-${b.id}`} className="p-2 rounded-lg bg-white border border-red-100 text-[11px] flex justify-between">
                  <span><b>{b.breakdown_code}</b>: {b.description} ({b.mechanic_name || "Unassigned"})</span>
                  <span className="font-bold text-red-700">{formatINR(b.repair_cost)}</span>
                </div>
              ))}
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(selectedEq.repair_history?.services || []).map((s: any) => (
                <div key={`sv-${s.id}`} className="p-2 rounded-lg bg-white border border-cream-200 text-[11px] flex justify-between">
                  <span><b>{s.service_type}</b> · {s.service_date} ({s.engine_hours_at_service} hrs)</span>
                  <span className="font-bold text-forest-800">{formatINR(s.total_cost)}</span>
                </div>
              ))}
              {(selectedEq.repair_history?.breakdowns?.length || 0) + (selectedEq.repair_history?.services?.length || 0) === 0 && (
                <div className="text-[11px] text-charcoal-500">No repairs or services logged yet.</div>
              )}
            </div>

            {/* Diesel Logs */}
            {(selectedEq.diesel_logs?.length || 0) > 0 && (
              <div className="p-3 rounded-xl bg-earth-50 border border-earth-200 space-y-1">
                <div className="font-bold text-earth-800">Diesel Fill History ({selectedEq.diesel_logs.length})</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {selectedEq.diesel_logs.map((dl: any) => (
                  <div key={dl.id} className="text-[11px] flex justify-between">
                    <span>{dl.fill_date} · {dl.liters}L @ ₹{dl.rate_per_liter}/L ({dl.operator_name || "—"})</span>
                    <span className="font-bold">{formatINR(dl.total_cost)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </PortalShell>
  );
}
