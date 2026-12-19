"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FieldToolsApiError,
  fieldToolsService,
  getFieldToolsFeatureFlags,
} from "../services/fieldToolsService";
import type {
  AssignedJob,
  FuelLogCreateRequest,
  HourMeterCreateRequest,
  JobCompleteRequest,
  JobStartRequest,
  ToolCheckoutRequest,
  ToolRecord,
  ToolReturnRequest,
} from "../types";

export function useFieldTools() {
  const [jobs, setJobs] = useState<AssignedJob[]>([]);
  const [tools, setTools] = useState<ToolRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const flags = getFieldToolsFeatureFlags();

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jobList, toolList] = await Promise.all([
        fieldToolsService.getOperatorJobs(),
        fieldToolsService.getTools(),
      ]);
      setJobs(jobList);
      setTools(toolList);
    } catch (err) {
      const message =
        err instanceof FieldToolsApiError || err instanceof Error
          ? err.message
          : "Failed to load operator workspace";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const runAction = useCallback(
    async <T,>(action: () => Promise<T>, successText: string): Promise<T | null> => {
      if (submitting) {
        return null;
      }
      setSubmitting(true);
      setError(null);
      setBannerMessage(null);
      try {
        const result = await action();
        await refreshAll();
        setBannerMessage(successText);
        return result;
      } catch (err) {
        const message =
          err instanceof FieldToolsApiError || err instanceof Error
            ? err.message
            : "Operation failed";
        setError(message);
        return null;
      } finally {
        setSubmitting(false);
      }
    },
    [refreshAll, submitting]
  );

  return {
    jobs,
    tools,
    flags,
    loading,
    submitting,
    error,
    bannerMessage,
    clearError: () => setError(null),
    clearBanner: () => setBannerMessage(null),
    refreshAll,
    startJob: (jobId: string, payload: JobStartRequest) =>
      runAction(() => fieldToolsService.startJob(jobId, payload), "Job started"),
    completeJob: (jobId: string, payload: JobCompleteRequest) =>
      runAction(() => fieldToolsService.completeJob(jobId, payload), "Job completed"),
    recordHourMeter: (jobId: string, payload: HourMeterCreateRequest) =>
      runAction(
        () => fieldToolsService.recordHourMeter(jobId, payload),
        "Hour-meter reading recorded"
      ),
    recordFuelLog: (jobId: string, payload: FuelLogCreateRequest) =>
      runAction(() => fieldToolsService.recordFuelLog(jobId, payload), "Fuel log saved"),
    checkoutTool: (toolId: string, payload: ToolCheckoutRequest) =>
      runAction(() => fieldToolsService.checkoutTool(toolId, payload), "Tool checked out"),
    returnTool: (toolId: string, payload: ToolReturnRequest) =>
      runAction(() => fieldToolsService.returnTool(toolId, payload), "Tool returned"),
  };
}
