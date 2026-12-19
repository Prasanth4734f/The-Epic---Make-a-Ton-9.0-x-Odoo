"use client";

import { useState } from "react";
import type { ToolRecord, ToolStatus } from "../types";

const TOOL_STATUS_BADGE: Record<ToolStatus, { label: string; className: string }> = {
  available: {
    label: "Available",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  checked_out: {
    label: "Checked Out",
    className: "bg-sky-100 text-sky-800 border-sky-200",
  },
  maintenance: {
    label: "Maintenance",
    className: "bg-rose-100 text-rose-800 border-rose-200",
  },
};

interface ToolInventoryPanelProps {
  tools: ToolRecord[];
  currentOperatorId: string;
  onCheckout: (tool: ToolRecord) => void;
  onReturn: (tool: ToolRecord) => void;
}

export function ToolInventoryPanel({
  tools,
  currentOperatorId,
  onCheckout,
  onReturn,
}: ToolInventoryPanelProps) {
  const [filter, setFilter] = useState<"all" | ToolStatus>("all");

  const visibleTools =
    filter === "all" ? tools : tools.filter((tool) => tool.status === filter);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          Small-Tool Inventory
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {(["all", "available", "checked_out", "maintenance"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                filter === key
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {key.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      {visibleTools.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          No tools match the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleTools.map((tool) => {
            const badge = TOOL_STATUS_BADGE[tool.status];
            const heldByMe =
              tool.status === "checked_out" &&
              tool.checked_out_by_operator_id === currentOperatorId;

            return (
              <article
                key={tool.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {tool.tool_code} • {tool.category}
                    </p>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                      {tool.name}
                    </h3>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="mt-3 space-y-1 text-xs text-slate-600">
                  <p>
                    Condition:{" "}
                    <span className="font-medium capitalize text-slate-800">
                      {tool.current_condition}
                    </span>
                  </p>
                  {tool.status === "checked_out" && (
                    <p>
                      Held by:{" "}
                      <span className="font-medium text-slate-800">
                        {heldByMe ? "You" : tool.checked_out_by_operator_id}
                      </span>
                      {tool.active_job_id ? ` (Job: ${tool.active_job_id})` : ""}
                    </p>
                  )}
                  {tool.notes && <p>Notes: {tool.notes}</p>}
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  {tool.status === "available" && (
                    <button
                      type="button"
                      onClick={() => onCheckout(tool)}
                      className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Check Out Tool
                    </button>
                  )}
                  {heldByMe && (
                    <button
                      type="button"
                      onClick={() => onReturn(tool)}
                      className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      Return Tool
                    </button>
                  )}
                  {tool.status === "checked_out" && !heldByMe && (
                    <span className="text-xs text-slate-500">
                      Checked out by another operator
                    </span>
                  )}
                  {tool.status === "maintenance" && (
                    <span className="text-xs text-rose-700">
                      Unavailable (under maintenance)
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
