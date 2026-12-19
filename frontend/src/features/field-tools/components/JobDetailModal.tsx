"use client";

import type { AssignedJob } from "../types";
import { ModalShell } from "./ModalShell";

interface JobDetailModalProps {
  job: AssignedJob;
  onClose: () => void;
}

export function JobDetailModal({ job, onClose }: JobDetailModalProps) {
  return (
    <ModalShell
      title={`Job Details: ${job.service_type}`}
      subtitle={`${job.id} • Assignment ${job.assignment_id} • Booking ${job.booking_id}`}
      onClose={onClose}
    >
      <div className="max-h-[70vh] space-y-4 overflow-y-auto text-sm text-slate-700">
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
          <div>
            <p className="text-xs text-slate-500">Status</p>
            <p className="font-semibold capitalize text-slate-900">
              {job.status.replace("_", " ")}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Scheduled Date</p>
            <p className="font-medium text-slate-900">{job.scheduled_date}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Farmer</p>
            <p className="font-medium text-slate-900">
              {job.farmer.name}
              {job.farmer.phone ? ` (${job.farmer.phone})` : ""}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Village & Registered Area</p>
            <p className="font-medium text-slate-900">
              {job.field.village_name} • {job.field.area} {job.field.area_unit}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Machine</p>
            <p className="font-medium text-slate-900">{job.machine.name}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Conditions (Start / End)</p>
            <p className="font-medium capitalize text-slate-900">
              {job.machine_condition_start ?? "—"} / {job.machine_condition_end ?? "—"}
            </p>
          </div>
        </div>

        {(job.started_at || job.completed_at) && (
          <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
            {job.started_at && (
              <p>
                <span className="text-slate-500">Started:</span>{" "}
                {new Date(job.started_at).toLocaleString()}
              </p>
            )}
            {job.completed_at && (
              <p>
                <span className="text-slate-500">Completed:</span>{" "}
                {new Date(job.completed_at).toLocaleString()}
              </p>
            )}
            {job.completed_area !== undefined && job.completed_area !== null && (
              <p>
                <span className="text-slate-500">Completed Area:</span>{" "}
                <strong>
                  {job.completed_area} {job.area_unit ?? job.field.area_unit}
                </strong>
              </p>
            )}
          </div>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Hour-Meter Records ({job.hour_meter_records.length})
          </h3>
          {job.hour_meter_records.length === 0 ? (
            <p className="mt-1 text-xs text-slate-500">No hour-meter readings recorded.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {job.hour_meter_records.map((rec) => (
                <li
                  key={rec.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <span className="font-medium capitalize">
                    {rec.reading_type}: {rec.reading_value} hrs
                  </span>
                  <span className="text-slate-500">
                    {new Date(rec.recorded_at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {job.fuel_logs.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Fuel Logs ({job.fuel_logs.length})
            </h3>
            <ul className="mt-1.5 space-y-1.5">
              {job.fuel_logs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <span className="font-medium">{log.liters} L</span>
                  <span className="text-slate-500">
                    {new Date(log.logged_at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {job.evidence_refs.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Evidence References
            </h3>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">
              {job.evidence_refs.map((ref) => (
                <li key={ref}>{ref}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
