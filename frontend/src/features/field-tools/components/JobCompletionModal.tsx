"use client";

import { useState, type FormEvent } from "react";
import type {
  AssignedJob,
  EquipmentCondition,
  FieldToolsFeatureFlags,
  JobCompleteRequest,
} from "../types";
import { ModalShell } from "./ModalShell";

interface JobCompletionModalProps {
  job: AssignedJob;
  flags: FieldToolsFeatureFlags;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (jobId: string, payload: JobCompleteRequest) => Promise<unknown>;
}

export function JobCompletionModal({
  job,
  flags,
  submitting,
  onClose,
  onSubmit,
}: JobCompletionModalProps) {
  const [completedArea, setCompletedArea] = useState<string>(String(job.field.area));
  const [areaUnit, setAreaUnit] = useState<string>(job.field.area_unit);
  const [endHourMeter, setEndHourMeter] = useState<string>(
    job.end_hour_meter !== undefined && job.end_hour_meter !== null
      ? String(job.end_hour_meter)
      : ""
  );
  const [condition, setCondition] = useState<EquipmentCondition>("good");
  const [farmerConfirmed, setFarmerConfirmed] = useState<boolean>(false);
  const [farmerNote, setFarmerNote] = useState<string>("");
  const [evidenceText, setEvidenceText] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    const parsedArea = Number(completedArea);
    if (!Number.isFinite(parsedArea) || parsedArea <= 0) {
      setValidationError("Completed area must be greater than zero.");
      return;
    }

    let parsedEndMeter: number | undefined;
    if (job.machine.hour_meter_required || endHourMeter.trim() !== "") {
      const value = Number(endHourMeter);
      if (!Number.isFinite(value) || value < 0) {
        setValidationError("Enter a valid non-negative end hour-meter reading.");
        return;
      }
      if (
        job.start_hour_meter !== undefined &&
        job.start_hour_meter !== null &&
        value < job.start_hour_meter
      ) {
        setValidationError(
          `End hour-meter cannot be less than start reading (${job.start_hour_meter}).`
        );
        return;
      }
      parsedEndMeter = value;
    }

    const payload: JobCompleteRequest = {
      completed_area: parsedArea,
      area_unit: areaUnit.trim() || job.field.area_unit,
      end_hour_meter: parsedEndMeter,
      machine_condition: condition,
      notes: notes.trim() || undefined,
    };

    if (flags.farmerConfirmationEnabled) {
      payload.farmer_confirmed = farmerConfirmed;
      payload.farmer_confirmation_note = farmerNote.trim() || undefined;
    }

    if (flags.evidenceRefsEnabled && evidenceText.trim() !== "") {
      payload.evidence_refs = evidenceText
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    }

    const res = await onSubmit(job.id, payload);
    if (res) {
      onClose();
    }
  };

  return (
    <ModalShell
      title={`Complete Job: ${job.service_type}`}
      subtitle={`${job.farmer.name} • Registered field: ${job.field.area} ${job.field.area_unit}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {validationError && (
          <div className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
            {validationError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Completed Area *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={completedArea}
              onChange={(e) => setCompletedArea(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Area Unit</label>
            <input
              type="text"
              value={areaUnit}
              onChange={(e) => setAreaUnit(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            End Hour-Meter Reading {job.machine.hour_meter_required ? "*" : "(Optional)"}
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            required={job.machine.hour_meter_required}
            value={endHourMeter}
            onChange={(e) => setEndHourMeter(e.target.value)}
            placeholder={
              job.start_hour_meter !== undefined && job.start_hour_meter !== null
                ? `Start was ${job.start_hour_meter}`
                : "e.g. 1246.0"
            }
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Post-Work Machine Condition
          </label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          >
            <option value="good">Good</option>
            <option value="fair">Fair</option>
            <option value="damaged">Damaged</option>
          </select>
        </div>

        {flags.farmerConfirmationEnabled && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={farmerConfirmed}
                onChange={(e) => setFarmerConfirmed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Farmer confirmed completion on site
            </label>
            <input
              type="text"
              value={farmerNote}
              onChange={(e) => setFarmerNote(e.target.value)}
              placeholder="Confirmation note (optional)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>
        )}

        {flags.evidenceRefsEnabled && (
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Supporting Evidence References (comma-separated, optional)
            </label>
            <input
              type="text"
              value={evidenceText}
              onChange={(e) => setEvidenceText(e.target.value)}
              placeholder="e.g. photo-north-edge.jpg, voice-note-1.m4a"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700">Completion Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Work summary or field conditions"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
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
            className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
          >
            {submitting ? "Submitting..." : "Complete Job"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
