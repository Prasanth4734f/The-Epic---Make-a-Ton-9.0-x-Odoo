"use client";

import { useState, type FormEvent } from "react";
import type { EquipmentCondition, ToolRecord, ToolReturnRequest } from "../types";
import { ModalShell } from "./ModalShell";

interface ToolReturnModalProps {
  tool: ToolRecord;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (toolId: string, payload: ToolReturnRequest) => Promise<unknown>;
}

export function ToolReturnModal({
  tool,
  submitting,
  onClose,
  onSubmit,
}: ToolReturnModalProps) {
  const [condition, setCondition] = useState<EquipmentCondition>("good");
  const [notes, setNotes] = useState<string>("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const res = await onSubmit(tool.id, {
      condition_on_return: condition,
      notes: notes.trim() || undefined,
    });
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title={`Return Tool: ${tool.name}`}
      subtitle={`${tool.tool_code}${
        tool.checked_out_at ? ` • Checked out ${new Date(tool.checked_out_at).toLocaleString()}` : ""
      }`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Condition on Return *
          </label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="good">Good</option>
            <option value="fair">Fair</option>
            <option value="damaged">Damaged (flags tool for maintenance)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Return Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Describe condition or maintenance observations"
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
            className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            {submitting ? "Returning..." : "Confirm Return"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
