"use client";

import { useState, type FormEvent } from "react";
import type { AssignedJob, FuelLogCreateRequest } from "../types";
import { ModalShell } from "./ModalShell";

interface FuelLogModalProps {
  job: AssignedJob;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (jobId: string, payload: FuelLogCreateRequest) => Promise<unknown>;
}

export function FuelLogModal({
  job,
  submitting,
  onClose,
  onSubmit,
}: FuelLogModalProps) {
  const [liters, setLiters] = useState<string>("");
  const [hourMeter, setHourMeter] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    const parsedLiters = Number(liters);
    if (!Number.isFinite(parsedLiters) || parsedLiters <= 0) {
      setValidationError("Fuel liters must be greater than zero.");
      return;
    }

    let parsedMeter: number | undefined;
    if (hourMeter.trim() !== "") {
      const val = Number(hourMeter);
      if (!Number.isFinite(val) || val < 0) {
        setValidationError("Hour-meter reading cannot be negative.");
        return;
      }
      parsedMeter = val;
    }

    const res = await onSubmit(job.id, {
      liters: parsedLiters,
      hour_meter_at_refuel: parsedMeter,
      notes: notes.trim() || undefined,
    });
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title="Record Fuel Log"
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
          <label className="block text-xs font-medium text-slate-700">Fuel Liters *</label>
          <input
            type="number"
            step="0.1"
            min="0.1"
            required
            value={liters}
            onChange={(e) => setLiters(e.target.value)}
            placeholder="e.g. 18.5"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Hour Meter at Refuel (Optional)
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            value={hourMeter}
            onChange={(e) => setHourMeter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Refuel source or remarks"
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
            {submitting ? "Saving..." : "Save Fuel Log"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
