"use client";

import { useCallback, useEffect, useState } from "react";
import {
  apiFetch,
  ApiError,
  AuthTokenResponse,
  FinanceSummary,
  PaymentMethod,
  RateItem,
  RateUnit,
  ServiceType,
  setStoredToken,
  TransactionItem,
  UserProfile,
} from "@/lib/api";

type SummaryPeriod = "all" | "today" | "week" | "season";

interface ChargePreview {
  booking_id: number;
  job_id: number | null;
  service_type: ServiceType;
  unit_type: RateUnit;
  quantity: string;
  unit_rate: string;
  calculated_charge: string;
  is_provisional_rate: boolean;
}

const formatINR = (val: string | number) =>
  `₹${Number(val).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function OwnerLedger() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [username, setUsername] = useState("owner");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [period, setPeriod] = useState<SummaryPeriod>("all");
  const [rates, setRates] = useState<RateItem[]>([]);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [txMethodFilter, setTxMethodFilter] = useState<string>("ALL");

  // Payment form state
  const [bookingId, setBookingId] = useState("1");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("UPI");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [chargePreview, setChargePreview] = useState<ChargePreview | null>(null);

  // Owner rate editor state
  const [rateService, setRateService] = useState<ServiceType>("TRACTOR_ROTAVATOR");
  const [rateUnit, setRateUnit] = useState<RateUnit>("HOUR");
  const [rateAmount, setRateAmount] = useState("");
  const [rateProvisional, setRateProvisional] = useState(false);

  const loadFinanceData = useCallback(
    async (currentUser: UserProfile, activePeriod: SummaryPeriod = period) => {
      const rateList = await apiFetch<RateItem[]>("/rates");
      setRates(rateList);

      if (currentUser.role === "OWNER" || currentUser.role === "DISPATCHER") {
        const txList = await apiFetch<TransactionItem[]>("/finance/transactions");
        setTransactions(txList);
      }
      if (currentUser.role === "OWNER") {
        const sum = await apiFetch<FinanceSummary>(`/finance/summary?period=${activePeriod}`);
        setSummary(sum);
      }
    },
    [period]
  );

  useEffect(() => {
    apiFetch<UserProfile>("/auth/me")
      .then(async (u) => {
        setUser(u);
        await loadFinanceData(u, "all");
      })
      .catch(() => setUser(null))
      .finally(() => setAuthLoading(false));
  }, [loadFinanceData]);

  async function handlePeriodChange(nextPeriod: SummaryPeriod) {
    setPeriod(nextPeriod);
    if (user && user.role === "OWNER") {
      try {
        const sum = await apiFetch<FinanceSummary>(`/finance/summary?period=${nextPeriod}`);
        setSummary(sum);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load summary");
      }
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<AuthTokenResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      setStoredToken(res.access_token);
      setUser(res.user);
      setPassword("");
      await loadFinanceData(res.user, period);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Login failed");
    }
  }

  async function handleLogout() {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      setStoredToken(null);
      setUser(null);
      setSummary(null);
      setTransactions([]);
      setChargePreview(null);
    }
  }

  async function handlePreviewCharge() {
    setError(null);
    setNotice(null);
    try {
      const preview = await apiFetch<ChargePreview>(`/finance/charges/${Number(bookingId)}`);
      setChargePreview(preview);
      if (!amount) {
        setAmount(preview.calculated_charge);
      }
    } catch (err) {
      setChargePreview(null);
      setError(err instanceof ApiError ? err.message : "Unable to calculate booking charge");
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await apiFetch("/payments", {
        method: "POST",
        body: JSON.stringify({
          booking_id: Number(bookingId),
          amount,
          payment_method: method,
          idempotency_key: idempotencyKey,
          reference_note: note || null,
        }),
      });
      setAmount("");
      setNote("");
      setChargePreview(null);
      setNotice("Payment recorded successfully.");
      await loadFinanceData(user, period);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to record payment");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateRate(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch<RateItem>("/rates", {
        method: "POST",
        body: JSON.stringify({
          service_type: rateService,
          unit_type: rateUnit,
          unit_rate: rateAmount,
          is_provisional: rateProvisional,
        }),
      });
      setRateAmount("");
      setNotice(`Updated rate for ${rateService.replaceAll("_", " ")}.`);
      await loadFinanceData(user, period);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update rate");
    }
  }

  async function handleShareSummary() {
    if (!summary) return;
    const text = [
      `Dharti Agri Rentals (${period.toUpperCase()})`,
      `Billed: ${formatINR(summary.total_billed)}`,
      `Collected: ${formatINR(summary.total_collected)}`,
      `Outstanding Dues: ${formatINR(summary.outstanding_dues)}`,
      `Fuel Cost: ${formatINR(summary.total_fuel_cost)}`,
    ].join(" | ");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Financial summary copied to clipboard.");
    } catch {
      setNotice(text);
    }
  }

  if (authLoading) {
    return <div className="p-8 text-sm text-stone-600">Checking session...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-stone-900">Dharti Finance & Owner Portal</h1>
        <p className="mt-1 text-sm text-stone-600">Sign in to access financial summaries and payments.</p>
        {error && (
          <div className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}
        <form onSubmit={handleLogin} className="mt-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-stone-700">Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            Sign In
          </button>
        </form>
      </div>
    );
  }

  const visibleTransactions =
    txMethodFilter === "ALL"
      ? transactions
      : transactions.filter((t) => t.payment_method === txMethodFilter);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Dharti Owner & Finance Ledger</h1>
          <p className="text-sm text-stone-600">
            Signed in as <span className="font-medium">{user.full_name}</span> ({user.role})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user.role === "OWNER" && (
            <>
              {(["all", "today", "week", "season"] as SummaryPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePeriodChange(p)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium uppercase ${
                    period === p
                      ? "bg-emerald-700 text-white"
                      : "border border-stone-300 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                onClick={handleShareSummary}
                className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
              >
                Share Summary
              </button>
            </>
          )}
          <button
            onClick={handleLogout}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Logout
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {summary && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase text-stone-500">Total Billed</p>
            <p className="mt-1 text-2xl font-bold text-stone-900">{formatINR(summary.total_billed)}</p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase text-stone-500">Total Collected</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">{formatINR(summary.total_collected)}</p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase text-stone-500">Outstanding Dues</p>
            <p className="mt-1 text-2xl font-bold text-amber-700">{formatINR(summary.outstanding_dues)}</p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase text-stone-500">Fuel Running Cost</p>
            <p className="mt-1 text-2xl font-bold text-stone-800">{formatINR(summary.total_fuel_cost)}</p>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-stone-900">Active Service Rates</h2>
          <p className="text-xs text-stone-500">Provisional rates pending final business owner sign-off</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <tr>
                  <th className="py-2">Service</th>
                  <th className="py-2">Rate</th>
                  <th className="py-2">Unit</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rates.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 font-medium">{r.service_type.replaceAll("_", " ")}</td>
                    <td className="py-2">{formatINR(r.unit_rate)}</td>
                    <td className="py-2">/ {r.unit_type}</td>
                    <td className="py-2">
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          r.is_provisional
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {r.is_provisional ? "Provisional" : "Confirmed"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {user.role === "OWNER" && (
            <form onSubmit={handleUpdateRate} className="mt-5 space-y-3 border-t border-stone-200 pt-4">
              <h3 className="text-sm font-semibold text-stone-800">Update / Confirm Rate</h3>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={rateService}
                  onChange={(e) => setRateService(e.target.value as ServiceType)}
                  className="rounded-md border border-stone-300 px-2 py-1.5 text-xs"
                >
                  <option value="TRACTOR_ROTAVATOR">Rotavator</option>
                  <option value="SEED_DRILL">Seed Drill</option>
                  <option value="COMBINE_HARVESTER">Harvester</option>
                  <option value="SMALL_TOOLS">Small Tools</option>
                  <option value="STRAW_REAPER">Straw Reaper</option>
                </select>
                <select
                  value={rateUnit}
                  onChange={(e) => setRateUnit(e.target.value as RateUnit)}
                  className="rounded-md border border-stone-300 px-2 py-1.5 text-xs"
                >
                  <option value="HOUR">HOUR</option>
                  <option value="ACRE">ACRE</option>
                  <option value="DAY">DAY</option>
                </select>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="Rate (₹)"
                  value={rateAmount}
                  onChange={(e) => setRateAmount(e.target.value)}
                  className="rounded-md border border-stone-300 px-2 py-1.5 text-xs"
                  required
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-stone-600">
                  <input
                    type="checkbox"
                    checked={rateProvisional}
                    onChange={(e) => setRateProvisional(e.target.checked)}
                  />
                  Keep marked provisional
                </label>
                <button
                  type="submit"
                  className="rounded-md bg-stone-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-900"
                >
                  Save Rate
                </button>
              </div>
            </form>
          )}
        </section>

        {(user.role === "OWNER" || user.role === "DISPATCHER") && (
          <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-stone-900">Record Payment</h2>
            <form onSubmit={handleRecordPayment} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Booking ID</label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="number"
                      min={1}
                      value={bookingId}
                      onChange={(e) => setBookingId(e.target.value)}
                      className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                      required
                    />
                    <button
                      type="button"
                      onClick={handlePreviewCharge}
                      className="shrink-0 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      Check Bill
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                    required
                  />
                </div>
              </div>

              {chargePreview && (
                <div className="rounded-md bg-stone-50 p-2.5 text-xs text-stone-700">
                  Calculated Charge: <strong>{formatINR(chargePreview.calculated_charge)}</strong> (
                  {chargePreview.quantity} {chargePreview.unit_type} ×{" "}
                  {formatINR(chargePreview.unit_rate)})
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="MANDI_CREDIT">Mandi Credit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">Reference Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {submitting ? "Recording..." : "Save Payment"}
              </button>
            </form>
          </section>
        )}
      </div>

      {summary && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-stone-900">Outstanding Dues by Village</h2>
            {summary.by_village.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No village dues recorded for this period.</p>
            ) : (
              <table className="mt-3 w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="py-2">Village</th>
                    <th className="py-2">Billed</th>
                    <th className="py-2">Paid</th>
                    <th className="py-2">Dues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {summary.by_village.map((v) => (
                    <tr key={v.village_id}>
                      <td className="py-2 font-medium">{v.village_name}</td>
                      <td className="py-2">{formatINR(v.total_billed)}</td>
                      <td className="py-2">{formatINR(v.total_paid)}</td>
                      <td className="py-2 font-semibold text-amber-700">
                        {formatINR(v.outstanding_dues)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-stone-900">Machine Revenue & Fuel Cost</h2>
            {summary.by_machine.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No machine activity recorded for this period.</p>
            ) : (
              <table className="mt-3 w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="py-2">Machine</th>
                    <th className="py-2">Jobs</th>
                    <th className="py-2">Revenue</th>
                    <th className="py-2">Fuel Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {summary.by_machine.map((m) => (
                    <tr key={m.machine_id}>
                      <td className="py-2 font-medium">
                        {m.machine_code} — {m.machine_name}
                      </td>
                      <td className="py-2">{m.jobs_completed}</td>
                      <td className="py-2 text-emerald-700">{formatINR(m.total_revenue)}</td>
                      <td className="py-2">{formatINR(m.total_fuel_cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-stone-900">Recent Transactions</h2>
          <select
            value={txMethodFilter}
            onChange={(e) => setTxMethodFilter(e.target.value)}
            className="rounded-md border border-stone-300 px-2.5 py-1 text-xs"
          >
            <option value="ALL">All Methods</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
            <option value="MANDI_CREDIT">Mandi Credit</option>
          </select>
        </div>
        {visibleTransactions.length === 0 ? (
          <p className="mt-3 text-sm text-stone-500">No transactions match the selected filter.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <tr>
                  <th className="py-2">ID</th>
                  <th className="py-2">Farmer</th>
                  <th className="py-2">Village</th>
                  <th className="py-2">Service</th>
                  <th className="py-2">Method</th>
                  <th className="py-2">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {visibleTransactions.map((t) => (
                  <tr key={t.payment_id}>
                    <td className="py-2">#{t.payment_id}</td>
                    <td className="py-2 font-medium">{t.farmer_name}</td>
                    <td className="py-2">{t.village_name}</td>
                    <td className="py-2">{t.service_type.replaceAll("_", " ")}</td>
                    <td className="py-2">{t.payment_method}</td>
                    <td className="py-2 font-semibold text-emerald-700">{formatINR(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
