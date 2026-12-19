"use client";

import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  FieldToolsApiError,
  fieldToolsService,
} from "../services/fieldToolsService";
import type { AssignedJob, FieldJobCompleteResponse } from "../types";

interface MobileJobLoggerProps {
  jobs: AssignedJob[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function MobileJobLogger({ jobs, loading, onRefresh }: MobileJobLoggerProps) {
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [startMeter, setStartMeter] = useState<string>("");
  const [endMeter, setEndMeter] = useState<string>("");
  const [completedArea, setCompletedArea] = useState<string>("");
  const [stuckInSoil, setStuckInSoil] = useState<boolean>(false);
  const [pauseMinutes, setPauseMinutes] = useState<number>(0);
  const [evidenceRef, setEvidenceRef] = useState<string>("");
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const [farmerConfirmed, setFarmerConfirmed] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completionResult, setCompletionResult] =
    useState<FieldJobCompleteResponse | null>(null);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  useEffect(() => {
    if (!selectedJob) return;
    setSelectedJobId(selectedJob.id);
    setCompletedArea(String(selectedJob.field.area));
    const initialStart =
      selectedJob.start_hour_meter ?? selectedJob.machine.last_hour_meter ?? "";
    setStartMeter(initialStart !== "" ? String(initialStart) : "");
    setEndMeter(
      selectedJob.end_hour_meter !== undefined && selectedJob.end_hour_meter !== null
        ? String(selectedJob.end_hour_meter)
        : ""
    );
    setErrorMsg(null);
  }, [selectedJob?.id]);

  // Live Decimal-safe preview in hundredths of an hour
  const preview = useMemo(() => {
    const s = Number(startMeter);
    const e = Number(endMeter);
    const hasMeters =
      startMeter.trim() !== "" &&
      endMeter.trim() !== "" &&
      Number.isFinite(s) &&
      Number.isFinite(e) &&
      e >= s;

    const rawHundredths = hasMeters ? Math.round((e - s) * 100) : 0;
    const excludedMinutes = stuckInSoil ? Math.max(0, pauseMinutes) : 0;
    const excludedHundredths = Math.round((excludedMinutes / 60) * 100);
    const billableHundredths = Math.max(0, rawHundredths - excludedHundredths);

    return {
      rawHours: (rawHundredths / 100).toFixed(2),
      excludedHours: (excludedHundredths / 100).toFixed(2),
      billableHours: (billableHundredths / 100).toFixed(2),
      excludedMinutes,
    };
  }, [startMeter, endMeter, stuckInSoil, pauseMinutes]);

  const handleQuickStart = async () => {
    if (!selectedJob || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const parsedStart = startMeter.trim() !== "" ? Number(startMeter) : undefined;
      await fieldToolsService.startJob(selectedJob.id, {
        start_hour_meter:
          parsedStart !== undefined && Number.isFinite(parsedStart) ? parsedStart : undefined,
        machine_condition: "good",
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof FieldToolsApiError || err instanceof Error
          ? err.message
          : "Unable to start job"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handlePhotoUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoStatus("Compressing photo...");
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 800;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL("image/jpeg", 0.65);
          const kb = Math.round((compressed.length * 3) / 4 / 1024);
          setEvidenceRef(`${file.name} (compressed ${canvas.width}x${canvas.height}, ~${kb}KB)`);
          setPhotoStatus(`Compressed: ${file.name} (~${kb}KB)`);
        } else {
          setEvidenceRef(file.name);
          setPhotoStatus(`Attached: ${file.name}`);
        }
      };
      img.onerror = () => {
        setEvidenceRef(file.name);
        setPhotoStatus(`Attached: ${file.name}`);
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCompleteSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedJob || submitting) return;
    setErrorMsg(null);

    const areaVal = Number(completedArea);
    if (!Number.isFinite(areaVal) || areaVal <= 0) {
      setErrorMsg("Completed area (acres) must be greater than zero.");
      return;
    }

    const startVal = startMeter.trim() !== "" ? Number(startMeter) : undefined;
    const endVal = endMeter.trim() !== "" ? Number(endMeter) : undefined;

    if (
      selectedJob.machine.hour_meter_required &&
      (startVal === undefined || endVal === undefined)
    ) {
      setErrorMsg("Start and End hour-meter readings are required for this machine.");
      return;
    }
    if (startVal !== undefined && endVal !== undefined && endVal < startVal) {
      setErrorMsg("End hour-meter cannot be less than Start hour-meter.");
      return;
    }

    const activePauseMinutes = stuckInSoil ? pauseMinutes : 0;

    setSubmitting(true);
    try {
      const result = await fieldToolsService.completeFieldJob(selectedJob.id, {
        completed_area_acres: areaVal,
        start_hour_meter: startVal,
        end_hour_meter: endVal,
        pause_reason: stuckInSoil ? "STUCK_IN_SOIL" : undefined,
        pause_minutes: activePauseMinutes,
        evidence_ref: evidenceRef.trim() || undefined,
        farmer_confirmed: farmerConfirmed,
        notes: notes.trim() || undefined,
      });
      setCompletionResult(result);
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof FieldToolsApiError || err instanceof Error
          ? err.message
          : "Failed to complete job"
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && jobs.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
        Loading assigned jobs...
      </div>
    );
  }

  if (!selectedJob) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        No assigned jobs available.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Large-tap job selector strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {jobs.map((job) => {
          const active = job.id === selectedJob.id;
          return (
            <button
              key={job.id}
              type="button"
              onClick={() => {
                setSelectedJobId(job.id);
                setCompletionResult(null);
              }}
              className={`min-h-[48px] shrink-0 rounded-xl border px-4 py-2.5 text-left transition ${
                active
                  ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              <p className="text-xs font-semibold uppercase opacity-80">
                {job.id} • {job.status.replace("_", " ")}
              </p>
              <p className="text-sm font-bold">{job.service_type}</p>
            </button>
          );
        })}
      </div>

      {/* Active Job Summary Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {selectedJob.scheduled_date} • {selectedJob.booking_id}
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900">
              {selectedJob.service_type}
            </h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold uppercase text-slate-800">
            {selectedJob.status.replace("_", " ")}
          </span>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-2.5 text-sm">
          <div className="rounded-xl bg-slate-50 p-2.5">
            <dt className="text-xs text-slate-500">Farmer</dt>
            <dd className="font-semibold text-slate-900">{selectedJob.farmer.name}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <dt className="text-xs text-slate-500">Village & Area</dt>
            <dd className="font-semibold text-slate-900">
              {selectedJob.field.village_name} • {selectedJob.field.area} ac
            </dd>
          </div>
          <div className="col-span-2 rounded-xl bg-slate-50 p-2.5">
            <dt className="text-xs text-slate-500">Assigned Machine</dt>
            <dd className="font-semibold text-slate-900">{selectedJob.machine.name}</dd>
          </div>
        </dl>

        {selectedJob.status === "assigned" && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleQuickStart()}
            className="mt-4 min-h-[52px] w-full rounded-xl bg-emerald-600 px-4 py-3 text-base font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting ? "Starting..." : "Start Field Job Now"}
          </button>
        )}
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-800">
          {errorMsg}
        </div>
      )}

      {completionResult && (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            Handoff Ready • {completionResult.status}
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white p-2">
              <p className="text-[11px] text-slate-500">Raw Hours</p>
              <p className="text-base font-bold">{completionResult.raw_hours}</p>
            </div>
            <div className="rounded-lg bg-white p-2">
              <p className="text-[11px] text-slate-500">Soil Pause</p>
              <p className="text-base font-bold text-amber-700">
                {completionResult.stuck_in_soil_minutes}m
              </p>
            </div>
            <div className="rounded-lg bg-white p-2">
              <p className="text-[11px] text-slate-500">Billable Hrs</p>
              <p className="text-base font-bold text-emerald-700">
                {completionResult.billable_hours}
              </p>
            </div>
          </div>
          <p className="mt-2 text-xs">
            Completed Area: <strong>{completionResult.completed_area_acres} acres</strong>
          </p>
        </section>
      )}

      {/* Large-Tap Mobile Completion Form */}
      {selectedJob.status === "in_progress" && (
        <form
          onSubmit={handleCompleteSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <h3 className="text-base font-bold text-slate-900">Mobile Job Logger</h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Start Hour Meter {selectedJob.machine.hour_meter_required ? "*" : "(Optional)"}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={startMeter}
                onChange={(e) => setStartMeter(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                End Hour Meter {selectedJob.machine.hour_meter_required ? "*" : "(Optional)"}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={endMeter}
                onChange={(e) => setEndMeter(e.target.value)}
                placeholder="e.g. 1246.5"
                className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base font-medium"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Completed Area (Acres) *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              value={completedArea}
              onChange={(e) => setCompletedArea(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base font-medium"
            />
          </div>

          {/* One-Tap STUCK_IN_SOIL Pause Logger */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-amber-950">STUCK_IN_SOIL Pause</p>
                <p className="text-xs text-amber-800">
                  Excluded automatically from default billable hours
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !stuckInSoil;
                  setStuckInSoil(next);
                  if (next && pauseMinutes === 0) setPauseMinutes(15);
                  if (!next) setPauseMinutes(0);
                }}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-bold ${
                  stuckInSoil
                    ? "bg-amber-700 text-white"
                    : "border border-amber-300 bg-white text-amber-900"
                }`}
              >
                {stuckInSoil ? "Pause Active" : "Tap to Log Pause"}
              </button>
            </div>

            {stuckInSoil && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  {[15, 30, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setPauseMinutes((prev) => prev + mins)}
                      className="min-h-[44px] flex-1 rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold text-amber-900 hover:bg-amber-100"
                    >
                      +{mins}m
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPauseMinutes(0)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                  >
                    Reset
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-amber-950">
                    Pause Duration (minutes)
                  </label>
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={pauseMinutes}
                    onChange={(e) => setPauseMinutes(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-amber-300 bg-white px-3 text-base font-semibold"
                  />
                </div>
              </div>
            )}

            {/* Real-time Raw vs Excluded vs Net Billable Breakdown */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-2.5 text-center text-xs">
              <div>
                <p className="text-slate-500">Raw Hrs</p>
                <p className="text-sm font-bold text-slate-900">{preview.rawHours}</p>
              </div>
              <div>
                <p className="text-slate-500">Excluded</p>
                <p className="text-sm font-bold text-amber-700">
                  -{preview.excludedHours} ({preview.excludedMinutes}m)
                </p>
              </div>
              <div>
                <p className="text-slate-500">Billable Hrs</p>
                <p className="text-sm font-bold text-emerald-700">{preview.billableHours}</p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Completion Photo (Compressed) / Evidence Reference (Optional)
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:min-h-[40px] file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-200"
            />
            {photoStatus && (
              <p className="mt-1 text-xs font-medium text-emerald-700">{photoStatus}</p>
            )}
            <input
              type="text"
              value={evidenceRef}
              onChange={(e) => setEvidenceRef(e.target.value)}
              placeholder="e.g. photo-north-plot.jpg"
              className="mt-2 min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 text-base"
            />
          </div>

          <label className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={farmerConfirmed}
              onChange={(e) => setFarmerConfirmed(e.target.checked)}
              className="h-5 w-5 rounded border-slate-300"
            />
            Farmer confirmed completion on site
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Field observations or remarks"
              className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-base"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[54px] w-full rounded-xl bg-sky-600 px-4 py-3 text-base font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-60"
          >
            {submitting ? "Submitting Completion..." : "Complete Job"}
          </button>
        </form>
      )}
    </div>
  );
}
