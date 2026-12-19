"use client";

import { useState, type FormEvent } from "react";
import type {
  AssignedJob,
  HourMeterCreateRequest,
  HourMeterReadingType,
} from "../types";
import { ModalShell } from "./ModalShell";

interface HourMeterModalProps {
  job: AssignedJob;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (jobId: string, payload: HourMeterCreateRequest) => Promise<unknown>;
}

export function HourMeterModal({
  job,
  submitting,
  onClose,
  onSubmit,
}: HourMeterModalProps) {
  const [readingType, setReadingType] = useState<HourMeterReadingType>("interim");
  const [readingValue, setReadingValue] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    const parsed = Number(readingValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationError("Hour-meter reading must be a non-negative number.");
      return;
    }

    const res = await onSubmit(job.id, {
      reading_type: readingType,
      reading_value: parsed,
      notes: notes.trim() || undefined,
    });
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title="Record Hour-Meter Reading"
      subtitle={`${job.machine.name} • Job ${job.id}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {validationError && (
          <div className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
            {validationError}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700">Reading Type</label>
          <select
            value={readingType}
            onChange={(e) => setReadingType(e.target.value as HourMeterReadingType)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="start">Start</option>
            <option value="interim">Interim</option>
            <option value="end">End</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Reading Value *</label>
          <input
            type="number"
            step="0.1"
            min="0"
            required
            value={readingValue}
            onChange={(e) => setReadingValue(e.target.value)}
            placeholder="e.g. 1244.0"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional remarks"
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
            {submitting ? "Saving..." : "Save Reading"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
