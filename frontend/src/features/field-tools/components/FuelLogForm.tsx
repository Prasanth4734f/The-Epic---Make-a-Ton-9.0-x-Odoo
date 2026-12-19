"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  FieldToolsApiError,
  fieldToolsService,
} from "../services/fieldToolsService";
import type { AssignedJob, FieldFuelResponse } from "../types";

interface FuelLogFormProps {
  jobs: AssignedJob[];
  onRefresh: () => Promise<void>;
}

export function FuelLogForm({ jobs, onRefresh }: FuelLogFormProps) {
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [litersFilled, setLitersFilled] = useState<string>("");
  const [hourMeter, setHourMeter] = useState<string>("");
  const [costInr, setCostInr] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedLog, setSavedLog] = useState<FieldFuelResponse | null>(null);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const lastKnownMeter = useMemo(() => {
    if (!selectedJob) return null;
    const readings: number[] = [];
    if (selectedJob.machine.last_hour_meter !== undefined && selectedJob.machine.last_hour_meter !== null) {
      readings.push(selectedJob.machine.last_hour_meter);
    }
    if (selectedJob.start_hour_meter !== undefined && selectedJob.start_hour_meter !== null) {
      readings.push(selectedJob.start_hour_meter);
    }
    if (selectedJob.end_hour_meter !== undefined && selectedJob.end_hour_meter !== null) {
      readings.push(selectedJob.end_hour_meter);
    }
    for (const fl of selectedJob.fuel_logs) {
      if (fl.hour_meter_at_refuel !== undefined && fl.hour_meter_at_refuel !== null) {
        readings.push(fl.hour_meter_at_refuel);
      }
    }
    return readings.length > 0 ? Math.max(...readings) : null;
  }, [selectedJob]);

  useEffect(() => {
    if (!selectedJob) return;
    setSelectedJobId(selectedJob.id);
    if (lastKnownMeter !== null && hourMeter === "") {
      setHourMeter(String(lastKnownMeter));
    }
  }, [selectedJob?.id, lastKnownMeter]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedJob || submitting) return;
    setErrorMsg(null);

    const litersVal = Number(litersFilled);
    if (!Number.isFinite(litersVal) || litersVal <= 0) {
      setErrorMsg("Diesel liters filled must be greater than zero.");
      return;
    }

    const meterVal = Number(hourMeter);
    if (hourMeter.trim() === "" || !Number.isFinite(meterVal) || meterVal < 0) {
      setErrorMsg("Enter a valid non-negative hour-meter reading.");
      return;
    }
    if (lastKnownMeter !== null && meterVal < lastKnownMeter) {
      setErrorMsg(
        `Hour-meter reading (${meterVal}) cannot be less than previous reading (${lastKnownMeter}).`
      );
      return;
    }

    let costVal: number | undefined;
    if (costInr.trim() !== "") {
      const parsed = Number(costInr);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setErrorMsg("Fuel cost (INR) cannot be negative.");
        return;
      }
      costVal = parsed;
    }

    setSubmitting(true);
    try {
      const res = await fieldToolsService.recordFieldFuel({
        machine_id: selectedJob.machine.id,
        job_id: selectedJob.id,
        liters_filled: litersVal,
        hour_meter_reading: meterVal,
        cost_inr: costVal,
        notes: notes.trim() || undefined,
      });
      setSavedLog(res);
      setLitersFilled("");
      setCostInr("");
      setNotes("");
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof FieldToolsApiError || err instanceof Error
          ? err.message
          : "Failed to record diesel fill"
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!selectedJob) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        No assigned jobs/machines available for fuel attribution.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900">Diesel / Fuel Attribution</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Log diesel fills against the active machine and job with meter continuity checks.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Active Job & Machine *
          </label>
          <select
            value={selectedJob.id}
            onChange={(e) => {
              setSelectedJobId(e.target.value);
              setHourMeter("");
              setSavedLog(null);
            }}
            className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base"
          >
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.id} — {job.machine.name} ({job.farmer.name})
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Machine ID: <strong>{selectedJob.machine.id}</strong>
            {lastKnownMeter !== null && (
              <>
                {" "}
                • Last meter: <strong>{lastKnownMeter} hrs</strong>
              </>
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Diesel Filled (Liters) *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              value={litersFilled}
              onChange={(e) => setLitersFilled(e.target.value)}
              placeholder="e.g. 20.00"
              className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Hour Meter Reading *
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              required
              value={hourMeter}
              onChange={(e) => setHourMeter(e.target.value)}
              placeholder="e.g. 1244.50"
              className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base font-medium"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Fuel Cost (INR, Optional)
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            value={costInr}
            onChange={(e) => setCostInr(e.target.value)}
            placeholder="e.g. 1850.00"
            className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pump receipt or refuel remarks"
            className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[52px] w-full rounded-xl bg-slate-900 px-4 py-3 text-base font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting ? "Saving Diesel Log..." : "Save Diesel Fill"}
        </button>
      </form>

      {savedLog && (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            Diesel Fill Recorded • {savedLog.fuel_log_id}
          </p>
          <p className="mt-1">
            <strong>{savedLog.liters_filled} L</strong> at{" "}
            <strong>{savedLog.hour_meter_reading} hrs</strong>
            {savedLog.cost_inr ? ` • ₹${savedLog.cost_inr}` : ""}
          </p>
        </section>
      )}
    </div>
  );
}
