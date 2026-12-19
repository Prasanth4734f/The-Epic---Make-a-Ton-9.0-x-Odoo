"use client";

import { useState, type FormEvent } from "react";
import type { AssignedJob, EquipmentCondition, JobStartRequest } from "../types";
import { ModalShell } from "./ModalShell";

interface JobStartModalProps {
  job: AssignedJob;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (jobId: string, payload: JobStartRequest) => Promise<unknown>;
}

export function JobStartModal({
  job,
  submitting,
  onClose,
  onSubmit,
}: JobStartModalProps) {
  const [startHourMeter, setStartHourMeter] = useState<string>(
    job.machine.last_hour_meter !== undefined && job.machine.last_hour_meter !== null
      ? String(job.machine.last_hour_meter)
      : ""
  );
  const [condition, setCondition] = useState<EquipmentCondition>("good");
  const [notes, setNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    let parsedMeter: number | undefined;
    if (job.machine.hour_meter_required || startHourMeter.trim() !== "") {
      const value = Number(startHourMeter);
      if (!Number.isFinite(value) || value < 0) {
        setValidationError("Enter a valid non-negative hour-meter reading.");
        return;
      }
      if (
        job.machine.last_hour_meter !== undefined &&
        job.machine.last_hour_meter !== null &&
        value < job.machine.last_hour_meter
      ) {
        setValidationError(
          `Start reading cannot be below last recorded reading (${job.machine.last_hour_meter}).`
        );
        return;
      }
      parsedMeter = value;
    }

    const res = await onSubmit(job.id, {
      start_hour_meter: parsedMeter,
      machine_condition: condition,
      notes: notes.trim() || undefined,
    });
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title={`Start Job: ${job.service_type}`}
      subtitle={`${job.farmer.name} • ${job.field.village_name} (${job.machine.name})`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {validationError && (
          <div className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
            {validationError}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Start Hour-Meter Reading {job.machine.hour_meter_required ? "*" : "(Optional)"}
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            value={startHourMeter}
            onChange={(e) => setStartHourMeter(e.target.value)}
            required={job.machine.hour_meter_required}
            placeholder="e.g. 1242.5"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Pre-Work Machine Condition
          </label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          >
            <option value="good">Good</option>
            <option value="fair">Fair</option>
            <option value="damaged">Damaged</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Field readiness or pre-start remarks"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting ? "Starting..." : "Confirm Start"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
