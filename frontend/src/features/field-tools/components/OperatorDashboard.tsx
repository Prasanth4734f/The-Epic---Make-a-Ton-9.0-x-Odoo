"use client";

import { useState } from "react";
import { useFieldTools } from "../hooks/useFieldTools";
import { MOCK_CURRENT_OPERATOR_ID } from "../services/mockData";
import type { AssignedJob, ToolRecord } from "../types";
import { AssignedJobCard } from "./AssignedJobCard";
import { FuelLogModal } from "./FuelLogModal";
import { HourMeterModal } from "./HourMeterModal";
import { JobCompletionModal } from "./JobCompletionModal";
import { JobDetailModal } from "./JobDetailModal";
import { JobStartModal } from "./JobStartModal";
import { ToolCheckoutModal } from "./ToolCheckoutModal";
import { ToolInventoryPanel } from "./ToolInventoryPanel";
import { ToolReturnModal } from "./ToolReturnModal";

type ActiveTab = "jobs" | "tools";

export function OperatorDashboard() {
  const {
    jobs,
    tools,
    flags,
    loading,
    submitting,
    error,
    bannerMessage,
    clearError,
    clearBanner,
    refreshAll,
    startJob,
    completeJob,
    recordHourMeter,
    recordFuelLog,
    checkoutTool,
    returnTool,
  } = useFieldTools();

  const [activeTab, setActiveTab] = useState<ActiveTab>("jobs");
  const [detailTarget, setDetailTarget] = useState<AssignedJob | null>(null);
  const [startTarget, setStartTarget] = useState<AssignedJob | null>(null);
  const [completeTarget, setCompleteTarget] = useState<AssignedJob | null>(null);
  const [hourMeterTarget, setHourMeterTarget] = useState<AssignedJob | null>(null);
  const [fuelTarget, setFuelTarget] = useState<AssignedJob | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<ToolRecord | null>(null);
  const [returnTarget, setReturnTarget] = useState<ToolRecord | null>(null);

  const assignedCount = jobs.filter((j) => j.status === "assigned").length;
  const inProgressCount = jobs.filter((j) => j.status === "in_progress").length;
  const completedCount = jobs.filter((j) => j.status === "completed").length;
  const myToolsCount = tools.filter(
    (t) => t.status === "checked_out" && t.checked_out_by_operator_id === MOCK_CURRENT_OPERATOR_ID
  ).length;

  return (
    <main className="mx-auto min-h-screen max-w-5xl bg-slate-50 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Operator Field Workspace
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Assigned jobs, machine meter readings, and small-tool tracking
          </p>
        </div>
        <div className="flex items-center gap-2">
          {flags.useMockData && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              Isolated Mock Mode
            </span>
          )}
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Refresh
          </button>
        </div>
      </header>

      <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Assigned</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{assignedCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">In Progress</p>
          <p className="mt-1 text-2xl font-bold text-sky-700">{inProgressCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Completed</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{completedCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Tools Held</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{myToolsCount}</p>
        </div>
      </section>

      {error && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={clearError}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {bannerMessage && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={clearBanner}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <nav className="mt-6 flex gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("jobs")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            activeTab === "jobs"
              ? "bg-slate-900 text-white"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          Assigned Jobs ({jobs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("tools")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            activeTab === "tools"
              ? "bg-slate-900 text-white"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          Small Tools ({tools.length})
        </button>
      </nav>

      <div className="mt-5">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading field operations data...
          </div>
        ) : activeTab === "jobs" ? (
          jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No jobs assigned yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {jobs.map((job) => (
                <AssignedJobCard
                  key={job.id}
                  job={job}
                  fuelLogsEnabled={flags.fuelLogsEnabled}
                  onViewDetails={setDetailTarget}
                  onStart={setStartTarget}
                  onComplete={setCompleteTarget}
                  onHourMeter={setHourMeterTarget}
                  onFuelLog={setFuelTarget}
                />
              ))}
            </div>
          )
        ) : (
          <ToolInventoryPanel
            tools={tools}
            currentOperatorId={MOCK_CURRENT_OPERATOR_ID}
            onCheckout={setCheckoutTarget}
            onReturn={setReturnTarget}
          />
        )}
      </div>

      {detailTarget && (
        <JobDetailModal
          job={detailTarget}
          onClose={() => setDetailTarget(null)}
        />
      )}

      {startTarget && (
        <JobStartModal
          job={startTarget}
          submitting={submitting}
          onClose={() => setStartTarget(null)}
          onSubmit={startJob}
        />
      )}

      {completeTarget && (
        <JobCompletionModal
          job={completeTarget}
          flags={flags}
          submitting={submitting}
          onClose={() => setCompleteTarget(null)}
          onSubmit={completeJob}
        />
      )}

      {hourMeterTarget && (
        <HourMeterModal
          job={hourMeterTarget}
          submitting={submitting}
          onClose={() => setHourMeterTarget(null)}
          onSubmit={recordHourMeter}
        />
      )}

      {fuelTarget && flags.fuelLogsEnabled && (
        <FuelLogModal
          job={fuelTarget}
          submitting={submitting}
          onClose={() => setFuelTarget(null)}
          onSubmit={recordFuelLog}
        />
      )}

      {checkoutTarget && (
        <ToolCheckoutModal
          tool={checkoutTarget}
          jobs={jobs}
          submitting={submitting}
          onClose={() => setCheckoutTarget(null)}
          onSubmit={checkoutTool}
        />
      )}

      {returnTarget && (
        <ToolReturnModal
          tool={returnTarget}
          submitting={submitting}
          onClose={() => setReturnTarget(null)}
          onSubmit={returnTool}
        />
      )}
    </main>
  );
}
