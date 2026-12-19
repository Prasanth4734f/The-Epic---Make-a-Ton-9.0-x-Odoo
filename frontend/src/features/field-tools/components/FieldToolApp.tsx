"use client";

import { useState } from "react";
import { useFieldTools } from "../hooks/useFieldTools";
import { setMockModeOverride } from "../services/fieldToolsService";
import { FuelLogForm } from "./FuelLogForm";
import { MobileJobLogger } from "./MobileJobLogger";
import { OperatorDashboard } from "./OperatorDashboard";

type AppView = "mobile" | "fuel" | "workspace";

export function FieldToolApp() {
  const { jobs, flags, loading, refreshAll } = useFieldTools();
  const [view, setView] = useState<AppView>("mobile");
  const [mockEnabled, setMockEnabled] = useState<boolean>(flags.useMockData);

  const handleToggleMock = () => {
    const next = !mockEnabled;
    setMockModeOverride(next);
    setMockEnabled(next);
    void refreshAll();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setView("mobile")}
              className={`min-h-[40px] rounded-lg px-3.5 text-xs font-bold ${
                view === "mobile"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              Mobile Job Logger
            </button>
            <button
              type="button"
              onClick={() => setView("fuel")}
              className={`min-h-[40px] rounded-lg px-3.5 text-xs font-bold ${
                view === "fuel"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              Diesel / Fuel
            </button>
            <button
              type="button"
              onClick={() => setView("workspace")}
              className={`min-h-[40px] rounded-lg px-3.5 text-xs font-bold ${
                view === "workspace"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              Full Workspace & Tools
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleMock}
            className={`min-h-[36px] rounded-full border px-3 text-xs font-semibold ${
              mockEnabled
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-emerald-300 bg-emerald-50 text-emerald-800"
            }`}
          >
            {mockEnabled ? "Mock Data: ON" : "Live API Mode"}
          </button>
        </div>
      </div>

      {view === "mobile" ? (
        <div className="mx-auto max-w-xl px-4 py-5">
          <MobileJobLogger jobs={jobs} loading={loading} onRefresh={refreshAll} />
        </div>
      ) : view === "fuel" ? (
        <div className="mx-auto max-w-xl px-4 py-5">
          <FuelLogForm jobs={jobs} onRefresh={refreshAll} />
        </div>
      ) : (
        <OperatorDashboard />
      )}
    </div>
  );
}
