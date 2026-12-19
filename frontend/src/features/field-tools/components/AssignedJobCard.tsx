"use client";

import type { AssignedJob, JobStatus } from "../types";

const STATUS_BADGE: Record<JobStatus, { label: string; className: string }> = {
  assigned: {
    label: "Assigned",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
  in_progress: {
    label: "In Progress",
    className: "bg-sky-100 text-sky-800 border-sky-200",
  },
  completed: {
    label: "Completed",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

interface AssignedJobCardProps {
  job: AssignedJob;
  fuelLogsEnabled: boolean;
  onViewDetails: (job: AssignedJob) => void;
  onStart: (job: AssignedJob) => void;
  onComplete: (job: AssignedJob) => void;
  onHourMeter: (job: AssignedJob) => void;
  onFuelLog: (job: AssignedJob) => void;
}

export function AssignedJobCard({
  job,
  fuelLogsEnabled,
  onViewDetails,
  onStart,
  onComplete,
  onHourMeter,
  onFuelLog,
}: AssignedJobCardProps) {
  const badge = STATUS_BADGE[job.status];

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {job.id} • {job.scheduled_date}
          </p>
          <h3 className="mt-0.5 text-base font-semibold text-slate-900">
            {job.service_type}
          </h3>
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-2 text-sm text-slate-700 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Farmer</dt>
          <dd className="font-medium">
            {job.farmer.name}
            {job.farmer.phone ? ` (${job.farmer.phone})` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Village & Field</dt>
          <dd className="font-medium">
            {job.field.village_name} • {job.field.area} {job.field.area_unit}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Machine</dt>
          <dd className="font-medium">
            {job.machine.name}
            {job.machine.registration_no ? ` (${job.machine.registration_no})` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Hour Meter</dt>
          <dd className="font-medium">
            {job.machine.hour_meter_required
              ? job.start_hour_meter !== undefined && job.start_hour_meter !== null
                ? `Start: ${job.start_hour_meter}${
                    job.end_hour_meter !== undefined && job.end_hour_meter !== null
                      ? ` → End: ${job.end_hour_meter}`
                      : ""
                  }`
                : `Required (last: ${job.machine.last_hour_meter ?? "N/A"})`
              : "Not required"}
          </dd>
        </div>
      </dl>

      {job.status === "completed" && (
        <div className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-900">
          Completed Area: <strong>{job.completed_area}</strong>{" "}
          {job.area_unit ?? job.field.area_unit}
          {job.elapsed_hours !== undefined && job.elapsed_hours !== null && (
            <>
              {" "}
              • Elapsed Hours: <strong>{job.elapsed_hours} hrs</strong>
            </>
          )}
        </div>
      )}

      {job.notes && (
        <p className="mt-2 text-xs text-slate-600">
          <span className="font-medium">Notes:</span> {job.notes}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => onViewDetails(job)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Details
        </button>

        {job.status === "assigned" && (
          <button
            type="button"
            onClick={() => onStart(job)}
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Start Job
          </button>
        )}

        {job.status === "in_progress" && (
          <>
            <button
              type="button"
              onClick={() => onComplete(job)}
              className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
            >
              Complete Job
            </button>
            <button
              type="button"
              onClick={() => onHourMeter(job)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Log Hour Meter
            </button>
            {fuelLogsEnabled && (
              <button
                type="button"
                onClick={() => onFuelLog(job)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Log Fuel
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}
