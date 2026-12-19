"use client";

import { useState, type FormEvent } from "react";
import type {
  AssignedJob,
  EquipmentCondition,
  ToolCheckoutRequest,
  ToolRecord,
} from "../types";
import { ModalShell } from "./ModalShell";

interface ToolCheckoutModalProps {
  tool: ToolRecord;
  jobs: AssignedJob[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (toolId: string, payload: ToolCheckoutRequest) => Promise<unknown>;
}

export function ToolCheckoutModal({
  tool,
  jobs,
  submitting,
  onClose,
  onSubmit,
}: ToolCheckoutModalProps) {
  const activeJobs = jobs.filter(
    (job) => job.status === "assigned" || job.status === "in_progress"
  );
  const [selectedJobId, setSelectedJobId] = useState<string>(activeJobs[0]?.id ?? "");
  const [condition, setCondition] = useState<EquipmentCondition>(tool.current_condition);
  const [notes, setNotes] = useState<string>("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const res = await onSubmit(tool.id, {
      job_id: selectedJobId || undefined,
      condition_on_checkout: condition,
      notes: notes.trim() || undefined,
    });
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title={`Check Out: ${tool.name}`}
      subtitle={`${tool.tool_code} • ${tool.category}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Link to Assigned Job (Optional)
          </label>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">No specific job</option>
            {activeJobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.id} — {job.service_type} ({job.farmer.name})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Condition on Checkout
          </label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="good">Good</option>
            <option value="fair">Fair</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional checkout remarks"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            {submitting ? "Checking Out..." : "Confirm Checkout"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
