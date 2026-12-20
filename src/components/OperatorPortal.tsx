"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, Bell, CalendarDays, Camera, CheckCircle2, ClipboardList, Clock,
  FileText, Fuel, History, Inbox, LayoutDashboard, MapPin, Phone, Play, RefreshCw,
  Search, Star, Wallet, Wifi, WifiOff, Wrench,
} from "lucide-react";
import { PortalShell, type NavItem } from "./PortalShell";
import { EmptyState, Modal, StatCard, StatusBadge, Toast } from "./ui";
import { EQUIPMENT_IMAGES, formatINR } from "@/lib/constants";
import type { Lang } from "@/lib/i18n";

interface UserInfo {
  userId: number;
  name: string;
  email: string;
  role: string;
  operatorId?: number | null;
}

const BASE_OP_NAV: NavItem[] = [
  { id: "dashboard", label: "Today's Jobs", labelHi: "आज के कार्य", icon: LayoutDashboard },
  { id: "requests", label: "Requests", labelHi: "नए अनुरोध", icon: Inbox },
  { id: "history", label: "Past Works", labelHi: "पिछले कार्य", icon: History },
  { id: "payments", label: "Payments & Wages", labelHi: "भुगतान और वेतन", icon: Wallet },
  { id: "leave", label: "Apply Leave", labelHi: "अवकाश आवेदन", icon: CalendarDays },
  { id: "stuck", label: "Stuck-in-Soil", labelHi: "मिट्टी में फंसी मशीन", icon: AlertTriangle },
  { id: "diesel", label: "Diesel & Logs", labelHi: "डीज़ल और खराबी", icon: Fuel },
  { id: "notifications", label: "Alerts", labelHi: "सूचनाएं", icon: Bell },
];

interface OfflineItem {
  id: string;
  url: string;
  body: Record<string, unknown>;
  label: string;
}

const OFFLINE_KEY = "dharti_op_offline_queue";

export function OperatorPortal({ user }: { user: UserInfo }) {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [lang, setLang] = useState<Lang>("en");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [online, setOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineItem[]>([]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [jobs, setJobs] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [wages, setWages] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [operatorInfo, setOperatorInfo] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [equipment, setEquipment] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [notifications, setNotifications] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [upcomingBookings, setUpcomingBookings] = useState<any[]>([]);
  const [lunchBreak, setLunchBreak] = useState<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    activeBreak: any | null;
    todayBreakUsed: boolean;
    operatorStatus: string | null;
    loaded: boolean;
  }>({ activeBreak: null, todayBreakUsed: false, operatorStatus: null, loaded: false });
  const [breakCountdown, setBreakCountdown] = useState<string>("");
  const [breakLoading, setBreakLoading] = useState(false);
  const [breakPinModal, setBreakPinModal] = useState<"START" | "END" | null>(null);
  const [breakPin, setBreakPin] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [leaves, setLeaves] = useState<any[]>([]);
  const [leaveSummary, setLeaveSummary] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    start_date: new Date().toISOString().slice(0, 10),
    start_time: "08:00",
    end_date: new Date().toISOString().slice(0, 10),
    end_time: "18:00",
    leave_type: "FARM_WORK",
    reason: "",
  });

  // Form states
  const [startMeter, setStartMeter] = useState("");
  const [endMeter, setEndMeter] = useState("");
  const [areaCovered, setAreaCovered] = useState("");
  const [execNotes, setExecNotes] = useState("");
  const [execDieselLiters, setExecDieselLiters] = useState("");
  const [execDieselRate, setExecDieselRate] = useState("96");
  const [execStuck, setExecStuck] = useState(false);
  const [execStuckHours, setExecStuckHours] = useState("0.5");
  const [execStuckReason, setExecStuckReason] = useState("Wet black cotton soil");
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);

  const [stuckForm, setStuckForm] = useState({ duration_hours: "1", reason: "Wet black cotton soil after rain", location_text: "", recovery_status: "OPEN" });
  const [dieselForm, setDieselForm] = useState({ liters: "", rate_per_liter: "96", hour_meter_reading: "", notes: "" });
  const [bdForm, setBdForm] = useState({ equipment_id: "", severity: "HIGH", description: "" });
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceType, setEvidenceType] = useState("AFTER");
  const [evidenceCaption, setEvidenceCaption] = useState("");
  const [whModal, setWhModal] = useState<{ jobId: number; jobCode: string; eventType: "COLLECTED" | "DEPLOYED" } | null>(null);
  const [rejectModal, setRejectModal] = useState<{ jobId: number; jobCode: string; reason: string } | null>(null);
  const [finishPhoto, setFinishPhoto] = useState<File | null>(null);
  const [startModal, setStartModal] = useState<{ jobId: number; jobCode: string; meter: string; otp: string } | null>(null);
  const [lateModal, setLateModal] = useState<{ jobId: number; jobCode: string; late_mins: string; reason: string } | null>(null);
  const [subReqModal, setSubReqModal] = useState<{
    jobId: number;
    jobCode: string;
    reason: string;
    hours_worked_so_far: string;
    current_meter: string;
    handover_notes: string;
  } | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [cashUpdatingId, setCashUpdatingId] = useState<number | null>(null);
  const [cashOtpModal, setCashOtpModal] = useState<{
    jobId: number; jobCode: string; farmerName: string; invoiceNo?: string; amount?: number; otp: string; otpSent: boolean;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [finishModal, setFinishModal] = useState<any>(null);
  const [finishForm, setFinishForm] = useState({
    end_meter: "",
    actual_hours: "",
    diesel_liters: "",
    diesel_rate: "96",
    area_covered: "",
    stuck: false,
    stuck_hours: "0.5",
    stuck_reason: "Wet black cotton soil",
    notes: "",
    otp: "",
  });
  const [whForm, setWhForm] = useState({
    log_date: new Date().toISOString().slice(0, 10),
    log_time: new Date().toTimeString().slice(0, 5),
    meter_reading: "",
    notes: "",
  });
  const [pastFilter, setPastFilter] = useState<"ALL" | "COMPLETED" | "VERIFIED" | "DISPUTED" | "CANCELLED">("ALL");
  const [pastSearch, setPastSearch] = useState("");
  const [paySubTab, setPaySubTab] = useState<"collections" | "wages">("collections");
  const [photoPreview, setPhotoPreview] = useState<{ url: string; caption?: string; type?: string; jobCode?: string } | null>(null);

  useEffect(() => {
    setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const saved = localStorage.getItem(OFFLINE_KEY);
    if (saved) setOfflineQueue(JSON.parse(saved));

    const onUp = () => setOnline(true);
    const onDown = () => setOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [jRes, wRes, eRes, nRes, bRes, brRes, lvRes] = await Promise.all([
        fetch("/api/jobs"),
        fetch("/api/finance/wages"),
        fetch("/api/equipment"),
        fetch("/api/notifications"),
        fetch("/api/bookings"),
        fetch("/api/operators/break"),
        fetch("/api/operators/leaves"),
      ]);
      if (jRes.ok) {
        const jd = await jRes.json();
        const list = jd.jobs || [];
        setJobs(list);
        if (!selectedJobId && list[0]) {
          setSelectedJobId(String(list[0].id));
          setStartMeter(String(list[0].start_hour_meter ?? list[0].equipment_engine_hours ?? 0));
          setAreaCovered(String(list[0].area_covered_acres || list[0].area_acres || ""));
        }
      }
      if (wRes.ok) {
        const wd = await wRes.json();
        setWages(wd.wages || []);
        setOperatorInfo(wd.operatorInfo || null);
      }
      if (eRes.ok) {
        const ed = await eRes.json();
        setEquipment(ed.equipment || []);
        if (!bdForm.equipment_id && ed.equipment?.[0]) setBdForm((p) => ({ ...p, equipment_id: String(ed.equipment[0].id) }));
      }
      if (nRes.ok) setNotifications((await nRes.json()).notifications || []);
      if (bRes.ok) {
        const bd = await bRes.json();
        setUpcomingBookings(bd.bookings || []);
      }
      if (brRes.ok) {
        const brd = await brRes.json();
        setLunchBreak({
          activeBreak: brd.activeBreak || null,
          todayBreakUsed: Boolean(brd.todayBreakUsed),
          operatorStatus: brd.operatorStatus || null,
          loaded: true,
        });
      }
      if (lvRes.ok) {
        const lvd = await lvRes.json();
        setLeaves(lvd.leaves || []);
        setLeaveSummary(lvd.summary || { total: 0, pending: 0, approved: 0, rejected: 0 });
      }
    } catch {
      // Offline mode
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!lunchBreak.activeBreak?.ends_at) {
      setBreakCountdown("");
      return;
    }
    const tick = () => {
      const diff = new Date(lunchBreak.activeBreak.ends_at).getTime() - Date.now();
      if (diff <= 0) {
        setBreakCountdown("00:00");
        loadAll();
        return;
      }
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setBreakCountdown(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lunchBreak.activeBreak, loadAll]);

  const handleLunchBreak = async (action: "START" | "END") => {
    setBreakLoading(true);
    try {
      const res = await fetch("/api/operators/break", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const d = await res.json();
      if (!res.ok) {
        setToast({ msg: d.error || "Could not update lunch break", type: "error" });
        return;
      }
      setLunchBreak({
        activeBreak: d.activeBreak || null,
        todayBreakUsed: Boolean(d.todayBreakUsed),
        operatorStatus: d.operatorStatus || null,
        loaded: true,
      });
      setToast({
        msg: action === "START"
          ? "1-hour lunch break started. You are OFFLINE — no one can see you available for 1 hr."
          : "Lunch break ended. You are back ONLINE!",
        type: "success",
      });
      loadAll();
    } finally {
      setBreakLoading(false);
    }
  };

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveSubmitting(true);
    try {
      const res = await fetch("/api/operators/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leaveForm),
      });
      const d = await res.json();
      if (!res.ok) {
        setToast({ msg: d.error || "Failed to apply for leave", type: "error" });
        return;
      }
      setToast({ msg: `Leave request ${d.leave_code} sent to Manager!`, type: "success" });
      setLeaveForm((p) => ({ ...p, reason: "" }));
      loadAll();
    } finally {
      setLeaveSubmitting(false);
    }
  };

  const handleCancelLeave = async (leaveId: number) => {
    const res = await fetch("/api/operators/leaves", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leave_id: leaveId, action: "CANCEL" }),
    });
    const d = await res.json();
    if (!res.ok) {
      setToast({ msg: d.error || "Could not cancel leave", type: "error" });
      return;
    }
    setToast({ msg: "Leave request cancelled.", type: "success" });
    loadAll();
  };

  const queueOrPost = async (url: string, body: Record<string, unknown>, label: string) => {
    if (!navigator.onLine) {
      const next = [...offlineQueue, { id: String(Date.now()), url, body: { ...body, offline_synced: false }, label }];
      setOfflineQueue(next);
      localStorage.setItem(OFFLINE_KEY, JSON.stringify(next));
      setToast({ msg: `Saved offline: ${label}. Will sync when online.`, type: "success" });
      return true;
    }
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json();
    if (!res.ok) {
      setToast({ msg: d.error || "Update failed", type: "error" });
      return false;
    }
    setToast({ msg: label, type: "success" });
    loadAll();
    return true;
  };

  const syncOfflineQueue = async () => {
    if (!navigator.onLine) {
      setToast({ msg: "Still offline. Connect to internet to sync.", type: "error" });
      return;
    }
    const remaining: OfflineItem[] = [];
    for (const item of offlineQueue) {
      try {
        const res = await fetch(item.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...item.body, offline_synced: true }) });
        if (!res.ok) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    setOfflineQueue(remaining);
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(remaining));
    setToast({ msg: remaining.length === 0 ? "All offline updates synced!" : `${remaining.length} items pending`, type: "success" });
    loadAll();
  };

  const captureGPS = () => {
    if (!navigator.geolocation) {
      setToast({ msg: "GPS not supported on this device", type: "error" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        setToast({ msg: "GPS coordinates captured", type: "success" });
      },
      () => setToast({ msg: "Location permission denied", type: "error" })
    );
  };

  const selectedJob = jobs.find((j) => String(j.id) === selectedJobId) || jobs[0];

  const handleCompleteWithDetails = async () => {
    if (!selectedJob) return;
    if (execStuck && Number(execStuckHours) > 0) {
      await queueOrPost(
        `/api/jobs/${selectedJob.id}/stuck`,
        { duration_hours: Number(execStuckHours), reason: execStuckReason, recovery_status: "RECOVERED" },
        `Stuck time logged (${execStuckHours} hrs)`
      );
    }
    if (execDieselLiters && Number(execDieselLiters) > 0) {
      await queueOrPost(
        `/api/jobs/${selectedJob.id}/diesel`,
        { liters: Number(execDieselLiters), rate_per_liter: Number(execDieselRate || 96), hour_meter_reading: endMeter ? Number(endMeter) : undefined },
        `Diesel logged (${execDieselLiters} L)`
      );
    }
    const ok = await queueOrPost(
      `/api/jobs/${selectedJob.id}/status`,
      {
        status: "IN_PROGRESS",
        request_completion: true,
        start_hour_meter: startMeter ? Number(startMeter) : undefined,
        end_hour_meter: endMeter ? Number(endMeter) : undefined,
        area_covered_acres: areaCovered ? Number(areaCovered) : undefined,
        notes: execNotes || undefined,
        gps_lat: gps?.lat ?? null,
        gps_lng: gps?.lng ?? null,
      },
      `Completion request sent for ${selectedJob.job_code}! Manager will review details and mark COMPLETED.`
    );
    if (ok) {
      setExecDieselLiters("");
      setExecStuck(false);
    }
  };

  const handleStatusUpdate = async (status: string) => {
    if (!selectedJob) return;
    await queueOrPost(
      `/api/jobs/${selectedJob.id}/status`,
      {
        status,
        start_hour_meter: startMeter ? Number(startMeter) : undefined,
        end_hour_meter: endMeter ? Number(endMeter) : undefined,
        area_covered_acres: areaCovered ? Number(areaCovered) : undefined,
        notes: execNotes || undefined,
        gps_lat: gps?.lat ?? null,
        gps_lng: gps?.lng ?? null,
      },
      status === "COMPLETED"
        ? `Job ${selectedJob.job_code} completed! Bill automatically updated for farmer.`
        : `Job ${selectedJob.job_code} → ${status}`
    );
  };

  const handleStuck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    await queueOrPost(`/api/jobs/${selectedJob.id}/stuck`, stuckForm, `Stuck-in-Soil logged (${stuckForm.duration_hours} hrs)`);
  };

  const handleDiesel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    const ok = await queueOrPost(`/api/jobs/${selectedJob.id}/diesel`, dieselForm, `Diesel fill logged (${dieselForm.liters} L)`);
    if (ok) setDieselForm({ liters: "", rate_per_liter: "96", hour_meter_reading: "", notes: "" });
  };

  const handleUploadEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob || !evidenceFile) {
      setToast({ msg: "Please select a field photo", type: "error" });
      return;
    }
    const fd = new FormData();
    fd.append("file", evidenceFile);
    fd.append("job_id", String(selectedJob.id));
    fd.append("evidence_type", evidenceType);
    fd.append("caption", evidenceCaption);
    if (gps) {
      fd.append("gps_lat", String(gps.lat));
      fd.append("gps_lng", String(gps.lng));
    }
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    if (res.ok) {
      setEvidenceFile(null);
      setEvidenceCaption("");
      setToast({ msg: "Field photo uploaded successfully", type: "success" });
      loadAll();
    } else setToast({ msg: "Upload failed", type: "error" });
  };

  const handleBreakdown = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await queueOrPost("/api/maintenance/breakdown", { ...bdForm, job_id: selectedJob?.id || null }, "Breakdown alert sent to Manager & Owner");
    if (ok) setBdForm({ ...bdForm, description: "" });
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal) return;
    const res = await fetch(`/api/jobs/${rejectModal.jobId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: rejectModal.reason }),
    });
    const d = await res.json();
    if (res.ok) {
      setRejectModal(null);
      setToast({ msg: `Request rejected & sent back to Manager to assign the next operator.`, type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Failed to reject request", type: "error" });
  };

  const sendJobOtp = async (jobId: number, action: "SEND_START_OTP" | "SEND_END_OTP") => {
    setOtpSending(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const d = await res.json();
      if (res.ok) {
        setToast({
          msg: action === "SEND_START_OTP"
            ? `Sign-In OTP sent to Farmer ${d.result?.sentTo || ""}. Ask farmer for the 4-digit code.`
            : `Sign-Off OTP sent to Farmer ${d.result?.sentTo || ""}. Ask farmer for the 4-digit code.`,
          type: "success",
        });
      } else {
        setToast({ msg: d.error || "Failed to send OTP", type: "error" });
      }
    } finally {
      setOtpSending(false);
    }
  };

  const handleLateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lateModal) return;
    const ok = await queueOrPost(
      `/api/jobs/${lateModal.jobId}/otp`,
      { action: "ARRIVING_LATE", late_mins: Number(lateModal.late_mins || 30), reason: lateModal.reason },
      `Late arrival (${lateModal.late_mins} mins) sent to Farmer & Manager`
    );
    if (ok) setLateModal(null);
  };

  const handleSubReqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subReqModal) return;
    const res = await fetch(`/api/jobs/${subReqModal.jobId}/substitute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "REQUEST_SUBSTITUTE",
        reason: subReqModal.reason,
        hours_worked_so_far: Number(subReqModal.hours_worked_so_far || 0),
        current_meter: subReqModal.current_meter ? Number(subReqModal.current_meter) : null,
        handover_notes: subReqModal.handover_notes,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setToast({ msg: `Urgent substitute requested for ${subReqModal.jobCode}. Manager & Farmer notified!`, type: "success" });
      setSubReqModal(null);
      loadAll();
    } else {
      setToast({ msg: d.error || "Failed to request substitute", type: "error" });
    }
  };

  const sendCashOtpToFarmer = async (jobId: number) => {
    setOtpSending(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/cash-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SEND_CASH_OTP" }),
      });
      const d = await res.json();
      if (res.ok) {
        setCashOtpModal((p) => (p && p.jobId === jobId ? { ...p, otpSent: true } : p));
        setToast({
          msg: `Cash Payment OTP sent to Farmer ${d.result?.sentTo || ""}. Ask Farmer for the 4-digit code.`,
          type: "success",
        });
      } else {
        setToast({ msg: d.error || "Failed to send Cash OTP", type: "error" });
      }
    } finally {
      setOtpSending(false);
    }
  };

  const handleFieldCashStatus = async (jobId: number, status: "PAID" | "UNPAID", otp?: string) => {
    setCashUpdatingId(jobId);
    try {
      const res = await fetch(`/api/jobs/${jobId}/cash-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, otp }),
      });
      const d = await res.json();
      if (res.ok) {
        if (status === "PAID") setCashOtpModal(null);
        setToast({
          msg: status === "PAID"
            ? (d.result?.alreadyPaid
                ? `Invoice ${d.result.invoiceNo} is already marked PAID.`
                : `Cash PAID verified with OTP (${d.result.invoiceNo} · ${d.result.paymentRef}). Receipt sent to Farmer, Manager & Owner!`)
            : `Marked UNPAID (${d.result.invoiceNo}). Invoice sent to Farmer & Manager.`,
          type: "success",
        });
        loadAll();
      } else {
        setToast({ msg: d.error || "Failed to update payment status", type: "error" });
      }
    } finally {
      setCashUpdatingId(null);
    }
  };

  const handleStartJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startModal) return;
    const ok = await queueOrPost(
      `/api/jobs/${startModal.jobId}/status`,
      { status: "IN_PROGRESS", start_hour_meter: Number(startModal.meter || 0), otp: startModal.otp.trim() },
      `Job ${startModal.jobCode} started! Sign-In OTP verified.`
    );
    if (ok) setStartModal(null);
  };

  const handleFinishJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finishModal) return;
    if (!finishPhoto && !(finishModal.evidence?.length > 0)) {
      setToast({ msg: "Please upload at least 1 field photo before completing work so the farmer can inspect and pay.", type: "error" });
      return;
    }
    if (finishPhoto && navigator.onLine) {
      const fd = new FormData();
      fd.append("file", finishPhoto);
      fd.append("job_id", String(finishModal.id));
      fd.append("evidence_type", "AFTER");
      fd.append("caption", finishForm.notes || "Completed field photo");
      const upRes = await fetch("/api/upload", { method: "POST", body: fd });
      if (!upRes.ok) {
        setToast({ msg: "Photo upload failed. Please retry.", type: "error" });
        return;
      }
    }
    if (finishForm.stuck && Number(finishForm.stuck_hours) > 0) {
      await queueOrPost(
        `/api/jobs/${finishModal.id}/stuck`,
        { duration_hours: Number(finishForm.stuck_hours), reason: finishForm.stuck_reason, recovery_status: "RECOVERED" },
        `Stuck-in-Soil logged (${finishForm.stuck_hours} hrs)`
      );
    }
    if (finishForm.diesel_liters && Number(finishForm.diesel_liters) > 0) {
      await queueOrPost(
        `/api/jobs/${finishModal.id}/diesel`,
        { liters: Number(finishForm.diesel_liters), rate_per_liter: Number(finishForm.diesel_rate || 96), hour_meter_reading: finishForm.end_meter ? Number(finishForm.end_meter) : undefined },
        `Diesel logged (${finishForm.diesel_liters} L)`
      );
    }
    const hrs = Number(finishForm.actual_hours || 0);
    const estWage = Math.round(hrs * Number(finishModal.hourly_wage_rate || 150));
    const ok = await queueOrPost(
      `/api/jobs/${finishModal.id}/status`,
      {
        status: "IN_PROGRESS",
        request_completion: true,
        start_hour_meter: finishModal.start_hour_meter ?? undefined,
        end_hour_meter: finishForm.end_meter ? Number(finishForm.end_meter) : undefined,
        actual_hours: hrs > 0 ? hrs : undefined,
        area_covered_acres: finishForm.area_covered ? Number(finishForm.area_covered) : undefined,
        notes: finishForm.notes || undefined,
        otp: finishForm.otp.trim(),
      },
      `Finished ${finishModal.job_code}! ${hrs} hrs saved — Wage ${formatINR(estWage)} sent to My Earnings & Manager.`
    );
    if (ok) {
      setFinishModal(null);
      setFinishPhoto(null);
    }
  };

  const handleWarehouseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whModal) return;
    const ok = await queueOrPost(
      `/api/jobs/${whModal.jobId}/warehouse`,
      {
        event_type: whModal.eventType,
        log_date: whForm.log_date,
        log_time: whForm.log_time,
        meter_reading: whForm.meter_reading ? Number(whForm.meter_reading) : undefined,
        notes: whForm.notes || undefined,
      },
      whModal.eventType === "COLLECTED"
        ? `Collected from Warehouse logged (${whForm.log_date} ${whForm.log_time})`
        : `Deployed in Warehouse logged (${whForm.log_date} ${whForm.log_time})`
    );
    if (ok) {
      setWhModal(null);
      setWhForm({ log_date: new Date().toISOString().slice(0, 10), log_time: new Date().toTimeString().slice(0, 5), meter_reading: "", notes: "" });
    }
  };

  const driveTimeMins = (km: unknown, explicit?: unknown) => {
    const exp = Number(explicit);
    if (Number.isFinite(exp) && exp > 0) return Math.round(exp);
    const d = Number(km);
    return Math.max(10, Math.round((Number.isFinite(d) && d > 0 ? d : 5) * 3));
  };
  const mapsUrl = (village?: string, field?: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${field ? `${field}, ` : ""}${village || ""}, Indore, Madhya Pradesh`)}`;

  const jobStatusRank: Record<string, number> = {
    IN_PROGRESS: 0,
    DISPUTED: 1,
    ON_THE_WAY: 2,
    PAUSED: 3,
    ACCEPTED: 4,
    ASSIGNED: 5,
    COMPLETED: 6,
  };
  const activeJobs = jobs
    .filter((j) => !["VERIFIED", "CANCELLED"].includes(j.status))
    .slice()
    .sort((a, b) => {
      const sa = jobStatusRank[a.status] ?? 9;
      const sb = jobStatusRank[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      const da = String(a.preferred_date || "9999-99-99");
      const db = String(b.preferred_date || "9999-99-99");
      if (da !== db) return da.localeCompare(db);
      const ta = String(a.scheduled_time || "99:99");
      const tb = String(b.scheduled_time || "99:99");
      if (ta !== tb) return ta.localeCompare(tb);
      return Number(a.distance_km || 999) - Number(b.distance_km || 999);
    });

  const bookingStatusRank: Record<string, number> = { ALLOCATED: 0, QUEUED: 1, WAITING: 2 };
  const sortedUpcomingBookings = upcomingBookings
    .slice()
    .sort((a, b) => {
      const da = String(a.preferred_date || "9999-99-99");
      const db = String(b.preferred_date || "9999-99-99");
      if (da !== db) return da.localeCompare(db);
      const sa = bookingStatusRank[a.status] ?? 9;
      const sb = bookingStatusRank[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      const qa = Number(a.queue_position || 999);
      const qb = Number(b.queue_position || 999);
      if (qa !== qb) return qa - qb;
      return Number(a.distance_km || 999) - Number(b.distance_km || 999);
    });
  const firstUpcoming = sortedUpcomingBookings[0] || null;
  const assignedRequests = jobs.filter((j) => j.status === "ASSIGNED");
  const disputedRequests = jobs.filter((j) => j.status === "DISPUTED");
  const pendingApprovalJobs = jobs.filter((j) => j.status === "IN_PROGRESS" && String(j.notes || "").includes("[COMPLETION_REQUESTED:"));
  const requestsCount = assignedRequests.length + disputedRequests.length;
  const pastJobs = jobs.filter((j) => ["COMPLETED", "VERIFIED", "DISPUTED", "CANCELLED"].includes(j.status));
  const filteredPastJobs = (pastFilter === "ALL" ? jobs : jobs.filter((j) => j.status === pastFilter)).filter((j) => {
    if (!pastSearch.trim()) return true;
    const q = pastSearch.toLowerCase();
    return [j.job_code, j.farmer_name, j.village_name, j.field_name, j.asset_code, j.category_name, j.invoice_no]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });
  const invoicedJobs = jobs.filter((j) => j.invoice_id);
  const pendingCashJobs = invoicedJobs.filter((j) => j.invoice_status !== "PAID");
  const totalCashCollected = invoicedJobs.reduce((s, j) => s + Number(j.invoice_paid || 0), 0);
  const totalCashPending = invoicedJobs.reduce((s, j) => s + Number(j.invoice_balance || 0), 0);
  const unreadNotifCount = notifications.filter((n) => !n.is_read).length;

  const totalEarned = wages.reduce((s, w) => s + Number(w.gross_wage || 0), 0);
  const totalPaid = wages.filter((w) => w.paid_status === "PAID").reduce((s, w) => s + Number(w.gross_wage || 0), 0);
  const totalPending = totalEarned - totalPaid;
  const totalHours = wages.reduce((s, w) => s + Number(w.hours_worked || 0), 0);

  const pastTotalHours = pastJobs.reduce((s, j) => s + Number(j.actual_hours || 0), 0);
  const pastTotalAcres = pastJobs.reduce((s, j) => s + Number(j.area_covered_acres || j.area_acres || 0), 0);
  const pastTotalDiesel = pastJobs.reduce((s, j) => s + Number(j.diesel_liters || 0), 0);
  const pastTotalStuck = pastJobs.reduce((s, j) => s + Number(j.stuck_hours || 0), 0);

  const OP_NAV: NavItem[] = BASE_OP_NAV.map((item) => {
    if (item.id === "dashboard" && activeJobs.length > 0) return { ...item, badge: activeJobs.length };
    if (item.id === "requests" && requestsCount > 0) return { ...item, badge: requestsCount };
    if (item.id === "history" && pastJobs.length > 0) return { ...item, badge: pastJobs.length };
    if (item.id === "payments" && pendingCashJobs.length > 0) return { ...item, badge: pendingCashJobs.length };
    if (item.id === "leave" && leaveSummary.pending > 0) return { ...item, badge: leaveSummary.pending };
    if (item.id === "notifications" && unreadNotifCount > 0) return { ...item, badge: unreadNotifCount };
    return item;
  });

  return (
    <PortalShell
      roleTitle={lang === "hi" ? "ऑपरेटर पोर्टल" : "Equipment Operator"}
      roleSubtitle={lang === "hi" ? "मोबाइल फील्ड ऐप" : "Mobile-First Field App"}
      userName={user.name}
      userEmail={user.email}
      navItems={OP_NAV}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      lang={lang}
      onToggleLang={() => setLang((l) => (l === "hi" ? "en" : "hi"))}
    >
      {/* Connectivity, Offline Queue & 1-Hr Lunch Break Switch */}
      <div className={`mb-4 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold border ${
        lunchBreak.activeBreak
          ? "bg-red-50 border-red-200 text-red-950"
          : online ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-amber-100 border-amber-300 text-amber-950"
      }`}>
        <div className="flex flex-wrap items-center gap-2">
          {lunchBreak.activeBreak ? (
            <>
              <Clock className="w-4 h-4 text-red-600" />
              <span>
                {lang === "hi" ? "लंच ब्रेक (ऑफ़लाइन):" : "On Lunch Break (OFFLINE):"} <b>{breakCountdown || "60:00"}</b> {lang === "hi" ? "शेष — कोई आपको उपलब्ध नहीं देख सकता" : `left (until ${new Date(lunchBreak.activeBreak.ends_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}) — hidden from availability`}
              </span>
            </>
          ) : (
            <>
              {online ? <Wifi className="w-4 h-4 text-emerald-600" /> : <WifiOff className="w-4 h-4 text-amber-700" />}
              <span>{online ? (lang === "hi" ? "ऑनलाइन — लाइव डेटा सिंक" : "Online — Live Sync Active") : (lang === "hi" ? "ऑफ़लाइन मोड — डेटा फ़ोन में सहेजा जाएगा" : "Offline Mode — Updates queued locally")}</span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!lunchBreak.loaded ? null : lunchBreak.activeBreak ? (
            <button
              type="button"
              role="switch"
              aria-checked={false}
              disabled={breakLoading}
              onClick={() => { setBreakPin(""); setBreakPinModal("END"); }}
              title="Click to end lunch break early & go back ON"
              className="relative inline-flex items-center h-8 w-[86px] rounded-full bg-red-600 hover:bg-red-700 transition-colors px-1.5 shadow-inner disabled:opacity-60 cursor-pointer"
            >
              <span className="h-6 w-6 rounded-full bg-white shadow transform transition-transform" />
              <span className="ml-auto pr-1.5 text-[11px] font-extrabold tracking-wide text-white">OFF</span>
            </button>
          ) : lunchBreak.todayBreakUsed ? (
            <button
              type="button"
              role="switch"
              aria-checked={false}
              disabled
              title="Today's 1-hr lunch break has already been used"
              className="relative inline-flex items-center h-8 w-[92px] rounded-full bg-blue-600 px-2 shadow-inner cursor-not-allowed opacity-95"
            >
              <span className="text-[11px] font-extrabold tracking-wide text-white pl-0.5">USED</span>
              <span className="ml-auto h-5.5 w-5.5 rounded-full bg-white/95 shadow" style={{ width: "22px", height: "22px" }} />
            </button>
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={true}
              disabled={breakLoading}
              onClick={() => { setBreakPin(""); setBreakPinModal("START"); }}
              title="Click to turn OFF for 1-hr lunch break"
              className="relative inline-flex items-center h-8 w-[86px] rounded-full bg-emerald-600 hover:bg-emerald-700 transition-colors px-1.5 shadow-inner disabled:opacity-60 cursor-pointer"
            >
              <span className="pl-1.5 text-[11px] font-extrabold tracking-wide text-white">ON</span>
              <span className="ml-auto h-6 w-6 rounded-full bg-white shadow transform transition-transform" />
            </button>
          )}
          {offlineQueue.length > 0 && (
            <button onClick={syncOfflineQueue} className="inline-flex items-center gap-1.5 rounded-lg bg-forest-800 text-limeaccent-300 px-3 py-1">
              <RefreshCw className="w-3.5 h-3.5" /> Sync ({offlineQueue.length})
            </button>
          )}
        </div>
      </div>

      {/* Job Selector */}
      {jobs.length > 0 && !["earnings", "payments", "leave", "notifications", "profile", "alerts", "breakdown", "history", "requests"].includes(activeTab) && (
        <div className="mb-4 dharti-card p-3.5 flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-forest-900">{lang === "hi" ? "चुना गया कार्य:" : "Active Job:"}</span>
          <select className="dharti-input max-w-md py-2" value={selectedJob?.id || ""} onChange={(e) => setSelectedJobId(e.target.value)}>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.job_code} — {j.farmer_name} ({j.village_name}) · {j.asset_code} [{j.status}]</option>
            ))}
          </select>
          <button type="button" onClick={captureGPS} className="dharti-btn-secondary text-xs py-2">
            <MapPin className="w-3.5 h-3.5" /> {gps ? `${gps.lat}, ${gps.lng}` : "Capture GPS"}
          </button>
        </div>
      )}

      {/* DASHBOARD / SCHEDULE */}
      {(activeTab === "dashboard" || activeTab === "schedule") && (
        <div className="space-y-4">
          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label={lang === "hi" ? "सक्रिय कार्य" : "Active Jobs"} value={activeJobs.length} sublabel={`${requestsCount} awaiting action`} icon={ClipboardList} accent="lime" />
            <StatCard label={lang === "hi" ? "आगामी अनुरोध" : "Upcoming Requests"} value={upcomingBookings.length} sublabel="In fair queue" icon={Inbox} accent="earth" />
            <StatCard label={lang === "hi" ? "कुल घंटे" : "Hours Logged"} value={totalHours.toFixed(1)} sublabel={`${pastJobs.length} past works`} icon={Clock} accent="forest" />
            <StatCard label={lang === "hi" ? "मेरी कमाई" : "Total Earnings"} value={formatINR(totalEarned)} sublabel={`Pending: ${formatINR(totalPending)}`} icon={Wallet} accent="forest" />
          </div>

          {/* 2-Column Split Layout: Active Jobs (Left) + Upcoming Requests & Quick Links (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT: Today's Active Jobs (Compact Horizontal Cards) */}
            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-forest-700" />
                  {lang === "hi" ? "आज के सक्रिय कार्य" : "Today's Active Jobs"} ({activeJobs.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("history")}
                  className="text-xs font-bold text-forest-700 hover:text-forest-900 underline-offset-2 hover:underline"
                >
                  View Past Works →
                </button>
              </div>

              {activeJobs.length === 0 ? (
                <div className="dharti-card p-6">
                  <EmptyState title={lang === "hi" ? "अभी कोई कार्य आवंटित नहीं है" : "No jobs assigned yet"} description="When the manager allocates a machine and operator to a booking, it appears here immediately." />
                </div>
              ) : (
                <div className="space-y-3">
                  {activeJobs.map((j, idx) => (
                    <div key={j.id} className={`dharti-card overflow-hidden flex flex-col sm:flex-row ${idx === 0 ? "ring-2 ring-limeaccent-400 border-limeaccent-400" : ""}`}>
                      {/* Side Thumbnail */}
                      <div className="sm:w-44 h-36 sm:h-auto shrink-0 relative bg-forest-900">
                        <img src={EQUIPMENT_IMAGES[j.category_code] || "/images/tractor.jpg"} alt={j.category_name} className="w-full h-full object-cover opacity-85" />
                        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                          <span className={`font-mono font-bold text-[10px] px-2 py-0.5 rounded-md border ${
                            idx === 0
                              ? "bg-limeaccent-400 text-forest-950 border-limeaccent-300"
                              : "bg-forest-950/85 text-white border-white/20"
                          }`}>
                            {idx === 0 ? "#1 GO FIRST" : `#${idx + 1} NEXT`}
                          </span>
                        </div>
                        <div className="absolute bottom-2.5 left-2.5 right-2.5 text-white">
                          <div className="text-[11px] font-bold truncate">{j.category_name}</div>
                          <div className="text-[10px] text-forest-100/85 font-mono">{j.job_code} · {j.asset_code}</div>
                        </div>
                      </div>

                      {/* Main Body */}
                      <div className="flex-1 p-4 space-y-3 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-display font-bold text-base text-charcoal-900 truncate">
                              {j.farmer_name} <span className="text-charcoal-400 font-normal">·</span> {j.village_name}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-charcoal-600 mt-1">
                              <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3 text-forest-700" /> {j.field_name} ({j.area_acres} ac) · ~{j.distance_km || 5} km (~{driveTimeMins(j.distance_km)} min)</span>
                              <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3 text-forest-700" /> {j.preferred_date || "Today"} · {j.scheduled_time || "Flexible"}</span>
                              {j.farmer_phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3 text-forest-700" /> {j.farmer_phone}</span>}
                              <a
                                href={mapsUrl(j.village_name, j.field_name)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-bold text-forest-700 hover:text-forest-900 underline underline-offset-2"
                              >
                                <MapPin className="w-3 h-3" /> Directions ↗
                              </a>
                            </div>
                          </div>
                          <StatusBadge status={j.status} />
                        </div>

                        {/* Metadata Pills */}
                        <div className="flex flex-wrap gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-cream-100 border border-cream-200 text-[10px] font-semibold text-charcoal-700">
                            Meter: {j.start_hour_meter ?? j.equipment_engine_hours ?? 0} → {j.end_hour_meter ?? "—"}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-cream-100 border border-cream-200 text-[10px] font-semibold text-charcoal-700">
                            {j.actual_hours || 0} hrs · {j.diesel_liters || 0} L diesel
                          </span>
                          {j.invoice_no && (
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              j.invoice_status === "PAID"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-amber-50 text-amber-900 border-amber-200"
                            }`}>
                              {j.invoice_no}: {formatINR(j.invoice_total)} ({j.invoice_status})
                            </span>
                          )}
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {(j.warehouse_logs || []).map((wl: any) => (
                            <span key={wl.id} className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              wl.event_type === "COLLECTED" ? "bg-forest-50 text-forest-800 border-forest-200" : "bg-emerald-50 text-emerald-800 border-emerald-200"
                            }`}>
                              {wl.event_type === "COLLECTED" ? "Collected" : "Deployed"}: {wl.log_date} · {wl.log_time}
                            </span>
                          ))}
                        </div>

                        {/* Guided Step-by-Step Actions */}
                        <div className="pt-1">
                    {/* Guided Step-by-Step Job Flow */}
                    {(() => {
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      const collected = (j.warehouse_logs || []).some((wl: any) => wl.event_type === "COLLECTED");
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      const deployed = (j.warehouse_logs || []).some((wl: any) => wl.event_type === "DEPLOYED");
                      const completionReq = String(j.notes || "").includes("[COMPLETION_REQUESTED:");
                      const subReqMatch = String(j.notes || "").match(/\[SUBSTITUTE_REQUESTED:\s*([^\]]+)\]/);
                      const handoverMatch = String(j.notes || "").match(/\[HANDOVER:\s*([^\]]+)\]/);
                      const canReqSub = ["ACCEPTED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED", "STUCK_IN_SOIL"].includes(j.status);

                      const subBanner = subReqMatch ? (
                        <div className="mb-2 p-2.5 rounded-xl bg-amber-100 border border-amber-400 text-amber-950 text-xs font-semibold">
                          ⚠ Substitute Requested — Waiting for Manager ({subReqMatch[1]})
                        </div>
                      ) : handoverMatch ? (
                        <div className="mb-2 p-2.5 rounded-xl bg-sky-50 border border-sky-300 text-sky-950 text-xs font-semibold">
                          ⇄ Handover Job: {handoverMatch[1]}
                        </div>
                      ) : null;

                      const needSubBtn = canReqSub && !subReqMatch ? (
                        <button
                          type="button"
                          onClick={() => setSubReqModal({
                            jobId: j.id,
                            jobCode: j.job_code,
                            reason: "Emergency / Personal",
                            hours_worked_so_far: j.actual_hours > 0 ? String(j.actual_hours) : "0",
                            current_meter: String(j.end_hour_meter ?? j.start_hour_meter ?? ""),
                            handover_notes: "",
                          })}
                          className="mt-2 w-full py-2 px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition"
                        >
                          ⇄ Left Field / Need Substitute Operator
                        </button>
                      ) : null;

                      if (j.status === "ASSIGNED") {
                        return (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={async () => {
                                await queueOrPost(`/api/jobs/${j.id}/status`, { status: "ACCEPTED" }, `Request accepted for ${j.job_code}! Now collect vehicle from warehouse.`);
                              }}
                              className="dharti-btn-lime py-3 text-sm"
                            >
                              ✓ Accept Request
                            </button>
                            <button
                              onClick={() => setRejectModal({ jobId: j.id, jobCode: j.job_code, reason: "" })}
                              className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-3 text-sm transition"
                            >
                              ✗ Reject Request
                            </button>
                          </div>
                        );
                      }

                      if (j.status === "DISPUTED") {
                        return (
                          <div className="space-y-2">
                            <div className="p-3 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs">
                              <b>Farmer Comment (Rework Requested):</b> {j.confirmation_comments || "Please redo work and upload a new field photo."}
                            </div>
                            <button
                              onClick={() => {
                                setFinishPhoto(null);
                                setFinishForm({
                                  end_meter: String(j.end_hour_meter ?? ""),
                                  actual_hours: j.actual_hours > 0 ? String(j.actual_hours) : "",
                                  diesel_liters: j.diesel_liters > 0 ? String(j.diesel_liters) : "",
                                  diesel_rate: "96",
                                  area_covered: String(j.area_covered_acres || j.area_acres || ""),
                                  stuck: false,
                                  stuck_hours: "0.5",
                                  stuck_reason: "Wet black cotton soil",
                                  notes: "",
                                  otp: "",
                                });
                                setFinishModal(j);
                              }}
                              className="dharti-btn-lime w-full py-3 text-sm"
                            >
                              ✓ Complete Again &amp; Upload New Field Photo
                            </button>
                          </div>
                        );
                      }

                      if (j.status === "ACCEPTED" && !collected) {
                        return (
                          <button
                            onClick={() => {
                              setWhForm({ log_date: new Date().toISOString().slice(0, 10), log_time: new Date().toTimeString().slice(0, 5), meter_reading: String(j.start_hour_meter ?? j.equipment_engine_hours ?? 0), notes: "" });
                              setWhModal({ jobId: j.id, jobCode: j.job_code, eventType: "COLLECTED" });
                            }}
                            className="dharti-btn-primary w-full py-3 text-sm"
                          >
                            ↑ Collect from Warehouse
                          </button>
                        );
                      }

                      if ((j.status === "ACCEPTED" || j.status === "ON_THE_WAY") && collected) {
                        return (
                          <div>
                            {subBanner}
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => setStartModal({ jobId: j.id, jobCode: j.job_code, meter: String(j.start_hour_meter ?? j.equipment_engine_hours ?? 0), otp: "" })}
                                className="dharti-btn-lime py-3 text-sm flex-1"
                              >
                                ▶ Start Meter &amp; OTP Sign-In
                              </button>
                              <button
                                type="button"
                                onClick={() => setLateModal({ jobId: j.id, jobCode: j.job_code, late_mins: "30", reason: "Traffic / previous field delay" })}
                                className="dharti-btn-secondary py-3 text-xs text-amber-900 border-amber-300"
                              >
                                ⏱ Arriving Late?
                              </button>
                            </div>
                            {needSubBtn}
                          </div>
                        );
                      }

                      if (j.status === "IN_PROGRESS" && completionReq) {
                        return (
                          <div className="space-y-2">
                            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold text-center">
                              Completion submitted ({j.actual_hours} hrs, {j.diesel_liters} L diesel). Waiting for Manager to mark COMPLETED.
                            </div>
                            {j.invoice_status === "PAID" ? (
                              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold text-center">
                                ✓ PAID ({j.invoice_no || "Invoice"} · Receipt sent to Farmer)
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={cashUpdatingId === j.id}
                                  onClick={() => setCashOtpModal({ jobId: j.id, jobCode: j.job_code, farmerName: j.farmer_name, invoiceNo: j.invoice_no, amount: j.invoice_balance ?? j.invoice_total, otp: "", otpSent: String(j.notes || "").includes("[CASH_OTP:") })}
                                  className="dharti-btn-lime py-2.5 text-xs disabled:opacity-60"
                                >
                                  ✓ Paid (Cash + OTP)
                                </button>
                                <button
                                  type="button"
                                  disabled={cashUpdatingId === j.id}
                                  onClick={() => handleFieldCashStatus(j.id, "UNPAID")}
                                  className="dharti-btn-secondary py-2.5 text-xs text-amber-900 border-amber-300 disabled:opacity-60"
                                >
                                  Unpaid
                                </button>
                              </div>
                            )}
                            {!deployed && (
                              <button
                                onClick={() => {
                                  setWhForm({ log_date: new Date().toISOString().slice(0, 10), log_time: new Date().toTimeString().slice(0, 5), meter_reading: String(j.end_hour_meter ?? ""), notes: "" });
                                  setWhModal({ jobId: j.id, jobCode: j.job_code, eventType: "DEPLOYED" });
                                }}
                                className="dharti-btn-secondary w-full py-2.5 text-xs"
                              >
                                ↓ Deploy Vehicle in Warehouse
                              </button>
                            )}
                          </div>
                        );
                      }

                      if (j.status === "IN_PROGRESS") {
                        return (
                          <div>
                            {subBanner}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={async () => {
                                  await queueOrPost(`/api/jobs/${j.id}/status`, { status: "PAUSED" }, `Job ${j.job_code} paused.`);
                                }}
                                className="dharti-btn-secondary py-3 text-xs font-bold"
                              >
                                ⏸ Pause
                              </button>
                              <button
                                onClick={() => {
                                  setFinishForm({
                                    end_meter: String(j.end_hour_meter ?? ""),
                                    actual_hours: j.actual_hours > 0 ? String(j.actual_hours) : "",
                                    diesel_liters: j.diesel_liters > 0 ? String(j.diesel_liters) : "",
                                    diesel_rate: "96",
                                    area_covered: String(j.area_covered_acres || j.area_acres || ""),
                                    stuck: false,
                                    stuck_hours: "0.5",
                                    stuck_reason: "Wet black cotton soil",
                                    notes: "",
                                    otp: "",
                                  });
                                  setFinishModal(j);
                                }}
                                className="dharti-btn-lime py-3 text-xs font-bold"
                              >
                                ✓ Finished
                              </button>
                            </div>
                            {needSubBtn}
                          </div>
                        );
                      }

                      if (j.status === "PAUSED") {
                        return (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={async () => {
                                await queueOrPost(`/api/jobs/${j.id}/status`, { status: "IN_PROGRESS" }, `Job ${j.job_code} resumed.`);
                              }}
                              className="dharti-btn-primary py-3 text-xs font-bold"
                            >
                              ▶ Resume
                            </button>
                            <button
                              onClick={() => {
                                setFinishForm({
                                  end_meter: String(j.end_hour_meter ?? ""),
                                  actual_hours: j.actual_hours > 0 ? String(j.actual_hours) : "",
                                  diesel_liters: j.diesel_liters > 0 ? String(j.diesel_liters) : "",
                                  diesel_rate: "96",
                                  area_covered: String(j.area_covered_acres || j.area_acres || ""),
                                  stuck: false,
                                  stuck_hours: "0.5",
                                  stuck_reason: "Wet black cotton soil",
                                  notes: "",
                                  otp: "",
                                });
                                setFinishModal(j);
                              }}
                              className="dharti-btn-lime py-3 text-xs font-bold"
                            >
                              ✓ Finished
                            </button>
                          </div>
                        );
                      }

                      if (j.status === "COMPLETED") {
                        return (
                          <div className="space-y-2">
                            {j.invoice_status === "PAID" ? (
                              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold text-center">
                                ✓ PAID ({j.invoice_no || "Invoice"} · Receipt sent to Farmer)
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={cashUpdatingId === j.id}
                                  onClick={() => setCashOtpModal({ jobId: j.id, jobCode: j.job_code, farmerName: j.farmer_name, invoiceNo: j.invoice_no, amount: j.invoice_balance ?? j.invoice_total, otp: "", otpSent: String(j.notes || "").includes("[CASH_OTP:") })}
                                  className="dharti-btn-lime py-2.5 text-xs disabled:opacity-60"
                                >
                                  ✓ Paid (Cash + OTP)
                                </button>
                                <button
                                  type="button"
                                  disabled={cashUpdatingId === j.id}
                                  onClick={() => handleFieldCashStatus(j.id, "UNPAID")}
                                  className="dharti-btn-secondary py-2.5 text-xs text-amber-900 border-amber-300 disabled:opacity-60"
                                >
                                  Unpaid
                                </button>
                              </div>
                            )}
                            {!deployed && (
                              <button
                                onClick={() => {
                                  setWhForm({ log_date: new Date().toISOString().slice(0, 10), log_time: new Date().toTimeString().slice(0, 5), meter_reading: String(j.end_hour_meter ?? ""), notes: "" });
                                  setWhModal({ jobId: j.id, jobCode: j.job_code, eventType: "DEPLOYED" });
                                }}
                                className="dharti-btn-secondary w-full py-2.5 text-xs"
                              >
                                ↓ Deploy Vehicle in Warehouse
                              </button>
                            )}
                          </div>
                        );
                      }

                      return null;
                    })()}
                  </div>
                  </div>
                </div>
              ))}
            </div>
          )}
            </div>

            {/* RIGHT: Upcoming Requests & Quick Jump */}
            <div className="lg:col-span-4 space-y-3">
              {/* Quick Links 2x2 */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("requests")}
                  className="p-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-left transition"
                >
                  <div className="text-[10px] font-bold uppercase text-amber-800">{lang === "hi" ? "अनुरोध" : "Requests"}</div>
                  <div className="font-display font-bold text-lg text-amber-950">{requestsCount}</div>
                  <div className="text-[10px] text-amber-800">{assignedRequests.length} new · {disputedRequests.length} rework</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("history")}
                  className="p-3 rounded-xl bg-forest-50 hover:bg-forest-100 border border-forest-200 text-left transition"
                >
                  <div className="text-[10px] font-bold uppercase text-forest-800">{lang === "hi" ? "पिछले कार्य" : "Past Works"}</div>
                  <div className="font-display font-bold text-lg text-forest-950">{pastJobs.length}</div>
                  <div className="text-[10px] text-forest-800">{pastTotalHours.toFixed(1)} hrs</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setPaySubTab("collections"); setActiveTab("payments"); }}
                  className="p-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-left transition"
                >
                  <div className="text-[10px] font-bold uppercase text-emerald-800">{lang === "hi" ? "लेना शेष" : "Cash Due"}</div>
                  <div className="font-display font-bold text-base text-emerald-950">{formatINR(totalCashPending)}</div>
                  <div className="text-[10px] text-emerald-800">{pendingCashJobs.length} unpaid</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setPaySubTab("wages"); setActiveTab("payments"); }}
                  className="p-3 rounded-xl bg-cream-100 hover:bg-cream-200 border border-cream-300 text-left transition"
                >
                  <div className="text-[10px] font-bold uppercase text-charcoal-700">{lang === "hi" ? "वेतन शेष" : "My Wage"}</div>
                  <div className="font-display font-bold text-base text-forest-900">{formatINR(totalPending)}</div>
                  <div className="text-[10px] text-charcoal-600">Paid {formatINR(totalPaid)}</div>
                </button>
              </div>

              {/* Upcoming Requests Feed */}
              <div className="dharti-card p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-cream-200 pb-2.5">
                  <h3 className="font-display font-bold text-sm text-forest-900 flex items-center gap-1.5">
                    <Inbox className="w-4 h-4 text-earth-600" />
                    {lang === "hi" ? "आगामी अनुरोध" : "Upcoming Requests"}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab("requests")}
                    className="text-[11px] font-bold text-forest-700 hover:underline"
                  >
                    See All
                  </button>
                </div>

                {assignedRequests.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Assigned to You ({assignedRequests.length})</div>
                    {assignedRequests.slice(0, 3).map((j) => (
                      <div key={j.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[10px] text-amber-900">{j.job_code}</span>
                          <StatusBadge status={j.status} />
                        </div>
                        <div className="font-semibold text-charcoal-900">{j.farmer_name} · {j.village_name}</div>
                        <div className="text-[10px] text-charcoal-600">{j.category_name} · {j.area_acres} ac · {j.preferred_date || "Today"}</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            onClick={() => queueOrPost(`/api/jobs/${j.id}/status`, { status: "ACCEPTED" }, `Request accepted for ${j.job_code}!`)}
                            className="py-1.5 rounded-lg bg-limeaccent-400 hover:bg-limeaccent-300 text-forest-950 font-bold text-[10px]"
                          >
                            ✓ Accept
                          </button>
                          <button
                            onClick={() => setRejectModal({ jobId: j.id, jobCode: j.job_code, reason: "" })}
                            className="py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[10px]"
                          >
                            ✗ Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-charcoal-500">
                    In Fair Queue ({upcomingBookings.length})
                  </div>
                  {upcomingBookings.length === 0 ? (
                    <div className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-[11px] text-charcoal-500 text-center">
                      No upcoming queued requests right now.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                      {sortedUpcomingBookings.slice(0, 8).map((b, idx) => (
                        <div key={b.id} className={`p-3 rounded-xl border transition space-y-1 text-xs ${
                          idx === 0
                            ? "bg-limeaccent-50 border-limeaccent-300"
                            : "bg-cream-50 border-cream-200 hover:border-forest-300"
                        }`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[10px] text-forest-900">
                              <span className={`inline-block mr-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                idx === 0 ? "bg-limeaccent-400 text-forest-950" : "bg-forest-100 text-forest-800"
                              }`}>
                                {idx === 0 ? "#1 GO FIRST" : `#${idx + 1}`}
                              </span>
                              {b.booking_code} {b.queue_position ? `· Q#${b.queue_position}` : ""}
                            </span>
                            <StatusBadge status={b.status} />
                          </div>
                          <div className="font-semibold text-charcoal-900 truncate">{b.farmer_name} — {b.village_name}</div>
                          <div className="text-[10px] text-charcoal-600 flex flex-wrap gap-x-2">
                            <span>{b.category_name}</span>
                            <span>· {b.area_acres} ac</span>
                            <span>· {formatINR(b.estimated_amount || 0)}</span>
                          </div>
                          <div className="text-[10px] text-charcoal-500 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {b.preferred_date || "Upcoming"} · ~{b.distance_km || 5} km (~{driveTimeMins(b.distance_km, b.travel_time_mins)}m)
                            </span>
                            <a
                              href={mapsUrl(b.village_name, b.field_name)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-bold text-forest-700 hover:underline shrink-0"
                            >
                              Maps ↗
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* JOB DETAILS / NAVIGATION */}
      {(activeTab === "details" || activeTab === "navigation") && selectedJob && (
        <div className="dharti-card p-5 space-y-3 text-sm">
          <div className="flex justify-between items-center">
            <h3 className="font-display font-bold text-lg text-forest-900">{selectedJob.job_code} — {selectedJob.farmer_name}</h3>
            <StatusBadge status={selectedJob.status} />
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-cream-100"><b>Village:</b> {selectedJob.village_name} (~{selectedJob.distance_km} km)</div>
            <div className="p-3 rounded-xl bg-cream-100"><b>Field:</b> {selectedJob.field_name} ({selectedJob.area_acres} acres)</div>
            <div className="p-3 rounded-xl bg-cream-100"><b>Phone:</b> {selectedJob.farmer_phone}</div>
            <div className="p-3 rounded-xl bg-cream-100"><b>Machine:</b> {selectedJob.asset_code} ({selectedJob.equipment_name})</div>
            <div className="p-3 rounded-xl bg-cream-100"><b>Soil:</b> {selectedJob.soil_type || "Black Cotton"}</div>
            <div className="p-3 rounded-xl bg-cream-100"><b>GPS:</b> {selectedJob.gps_lat ? `${selectedJob.gps_lat}, ${selectedJob.gps_lng}` : "Not captured yet"}</div>
          </div>
        </div>
      )}

      {/* START JOB / FIELD EXECUTION */}
      {(activeTab === "start" || activeTab === "execution") && (
        !selectedJob ? <EmptyState title="Select an assigned job" description="No active job available." /> : (
          <div className="dharti-card p-5 max-w-xl space-y-4">
            <h3 className="font-display font-bold text-base text-forest-900">Start / Complete Field Execution — {selectedJob.job_code}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="dharti-label">Start Hour Meter</label>
                <input className="dharti-input" type="number" step="0.1" value={startMeter} onChange={(e) => setStartMeter(e.target.value)} />
              </div>
              <div>
                <label className="dharti-label">End Hour Meter</label>
                <input className="dharti-input" type="number" step="0.1" value={endMeter} onChange={(e) => setEndMeter(e.target.value)} placeholder="Enter on finish" />
              </div>
            </div>
            <div>
              <label className="dharti-label">Actual Area Covered (Acres)</label>
              <input className="dharti-input" type="number" step="0.01" value={areaCovered} onChange={(e) => setAreaCovered(e.target.value)} />
            </div>

            <div className="p-3.5 rounded-xl bg-earth-50 border border-earth-200 space-y-2.5">
              <div className="text-xs font-bold text-earth-600 flex items-center gap-1.5"><Fuel className="w-3.5 h-3.5" /> Diesel Used (Optional — saved to Diesel Log)</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="dharti-label">Diesel (Liters)</label>
                  <input className="dharti-input" type="number" step="0.5" value={execDieselLiters} onChange={(e) => setExecDieselLiters(e.target.value)} placeholder="e.g. 12" />
                </div>
                <div>
                  <label className="dharti-label">Rate (₹/Liter)</label>
                  <input className="dharti-input" type="number" step="0.5" value={execDieselRate} onChange={(e) => setExecDieselRate(e.target.value)} />
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-amber-950 cursor-pointer">
                <input type="checkbox" checked={execStuck} onChange={(e) => setExecStuck(e.target.checked)} className="w-4 h-4 rounded accent-amber-600" />
                Any Stuck-in-Soil incident? (Excluded from farmer bill)
              </label>
              {execStuck && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="dharti-label">Stuck Duration (Hrs)</label>
                    <input className="dharti-input" type="number" step="0.25" value={execStuckHours} onChange={(e) => setExecStuckHours(e.target.value)} />
                  </div>
                  <div>
                    <label className="dharti-label">Reason</label>
                    <input className="dharti-input" value={execStuckReason} onChange={(e) => setExecStuckReason(e.target.value)} />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="dharti-label">Field Notes</label>
              <textarea className="dharti-input" rows={2} value={execNotes} onChange={(e) => setExecNotes(e.target.value)} placeholder="Soil conditions, work notes..." />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => handleStatusUpdate("IN_PROGRESS")} className="dharti-btn-primary py-3">▶ Start Job (IN_PROGRESS)</button>
              <button onClick={() => handleStatusUpdate("PAUSED")} className="dharti-btn-secondary py-3">⏸ Pause Job</button>
            </div>
            <button onClick={handleCompleteWithDetails} className="dharti-btn-lime w-full py-3.5 text-base">
              ✓ Send Completion Request to Manager (With All Details)
            </button>
          </div>
        )
      )}

      {/* APPLY LEAVE & TRACKING */}
      {activeTab === "leave" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label={lang === "hi" ? "कुल आवेदन" : "Total Requests"} value={leaveSummary.total} icon={CalendarDays} accent="forest" />
            <StatCard label={lang === "hi" ? "प्रबंधक स्वीकृति शेष" : "Pending Manager"} value={leaveSummary.pending} icon={Clock} accent="earth" />
            <StatCard label={lang === "hi" ? "स्वीकृत अवकाश" : "Approved"} value={leaveSummary.approved} icon={CheckCircle2} accent="lime" />
            <StatCard label={lang === "hi" ? "अस्वीकृत" : "Rejected"} value={leaveSummary.rejected} icon={AlertTriangle} accent="earth" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Apply Form */}
            <form onSubmit={handleApplyLeave} className="dharti-card p-5 space-y-3 lg:col-span-5">
              <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-forest-700" />
                {lang === "hi" ? "अवकाश के लिए आवेदन करें" : "Apply for Leave"}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="dharti-label">Start Date</label>
                  <input
                    className="dharti-input"
                    type="date"
                    required
                    value={leaveForm.start_date}
                    onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value, end_date: e.target.value > leaveForm.end_date ? e.target.value : leaveForm.end_date })}
                  />
                </div>
                <div>
                  <label className="dharti-label">Start Time</label>
                  <input
                    className="dharti-input"
                    type="time"
                    required
                    value={leaveForm.start_time}
                    onChange={(e) => setLeaveForm({ ...leaveForm, start_time: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="dharti-label">End Date</label>
                  <input
                    className="dharti-input"
                    type="date"
                    required
                    min={leaveForm.start_date}
                    value={leaveForm.end_date}
                    onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })}
                  />
                </div>
                <div>
                  <label className="dharti-label">End Time</label>
                  <input
                    className="dharti-input"
                    type="time"
                    required
                    value={leaveForm.end_time}
                    onChange={(e) => setLeaveForm({ ...leaveForm, end_time: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="dharti-label">Leave Type</label>
                <select
                  className="dharti-input"
                  value={leaveForm.leave_type}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}
                >
                  <option value="FARM_WORK">Own Farm Work (Sowing / Harvest)</option>
                  <option value="PERSONAL">Personal / Family</option>
                  <option value="SICK">Sick / Medical</option>
                  <option value="EMERGENCY">Emergency</option>
                </select>
              </div>
              <div>
                <label className="dharti-label">Reason (Required)</label>
                <textarea
                  className="dharti-input"
                  required
                  minLength={3}
                  rows={3}
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  placeholder="e.g. Going home to sow soybean on my own field..."
                />
              </div>
              {(() => {
                const startMs = new Date(`${leaveForm.start_date}T${leaveForm.start_time}`).getTime();
                const endMs = new Date(`${leaveForm.end_date}T${leaveForm.end_time}`).getTime();
                const hrs = Number.isFinite(endMs - startMs) && endMs > startMs ? (endMs - startMs) / 3600000 : 0;
                const days = hrs >= 24 ? (hrs / 24).toFixed(1) : null;
                return (
                  <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-xs text-forest-900">
                    Duration: <b>{hrs > 0 ? `${days ? `${days} day(s) · ` : ""}${hrs.toFixed(1)} hrs` : "Select valid end date/time"}</b>
                  </div>
                );
              })()}
              <button type="submit" disabled={leaveSubmitting} className="dharti-btn-lime w-full py-3 text-sm disabled:opacity-60">
                {leaveSubmitting ? "Submitting..." : "Submit Leave Request to Manager"}
              </button>
            </form>

            {/* Leave Tracking History */}
            <div className="dharti-card overflow-hidden lg:col-span-7">
              <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900 flex justify-between items-center">
                <span>{lang === "hi" ? "अवकाश ट्रैकिंग स्थिति" : "Leave Tracking System"}</span>
                <span className="text-xs text-charcoal-500">{leaves.length} request(s)</span>
              </div>
              {leaves.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No leave requests yet"
                    description="Submit a leave request with start & end date/time. Manager approval or rejection status is tracked here live."
                  />
                </div>
              ) : (
                <div className="divide-y divide-cream-200">
                  {leaves.map((lv) => (
                    <div key={lv.id} className="p-4 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded-md bg-forest-50 border border-forest-200 text-forest-900">{lv.leave_code}</span>
                          <span className="font-semibold text-charcoal-900">{String(lv.leave_type || "").replace("_", " ")}</span>
                          <StatusBadge status={lv.status} />
                        </div>
                        {lv.status === "PENDING" && (
                          <button
                            type="button"
                            onClick={() => handleCancelLeave(lv.id)}
                            className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[10px]"
                          >
                            Cancel Request
                          </button>
                        )}
                      </div>
                      <div className="text-charcoal-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-forest-700" />
                          <b>{lv.start_date} {lv.start_time}</b> → <b>{lv.end_date} {lv.end_time}</b>
                        </span>
                      </div>
                      <div className="text-charcoal-600">Reason: {lv.reason}</div>
                      {(lv.decided_by_name || lv.manager_note) && (
                        <div className={`p-2 rounded-lg border text-[11px] ${
                          lv.status === "APPROVED"
                            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                            : lv.status === "REJECTED"
                              ? "bg-red-50 border-red-200 text-red-900"
                              : "bg-cream-50 border-cream-200 text-charcoal-700"
                        }`}>
                          {lv.decided_by_name && <span><b>Decision by {lv.decided_by_name}</b>{lv.decided_at ? ` (${String(lv.decided_at).slice(0, 16)})` : ""}</span>}
                          {lv.manager_note && <div>Note: {lv.manager_note}</div>}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STUCK IN SOIL */}
      {activeTab === "stuck" && (
        <form onSubmit={handleStuck} className="dharti-card p-5 max-w-xl space-y-3">
          <h3 className="font-display font-bold text-base text-red-700 flex items-center gap-2"><AlertTriangle className="w-5 h-5" /> Report Stuck-in-Soil Incident</h3>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Stuck time is tracked separately from actual working hours and is <b>never automatically billed</b> to the farmer.
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Stuck Duration (Hours)</label><input className="dharti-input" type="number" step="0.25" required value={stuckForm.duration_hours} onChange={(e) => setStuckForm({ ...stuckForm, duration_hours: e.target.value })} /></div>
            <div><label className="dharti-label">Recovery Status</label><select className="dharti-input" value={stuckForm.recovery_status} onChange={(e) => setStuckForm({ ...stuckForm, recovery_status: e.target.value })}><option value="OPEN">OPEN (Still Stuck)</option><option value="NEEDS_TOW">NEEDS TOW</option><option value="RECOVERED">RECOVERED</option></select></div>
          </div>
          <div><label className="dharti-label">Reason</label><input className="dharti-input" required value={stuckForm.reason} onChange={(e) => setStuckForm({ ...stuckForm, reason: e.target.value })} /></div>
          <button type="submit" className="dharti-btn-primary w-full py-3">Submit Stuck-in-Soil Report</button>
        </form>
      )}

      {/* REQUESTS (Assigned, Disputed Rework, Pending Manager Approval) */}
      {activeTab === "requests" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatCard label={lang === "hi" ? "नए आवंटित अनुरोध" : "New Assigned Requests"} value={assignedRequests.length} sublabel="Accept or reject" icon={Inbox} accent="lime" />
            <StatCard label={lang === "hi" ? "पुनर्कार्य अनुरोध" : "Rework / Disputed"} value={disputedRequests.length} sublabel="Farmer requested redo" icon={AlertTriangle} accent="earth" />
            <StatCard label={lang === "hi" ? "प्रबंधक स्वीकृति शेष" : "Pending Manager Approval"} value={pendingApprovalJobs.length} sublabel="Completion submitted" icon={Clock} accent="forest" />
          </div>

          {/* Assigned Job Requests */}
          <div className="dharti-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
                <Inbox className="w-4 h-4 text-forest-700" />
                {lang === "hi" ? "नए कार्य अनुरोध (स्वीकार / अस्वीकार करें)" : "Incoming Assigned Requests"}
              </h3>
              <span className="text-xs font-bold text-charcoal-500">{assignedRequests.length} pending</span>
            </div>
            {assignedRequests.length === 0 ? (
              <EmptyState title="No pending requests" description="New job assignments from the Manager will appear here for you to Accept or Reject." />
            ) : (
              <div className="space-y-3">
                {assignedRequests.map((j) => (
                  <div key={j.id} className="p-4 rounded-xl bg-cream-50 border border-cream-200 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-xs text-forest-800 bg-forest-50 border border-forest-200 px-2 py-0.5 rounded-lg">{j.job_code}</span>
                          <span className="font-display font-bold text-base text-charcoal-900">{j.farmer_name}</span>
                          <StatusBadge status={j.status} />
                        </div>
                        <div className="text-xs text-charcoal-600 mt-1">
                          {j.village_name} (~{j.distance_km} km) · {j.field_name} ({j.area_acres} ac) · <b>{j.category_name}</b> ({j.asset_code})
                        </div>
                        <div className="text-xs text-charcoal-500 mt-0.5 flex flex-wrap gap-3">
                          <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {j.preferred_date || "Today"} · {j.scheduled_time || "Flexible"}</span>
                          {j.farmer_phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" /> {j.farmer_phone}</span>}
                          <span>Soil: <b>{j.soil_type || "Black Cotton"}</b></span>
                        </div>
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-charcoal-500">Est. Bill</div>
                        <div className="font-display font-bold text-forest-900">{formatINR(j.estimated_amount || 0)}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={async () => {
                          await queueOrPost(`/api/jobs/${j.id}/status`, { status: "ACCEPTED" }, `Request accepted for ${j.job_code}! Now collect vehicle from warehouse.`);
                        }}
                        className="dharti-btn-lime py-2.5 text-sm"
                      >
                        ✓ Accept Request
                      </button>
                      <button
                        onClick={() => setRejectModal({ jobId: j.id, jobCode: j.job_code, reason: "" })}
                        className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 text-sm transition"
                      >
                        ✗ Reject Request
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Disputed / Rework Requests */}
          {disputedRequests.length > 0 && (
            <div className="dharti-card p-5 space-y-3 border-red-200">
              <h3 className="font-display font-bold text-base text-red-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {lang === "hi" ? "पुनर्कार्य अनुरोध (किसान की टिप्पणी)" : "Farmer Rework Requests (Disputed)"}
              </h3>
              <div className="space-y-3">
                {disputedRequests.map((j) => (
                  <div key={j.id} className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <b className="font-mono text-xs text-red-900">{j.job_code}</b> — <b>{j.farmer_name}</b> ({j.village_name} · {j.field_name})
                      </div>
                      <StatusBadge status={j.status} />
                    </div>
                    <div className="text-xs text-red-900 bg-white/80 rounded-lg p-2.5 border border-red-200">
                      <b>Farmer Comment:</b> {j.confirmation_comments || "Please redo work and upload a fresh field photo."}
                    </div>
                    <button
                      onClick={() => {
                        setFinishPhoto(null);
                        setFinishForm({
                          end_meter: String(j.end_hour_meter ?? ""),
                          actual_hours: j.actual_hours > 0 ? String(j.actual_hours) : "",
                          diesel_liters: j.diesel_liters > 0 ? String(j.diesel_liters) : "",
                          diesel_rate: "96",
                          area_covered: String(j.area_covered_acres || j.area_acres || ""),
                          stuck: false,
                          stuck_hours: "0.5",
                          stuck_reason: "Wet black cotton soil",
                          notes: "",
                          otp: "",
                        });
                        setFinishModal(j);
                      }}
                      className="dharti-btn-lime w-full py-2.5 text-sm"
                    >
                      ✓ Complete Again &amp; Upload New Field Photo
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pending Manager Approval */}
          <div className="dharti-card p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              {lang === "hi" ? "प्रबंधक स्वीकृति के लिए भेजे गए कार्य" : "Completion Requests Pending Manager Approval"}
            </h3>
            {pendingApprovalJobs.length === 0 ? (
              <div className="text-xs text-charcoal-500">No completion requests waiting for Manager review.</div>
            ) : (
              <div className="space-y-2">
                {pendingApprovalJobs.map((j) => (
                  <div key={j.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <b className="font-mono text-forest-900">{j.job_code}</b> — {j.farmer_name} ({j.village_name}) · {j.actual_hours} hrs · {j.diesel_liters} L diesel · {j.area_covered_acres || j.area_acres} ac
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">Waiting for Manager</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Queue Requests */}
          <div className="dharti-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
                <Inbox className="w-4 h-4 text-earth-600" />
                {lang === "hi" ? "आगामी कतार अनुरोध — जाने का क्रम" : "Upcoming Fair Queue Requests — Route Order"}
              </h3>
              <span className="text-xs font-bold text-charcoal-500">{sortedUpcomingBookings.length} upcoming · sorted by Date → Allocated → Queue → Distance</span>
            </div>

            {firstUpcoming && (
              <div className="p-3.5 rounded-xl bg-limeaccent-50 border border-limeaccent-300 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 font-bold text-forest-950">
                    <span className="px-2 py-0.5 rounded-md bg-limeaccent-400 text-forest-950 font-mono text-[10px]">#1 GO FIRST</span>
                    {firstUpcoming.booking_code} · {firstUpcoming.farmer_name} — {firstUpcoming.village_name} ({firstUpcoming.field_name})
                  </div>
                  <div className="text-[11px] text-forest-900/80">
                    {firstUpcoming.category_name}{firstUpcoming.allocated_asset_code ? ` (${firstUpcoming.allocated_asset_code})` : ""} · {firstUpcoming.preferred_date} · {firstUpcoming.area_acres} ac · ~{firstUpcoming.distance_km || 5} km (~{driveTimeMins(firstUpcoming.distance_km, firstUpcoming.travel_time_mins)} min drive)
                  </div>
                </div>
                <a
                  href={mapsUrl(firstUpcoming.village_name, firstUpcoming.field_name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dharti-btn-primary text-xs py-2 px-3.5 inline-flex items-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5" /> Navigate to #1 Stop ↗
                </a>
              </div>
            )}

            {sortedUpcomingBookings.length === 0 ? (
              <div className="text-xs text-charcoal-500">No upcoming queued bookings right now.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                    <tr>
                      <th className="text-left px-3 py-2.5">Order</th>
                      <th className="text-left px-3 py-2.5">Booking</th>
                      <th className="text-left px-3 py-2.5">Farmer &amp; Village</th>
                      <th className="text-left px-3 py-2.5">Distance / Drive</th>
                      <th className="text-left px-3 py-2.5">Equipment</th>
                      <th className="text-left px-3 py-2.5">Date</th>
                      <th className="text-right px-3 py-2.5">Acres</th>
                      <th className="text-right px-3 py-2.5">Est. Bill</th>
                      <th className="text-left px-3 py-2.5">Status</th>
                      <th className="text-right px-3 py-2.5">Route</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {sortedUpcomingBookings.map((b, idx) => (
                      <tr key={b.id} className={idx === 0 ? "bg-limeaccent-50/70" : "hover:bg-cream-50/70"}>
                        <td className="px-3 py-2">
                          <span className={`inline-block px-2 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                            idx === 0
                              ? "bg-limeaccent-400 text-forest-950"
                              : "bg-forest-50 text-forest-800 border border-forest-200"
                          }`}>
                            {idx === 0 ? "#1 FIRST" : `#${idx + 1}`}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-forest-900">{b.booking_code}{b.queue_position ? ` · Q#${b.queue_position}` : ""}</td>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-charcoal-900">{b.farmer_name}</div>
                          <div className="text-[10px] text-charcoal-500">{b.village_name} · {b.field_name}</div>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-charcoal-700 whitespace-nowrap">
                          ~{b.distance_km || 5} km · ~{driveTimeMins(b.distance_km, b.travel_time_mins)} min
                        </td>
                        <td className="px-3 py-2">{b.category_name}{b.allocated_asset_code ? ` (${b.allocated_asset_code})` : ""}</td>
                        <td className="px-3 py-2 text-charcoal-600 whitespace-nowrap">{b.preferred_date || "Upcoming"}</td>
                        <td className="px-3 py-2 text-right">{b.area_acres}</td>
                        <td className="px-3 py-2 text-right font-bold">{formatINR(b.estimated_amount || 0)}</td>
                        <td className="px-3 py-2"><StatusBadge status={b.status} /></td>
                        <td className="px-3 py-2 text-right">
                          <a
                            href={mapsUrl(b.village_name, b.field_name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-forest-50 hover:bg-forest-100 border border-forest-200 text-forest-800 font-bold text-[10px] whitespace-nowrap"
                          >
                            Directions ↗
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DIESEL / EVIDENCE / BREAKDOWN */}
      {activeTab === "diesel" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleDiesel} className="dharti-card p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2"><Fuel className="w-5 h-5 text-earth-500" /> Record Diesel Filling</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="dharti-label">Diesel (Liters)</label><input className="dharti-input" type="number" step="0.5" required value={dieselForm.liters} onChange={(e) => setDieselForm({ ...dieselForm, liters: e.target.value })} placeholder="e.g. 15" /></div>
              <div><label className="dharti-label">Rate (₹/Liter)</label><input className="dharti-input" type="number" step="0.5" required value={dieselForm.rate_per_liter} onChange={(e) => setDieselForm({ ...dieselForm, rate_per_liter: e.target.value })} /></div>
            </div>
            <div><label className="dharti-label">Hour Meter Reading</label><input className="dharti-input" type="number" step="0.1" value={dieselForm.hour_meter_reading} onChange={(e) => setDieselForm({ ...dieselForm, hour_meter_reading: e.target.value })} /></div>
            <div className="p-2.5 rounded-xl bg-cream-100 text-xs font-semibold">Total Cost Preview: {formatINR(Number(dieselForm.liters || 0) * Number(dieselForm.rate_per_liter || 96))}</div>
            <button type="submit" className="dharti-btn-lime w-full py-3">Save Diesel Record</button>
          </form>

          <form onSubmit={handleBreakdown} className="dharti-card p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-red-700 flex items-center gap-2"><Wrench className="w-5 h-5" /> Report Equipment Breakdown</h3>
            <div><label className="dharti-label">Machine</label><select className="dharti-input" required value={bdForm.equipment_id} onChange={(e) => setBdForm({ ...bdForm, equipment_id: e.target.value })}>
              {equipment.map((e) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
            </select></div>
            <div><label className="dharti-label">Severity</label><select className="dharti-input" value={bdForm.severity} onChange={(e) => setBdForm({ ...bdForm, severity: e.target.value })}><option value="HIGH">HIGH</option><option value="CRITICAL">CRITICAL</option><option value="MEDIUM">MEDIUM</option></select></div>
            <div><label className="dharti-label">Issue Description</label><textarea className="dharti-input" required value={bdForm.description} onChange={(e) => setBdForm({ ...bdForm, description: e.target.value })} placeholder="Hydraulic pipe leaked during tillage" /></div>
            <button type="submit" className="dharti-btn-primary w-full py-3 bg-red-700 hover:bg-red-800">Send Breakdown Alert</button>
          </form>

          <form onSubmit={handleUploadEvidence} className="dharti-card p-5 space-y-3 lg:col-span-2">
            <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2"><Camera className="w-5 h-5" /> Upload Field Photo Evidence</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label className="dharti-label">Photo Type</label><select className="dharti-input" value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)}><option value="BEFORE">Before Work</option><option value="AFTER">After Work</option><option value="METER">Hour Meter</option><option value="STUCK">Stuck-in-Soil</option></select></div>
              <div><label className="dharti-label">Select Photo</label><input className="dharti-input" type="file" accept="image/*" required onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)} /></div>
              <div><label className="dharti-label">Caption</label><input className="dharti-input" value={evidenceCaption} onChange={(e) => setEvidenceCaption(e.target.value)} placeholder="Completed plot view" /></div>
            </div>
            <button type="submit" className="dharti-btn-primary w-full py-2.5">Upload Evidence</button>
            {selectedJob?.evidence?.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {selectedJob.evidence.map((ev: any) => (
                  <button
                    type="button"
                    key={ev.id}
                    onClick={() => setPhotoPreview({ url: ev.file_url, caption: ev.caption, type: ev.evidence_type, jobCode: selectedJob.job_code })}
                    className="rounded-xl border border-cream-200 overflow-hidden bg-cream-50 text-left hover:border-forest-400 transition"
                  >
                    <img src={ev.file_url} alt={ev.caption || "evidence"} className="w-full h-28 object-cover" />
                    <div className="p-2 text-[11px] font-semibold truncate">{ev.evidence_type} {ev.caption ? `· ${ev.caption}` : ""}</div>
                  </button>
                ))}
              </div>
            )}
          </form>

          {equipment.filter((e) => e.service_status !== "OK").length > 0 && (
            <div className="dharti-card p-5 space-y-2 text-xs lg:col-span-2">
              <h3 className="font-display font-bold text-sm text-amber-900">Machine Service Alerts</h3>
              {equipment.filter((e) => e.service_status !== "OK").map((e) => (
                <div key={e.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex justify-between">
                  <b>{e.asset_code} — {e.name}</b>
                  <StatusBadge status={e.service_status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* EVIDENCE UPLOAD */}
      {activeTab === "evidence" && (
        <form onSubmit={handleUploadEvidence} className="dharti-card p-5 max-w-xl space-y-3">
          <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2"><Camera className="w-5 h-5" /> Upload Field Photo Evidence</h3>
          <div><label className="dharti-label">Photo Type</label><select className="dharti-input" value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)}><option value="BEFORE">Before Work</option><option value="AFTER">After Work</option><option value="METER">Hour Meter</option><option value="STUCK">Stuck-in-Soil</option></select></div>
          <div><label className="dharti-label">Select Photo</label><input className="dharti-input" type="file" accept="image/*" required onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)} /></div>
          <div><label className="dharti-label">Caption</label><input className="dharti-input" value={evidenceCaption} onChange={(e) => setEvidenceCaption(e.target.value)} placeholder="Completed plot view" /></div>
          <button type="submit" className="dharti-btn-primary w-full py-3">Upload Evidence</button>
          {selectedJob?.evidence?.length > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-3">
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {selectedJob.evidence.map((ev: any) => (
                <div key={ev.id} className="rounded-xl border border-cream-200 overflow-hidden bg-cream-50">
                  <img src={ev.file_url} alt={ev.caption || "evidence"} className="w-full h-28 object-cover" />
                  <div className="p-2 text-[11px] font-semibold">{ev.evidence_type} {ev.caption ? `· ${ev.caption}` : ""}</div>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {/* BREAKDOWN */}
      {activeTab === "breakdown" && (
        <form onSubmit={handleBreakdown} className="dharti-card p-5 max-w-xl space-y-3">
          <h3 className="font-display font-bold text-base text-red-700 flex items-center gap-2"><AlertTriangle className="w-5 h-5" /> Report Equipment Breakdown</h3>
          <div><label className="dharti-label">Machine</label><select className="dharti-input" required value={bdForm.equipment_id} onChange={(e) => setBdForm({ ...bdForm, equipment_id: e.target.value })}>
            {equipment.map((e) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
          </select></div>
          <div><label className="dharti-label">Severity</label><select className="dharti-input" value={bdForm.severity} onChange={(e) => setBdForm({ ...bdForm, severity: e.target.value })}><option value="HIGH">HIGH</option><option value="CRITICAL">CRITICAL</option><option value="MEDIUM">MEDIUM</option></select></div>
          <div><label className="dharti-label">Issue Description</label><textarea className="dharti-input" required value={bdForm.description} onChange={(e) => setBdForm({ ...bdForm, description: e.target.value })} placeholder="Hydraulic pipe leaked during tillage" /></div>
          <button type="submit" className="dharti-btn-primary w-full py-3 bg-red-700 hover:bg-red-800">Send Breakdown Alert</button>
        </form>
      )}

      {/* PAST WORKS / HISTORY */}
      {(activeTab === "history" || activeTab === "confirmation") && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatCard label={lang === "hi" ? "कुल पूर्ण कार्य" : "Past Works"} value={pastJobs.length} sublabel={`${jobs.length} total assigned`} icon={History} accent="forest" />
            <StatCard label={lang === "hi" ? "कार्य घंटे" : "Hours Worked"} value={pastTotalHours.toFixed(1)} sublabel="Past works" icon={Clock} accent="lime" />
            <StatCard label={lang === "hi" ? "कुल एकड़" : "Acres Covered"} value={pastTotalAcres.toFixed(1)} sublabel="All plots" icon={MapPin} accent="forest" />
            <StatCard label={lang === "hi" ? "डीज़ल (लीटर)" : "Diesel Used"} value={`${pastTotalDiesel.toFixed(1)} L`} sublabel="Logged total" icon={Fuel} accent="earth" />
            <StatCard label={lang === "hi" ? "फंसने के घंटे" : "Stuck Hours"} value={pastTotalStuck.toFixed(1)} sublabel="Non-billed" icon={AlertTriangle} accent="earth" />
          </div>

          <div className="dharti-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(["ALL", "COMPLETED", "VERIFIED", "DISPUTED", "CANCELLED"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPastFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    pastFilter === st
                      ? "bg-forest-900 text-limeaccent-300 border-forest-900"
                      : "bg-cream-50 text-charcoal-700 border-cream-200 hover:bg-cream-100"
                  }`}
                >
                  {st === "ALL" ? `All (${jobs.length})` : st}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-charcoal-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                className="dharti-input pl-8 pr-7 py-2 text-xs"
                placeholder="Search job, farmer, village, invoice..."
                value={pastSearch}
                onChange={(e) => setPastSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setPastSearch("");
                }}
              />
              {pastSearch && (
                <button
                  type="button"
                  onClick={() => setPastSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-800"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {filteredPastJobs.length === 0 ? (
              <div className="dharti-card p-6">
                <EmptyState title="No matching past works" description="Completed, verified, or filtered jobs appear here with full details." />
              </div>
            ) : filteredPastJobs.map((j) => {
              const canCollectCash = j.status === "COMPLETED" || j.status === "VERIFIED" || String(j.notes || "").includes("[COMPLETION_REQUESTED:");
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const firstPay = (j.payments || [])[0] as any;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const wageRow = j.wage as any;
              return (
                <div key={j.id} className="dharti-card p-4 space-y-3">
                  <div className="flex flex-wrap justify-between items-start gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-xs text-forest-900 bg-forest-50 border border-forest-200 px-2 py-0.5 rounded-lg">{j.job_code}</span>
                        <span className="font-display font-bold text-base text-charcoal-900">{j.farmer_name}</span>
                        <StatusBadge status={j.status} />
                        {j.invoice_status && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            j.invoice_status === "PAID"
                              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                              : "bg-amber-50 text-amber-900 border-amber-200"
                          }`}>
                            Invoice: {j.invoice_status}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-charcoal-600 mt-1">
                        {j.village_name} · {j.field_name} ({j.area_acres} ac) · <b>{j.category_name}</b> ({j.asset_code})
                        {j.preferred_date ? ` · ${j.preferred_date}` : ""}
                        {j.farmer_phone ? ` · ${j.farmer_phone}` : ""}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {j.invoice_status === "PAID" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[11px]">
                          ✓ PAID {j.invoice_total ? formatINR(j.invoice_total) : ""}
                        </span>
                      ) : canCollectCash ? (
                        <>
                          <button
                            type="button"
                            disabled={cashUpdatingId === j.id}
                            onClick={() => setCashOtpModal({ jobId: j.id, jobCode: j.job_code, farmerName: j.farmer_name, invoiceNo: j.invoice_no, amount: j.invoice_balance ?? j.invoice_total, otp: "", otpSent: String(j.notes || "").includes("[CASH_OTP:") })}
                            className="px-2.5 py-1 rounded-lg bg-limeaccent-400 hover:bg-limeaccent-300 text-forest-950 font-bold text-[11px] disabled:opacity-60"
                          >
                            Paid (Cash + OTP)
                          </button>
                          <button
                            type="button"
                            disabled={cashUpdatingId === j.id}
                            onClick={() => handleFieldCashStatus(j.id, "UNPAID")}
                            className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-[11px] disabled:opacity-60"
                          >
                            Unpaid
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">Hours Worked</div>
                      <div className="font-bold text-charcoal-900">{j.actual_hours || 0} hrs</div>
                    </div>
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">Area Covered</div>
                      <div className="font-bold text-charcoal-900">{j.area_covered_acres || j.area_acres || 0} ac</div>
                    </div>
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">Meter Start → End</div>
                      <div className="font-bold text-charcoal-900">{j.start_hour_meter ?? "—"} → {j.end_hour_meter ?? "—"}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">Diesel / Stuck</div>
                      <div className="font-bold text-charcoal-900">{j.diesel_liters || 0} L · {j.stuck_hours || 0}h</div>
                    </div>
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">Invoice / Payment</div>
                      <div className="font-bold text-forest-900">{j.invoice_no ? `${j.invoice_no} (${formatINR(j.invoice_total)})` : `Est. ${formatINR(j.estimated_amount || 0)}`}</div>
                      {firstPay && <div className="text-[10px] text-emerald-700 truncate">{firstPay.method} · {firstPay.payment_ref}</div>}
                    </div>
                    <div className="p-2 rounded-lg bg-cream-50 border border-cream-200">
                      <div className="text-charcoal-500">My Wage</div>
                      <div className="font-bold text-forest-900">{wageRow ? `${formatINR(wageRow.gross_wage)} (${wageRow.paid_status})` : "Pending review"}</div>
                    </div>
                  </div>

                  {(j.confirmation_rating || j.confirmation_comments) && (
                    <div className="p-2.5 rounded-lg bg-forest-50 border border-forest-100 text-xs flex flex-wrap items-center gap-2">
                      {j.confirmation_rating && (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" /> {j.confirmation_rating}/5
                        </span>
                      )}
                      {j.confirmation_comments && <span className="text-charcoal-700">“{j.confirmation_comments}”</span>}
                    </div>
                  )}

                  {j.warehouse_logs?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {j.warehouse_logs.map((wl: any) => (
                        <span key={wl.id} className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          wl.event_type === "COLLECTED" ? "bg-forest-50 text-forest-800 border-forest-200" : "bg-emerald-50 text-emerald-800 border-emerald-200"
                        }`}>
                          {wl.event_type === "COLLECTED" ? "Collected" : "Deployed"}: {wl.log_date} · {wl.log_time}
                        </span>
                      ))}
                    </div>
                  )}

                  {j.evidence?.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {j.evidence.map((ev: any) => (
                        <button
                          type="button"
                          key={ev.id}
                          onClick={() => setPhotoPreview({ url: ev.file_url, caption: ev.caption, type: ev.evidence_type, jobCode: j.job_code })}
                          className="w-20 h-16 rounded-lg overflow-hidden border border-cream-300 hover:border-forest-500 transition relative group"
                          title={ev.caption || ev.evidence_type}
                        >
                          <img src={ev.file_url} alt={ev.caption || "evidence"} className="w-full h-full object-cover" />
                          <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] font-bold px-1 truncate">{ev.evidence_type}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PAYMENTS & WAGES */}
      {(activeTab === "payments" || activeTab === "earnings") && (
        <div className="space-y-4">
          <div className="dharti-card p-5 bg-forest-900 text-white flex flex-wrap justify-between items-center gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-limeaccent-300">{operatorInfo?.operator_code || "OPERATOR"}</div>
              <div className="font-display font-bold text-xl">{operatorInfo?.name || user.name}</div>
              <div className="text-xs text-forest-100/80 mt-0.5">{user.email} · {lang === "hi" ? "दर:" : "Hourly Rate:"} <b>{formatINR(operatorInfo?.hourly_wage_rate || 150)}/hr</b></div>
            </div>
            <StatusBadge status={operatorInfo?.status || "AVAILABLE"} />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label={lang === "hi" ? "कुल कमाई (वेतन)" : "Total Wage Earned"} value={formatINR(totalEarned)} sublabel={`${wages.length} job entries`} icon={Wallet} accent="forest" />
            <StatCard label={lang === "hi" ? "वेतन प्राप्त" : "Wage Paid"} value={formatINR(totalPaid)} sublabel={`${wages.filter((w) => w.paid_status === "PAID").length} paid`} icon={CheckCircle2} accent="lime" />
            <StatCard label={lang === "hi" ? "बकाया वेतन" : "Wage Pending"} value={formatINR(totalPending)} sublabel={`${wages.filter((w) => w.paid_status === "PENDING").length} pending`} icon={AlertTriangle} accent="earth" />
            <StatCard label={lang === "hi" ? "किसान से लेना शेष" : "Farmer Cash Pending"} value={formatINR(totalCashPending)} sublabel={`Collected: ${formatINR(totalCashCollected)}`} icon={FileText} accent="earth" />
          </div>

          {/* Sub-tab toggle */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPaySubTab("collections")}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                paySubTab === "collections"
                  ? "bg-forest-900 text-limeaccent-300 border-forest-900"
                  : "bg-white text-charcoal-700 border-cream-200 hover:bg-cream-50"
              }`}
            >
              Farmer Cash &amp; Invoice Payments ({invoicedJobs.length})
            </button>
            <button
              type="button"
              onClick={() => setPaySubTab("wages")}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                paySubTab === "wages"
                  ? "bg-forest-900 text-limeaccent-300 border-forest-900"
                  : "bg-white text-charcoal-700 border-cream-200 hover:bg-cream-50"
              }`}
            >
              My Salary / Wage History ({wages.length})
            </button>
          </div>

          {paySubTab === "collections" ? (
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900 flex flex-wrap justify-between gap-2">
                <span>{lang === "hi" ? "किसान भुगतान और रसीदें" : "Farmer Invoices & Cash Collections"}</span>
                <span className="text-xs text-charcoal-500">Collected: {formatINR(totalCashCollected)} · Pending: {formatINR(totalCashPending)}</span>
              </div>
              {invoicedJobs.length === 0 ? (
                <div className="p-6">
                  <EmptyState title="No invoices yet" description="Once a job is completed and invoiced, farmer payment status and Cash + OTP actions appear here." />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                      <tr>
                        <th className="text-left px-4 py-3">Invoice / Job</th>
                        <th className="text-left px-4 py-3">Farmer</th>
                        <th className="text-right px-4 py-3">Total</th>
                        <th className="text-right px-4 py-3">Paid</th>
                        <th className="text-right px-4 py-3">Balance</th>
                        <th className="text-left px-4 py-3">Method / Ref</th>
                        <th className="text-left px-4 py-3">Status</th>
                        <th className="text-right px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {invoicedJobs.map((j) => {
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        const p = (j.payments || [])[0] as any;
                        return (
                          <tr key={j.id} className="hover:bg-cream-50/70">
                            <td className="px-4 py-2.5">
                              <div className="font-mono font-bold text-forest-900">{j.invoice_no}</div>
                              <div className="text-[10px] text-charcoal-500">{j.job_code} · {j.category_name}</div>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-charcoal-900">{j.farmer_name}</div>
                              <div className="text-[10px] text-charcoal-500">{j.village_name}</div>
                            </td>
                            <td className="px-4 py-2.5 text-right font-bold">{formatINR(j.invoice_total || 0)}</td>
                            <td className="px-4 py-2.5 text-right text-emerald-700 font-semibold">{formatINR(j.invoice_paid || 0)}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-amber-800">{formatINR(j.invoice_balance || 0)}</td>
                            <td className="px-4 py-2.5 text-[11px] text-charcoal-600">
                              {p ? `${p.method}${p.payment_ref ? ` · ${p.payment_ref}` : ""}` : "—"}
                            </td>
                            <td className="px-4 py-2.5"><StatusBadge status={j.invoice_status || "UNPAID"} /></td>
                            <td className="px-4 py-2.5 text-right">
                              {j.invoice_status === "PAID" ? (
                                <span className="text-[10px] font-bold text-emerald-700">✓ Settled</span>
                              ) : (
                                <div className="inline-flex gap-1.5">
                                  <button
                                    type="button"
                                    disabled={cashUpdatingId === j.id}
                                    onClick={() => setCashOtpModal({ jobId: j.id, jobCode: j.job_code, farmerName: j.farmer_name, invoiceNo: j.invoice_no, amount: j.invoice_balance ?? j.invoice_total, otp: "", otpSent: String(j.notes || "").includes("[CASH_OTP:") })}
                                    className="px-2.5 py-1 rounded-lg bg-limeaccent-400 hover:bg-limeaccent-300 text-forest-950 font-bold text-[10px] disabled:opacity-60"
                                  >
                                    Cash + OTP
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cashUpdatingId === j.id}
                                    onClick={() => handleFieldCashStatus(j.id, "UNPAID")}
                                    className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-[10px] disabled:opacity-60"
                                  >
                                    Unpaid
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
                {lang === "hi" ? "मेरी वेतन सूची" : "My Wage History"} ({formatINR(totalEarned)})
              </div>
              {wages.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title={lang === "hi" ? "अभी कोई वेतन दर्ज नहीं है" : "No earnings recorded yet"}
                    description={lang === "hi"
                      ? "जैसे ही प्रबंधक आपके कार्य को जांचकर COMPLETED चिह्नित करता है, आपका वेतन यहाँ जुड़ जाता है।"
                      : "As soon as the Manager reviews your completion request and marks a job COMPLETED, your wage appears here automatically."}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                      <tr>
                        <th className="text-left px-4 py-3">{lang === "hi" ? "दिनांक" : "Date"}</th>
                        <th className="text-left px-4 py-3">{lang === "hi" ? "कार्य" : "Job"}</th>
                        <th className="text-right px-4 py-3">{lang === "hi" ? "घंटे" : "Hours"}</th>
                        <th className="text-right px-4 py-3">{lang === "hi" ? "दर" : "Rate"}</th>
                        <th className="text-right px-4 py-3">{lang === "hi" ? "वेतन" : "Wage"}</th>
                        <th className="text-left px-4 py-3">{lang === "hi" ? "स्थिति" : "Status"}</th>
                        <th className="text-left px-4 py-3">Paid At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {wages.map((w) => (
                        <tr key={w.id}>
                          <td className="px-4 py-2.5">{w.work_date}</td>
                          <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{w.job_code || "Direct"}</td>
                          <td className="px-4 py-2.5 text-right">{w.hours_worked}</td>
                          <td className="px-4 py-2.5 text-right">{formatINR(w.hourly_rate)}/hr</td>
                          <td className="px-4 py-2.5 text-right font-bold">{formatINR(w.gross_wage)}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={w.paid_status} /></td>
                          <td className="px-4 py-2.5 text-[11px] text-charcoal-500">{w.paid_at ? String(w.paid_at).slice(0, 16) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MAINTENANCE ALERTS / NOTIFICATIONS / PROFILE */}
      {activeTab === "alerts" && (
        <div className="dharti-card p-5 space-y-2 text-xs">
          {equipment.filter((e) => e.service_status !== "OK").length === 0 ? <div className="text-charcoal-500">All machines are within service limits.</div> : equipment.filter((e) => e.service_status !== "OK").map((e) => (
            <div key={e.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex justify-between"><b>{e.asset_code} — {e.name}</b><StatusBadge status={e.service_status} /></div>
          ))}
        </div>
      )}
      {activeTab === "notifications" && (
        <div className="dharti-card p-5 space-y-2 text-xs">
          {notifications.length === 0 ? <EmptyState title="No notifications" description="Alerts appear here." /> : notifications.map((n) => (
            <div key={n.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200"><b>{n.title}</b><div className="mt-0.5 text-charcoal-600">{lang === "hi" && n.message_hi ? n.message_hi : n.message}</div></div>
          ))}
        </div>
      )}
      {activeTab === "profile" && (
        <div className="dharti-card p-5 max-w-md space-y-2 text-sm">
          <div className="font-display font-bold text-lg text-forest-900">{user.name}</div>
          <div className="text-xs text-charcoal-500">{user.email} · Role: {user.role}</div>
        </div>
      )}

      <Modal open={!!rejectModal} onClose={() => setRejectModal(null)} title={`Reject Request — ${rejectModal?.jobCode || ""}`}>
        <form onSubmit={handleRejectSubmit} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
            Rejecting returns this booking to the Manager&apos;s queue so it can be assigned to the next operator.
          </div>
          <div>
            <label className="dharti-label">Reason for Rejection (Required)</label>
            <textarea
              className="dharti-input"
              required
              minLength={3}
              rows={3}
              value={rejectModal?.reason ?? ""}
              onChange={(e) => rejectModal && setRejectModal({ ...rejectModal, reason: e.target.value })}
              placeholder="e.g. Already occupied on another field, personal emergency..."
            />
          </div>
          <button type="submit" className="w-full rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-3 text-sm transition">
            ✗ Confirm Reject &amp; Notify Manager
          </button>
        </form>
      </Modal>

      <Modal open={!!cashOtpModal} onClose={() => setCashOtpModal(null)} title={`Cash Payment OTP Verification — ${cashOtpModal?.jobCode || ""}`}>
        {cashOtpModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleFieldCashStatus(cashOtpModal.jobId, "PAID", cashOtpModal.otp.trim());
            }}
            className="space-y-3"
          >
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 text-xs space-y-1">
              <div>Farmer: <b>{cashOtpModal.farmerName}</b>{cashOtpModal.invoiceNo ? ` · Invoice: ${cashOtpModal.invoiceNo}` : ""}</div>
              {cashOtpModal.amount != null && (
                <div>Cash Amount: <b className="text-forest-900">{formatINR(cashOtpModal.amount)}</b> (GST ₹0)</div>
              )}
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-amber-950">Mandatory Farmer Cash OTP</span>
                <button
                  type="button"
                  disabled={otpSending}
                  onClick={() => sendCashOtpToFarmer(cashOtpModal.jobId)}
                  className="dharti-btn-primary text-xs py-1.5 px-3 disabled:opacity-60"
                >
                  {otpSending ? "Sending..." : cashOtpModal.otpSent ? "Resend OTP" : "Send Cash OTP to Farmer"}
                </button>
              </div>
              <p className="text-[11px] text-amber-900">
                OTP is sent directly to the Farmer&apos;s account. Enter the 4-digit OTP shared by the farmer to confirm cash payment and issue the paid invoice.
              </p>
              <input
                className="dharti-input bg-white font-mono tracking-widest text-center text-base"
                required
                maxLength={4}
                value={cashOtpModal.otp}
                onChange={(e) => setCashOtpModal({ ...cashOtpModal, otp: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                placeholder="Enter 4-digit OTP from Farmer"
              />
            </div>
            <button type="submit" disabled={cashUpdatingId === cashOtpModal.jobId || cashOtpModal.otp.length !== 4} className="dharti-btn-lime w-full py-3 text-sm disabled:opacity-60">
              {cashUpdatingId === cashOtpModal.jobId ? "Verifying..." : "✓ Verify OTP & Mark Cash PAID"}
            </button>
          </form>
        )}
      </Modal>

      <Modal open={!!startModal} onClose={() => setStartModal(null)} title={`Field Sign-In OTP & Start Meter — ${startModal?.jobCode || ""}`}>
        <form onSubmit={handleStartJobSubmit} className="space-y-3">
          <div>
            <label className="dharti-label">Start Hour Meter Reading</label>
            <input className="dharti-input" type="number" step="0.1" required value={startModal?.meter ?? ""} onChange={(e) => startModal && setStartModal({ ...startModal, meter: e.target.value })} placeholder="e.g. 100" />
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-950">Farmer Field Sign-In OTP</span>
              <button
                type="button"
                disabled={otpSending}
                onClick={() => startModal && sendJobOtp(startModal.jobId, "SEND_START_OTP")}
                className="dharti-btn-primary text-xs py-1.5 px-3 disabled:opacity-60"
              >
                {otpSending ? "Sending..." : "Send Start OTP to Farmer"}
              </button>
            </div>
            <input
              className="dharti-input bg-white font-mono tracking-widest text-center text-base"
              required
              maxLength={4}
              value={startModal?.otp ?? ""}
              onChange={(e) => startModal && setStartModal({ ...startModal, otp: e.target.value.replace(/\D/g, "").slice(0, 4) })}
              placeholder="Enter 4-digit OTP from Farmer"
            />
          </div>
          <button type="submit" className="dharti-btn-lime w-full py-3">▶ Verify Sign-In OTP &amp; Begin Job</button>
        </form>
      </Modal>

      <Modal open={!!lateModal} onClose={() => setLateModal(null)} title={`Report Late Arrival — ${lateModal?.jobCode || ""}`}>
        <form onSubmit={handleLateSubmit} className="space-y-3">
          <div>
            <label className="dharti-label">Estimated Delay (Minutes)</label>
            <input className="dharti-input" type="number" min={5} max={360} required value={lateModal?.late_mins ?? "30"} onChange={(e) => lateModal && setLateModal({ ...lateModal, late_mins: e.target.value })} />
          </div>
          <div>
            <label className="dharti-label">Reason</label>
            <input className="dharti-input" required value={lateModal?.reason ?? ""} onChange={(e) => lateModal && setLateModal({ ...lateModal, reason: e.target.value })} placeholder="Traffic / previous field overrun..." />
          </div>
          <button type="submit" className="dharti-btn-primary w-full py-3">⏱ Notify Farmer &amp; Manager</button>
        </form>
      </Modal>

      <Modal open={!!subReqModal} onClose={() => setSubReqModal(null)} title={`Need Substitute Operator — ${subReqModal?.jobCode || ""}`}>
        <form onSubmit={handleSubReqSubmit} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950">
            Manager, Owner, and Farmer will be notified immediately. Your partial hours worked so far will be saved for your wage.
          </div>
          <div>
            <label className="dharti-label">Reason for Leaving</label>
            <select
              className="dharti-input"
              value={subReqModal?.reason ?? "Emergency / Personal"}
              onChange={(e) => subReqModal && setSubReqModal({ ...subReqModal, reason: e.target.value })}
            >
              <option value="Emergency / Personal">Emergency / Personal</option>
              <option value="Medical / Health Issue">Medical / Health Issue</option>
              <option value="Own Farm Urgent Work">Own Farm Urgent Work</option>
              <option value="Family Emergency">Family Emergency</option>
              <option value="Vehicle / Safety Issue">Vehicle / Safety Issue</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Hours Worked So Far</label>
              <input
                className="dharti-input"
                type="number"
                step="0.25"
                min="0"
                max="24"
                value={subReqModal?.hours_worked_so_far ?? "0"}
                onChange={(e) => subReqModal && setSubReqModal({ ...subReqModal, hours_worked_so_far: e.target.value })}
              />
            </div>
            <div>
              <label className="dharti-label">Current Hour Meter</label>
              <input
                className="dharti-input"
                type="number"
                step="0.1"
                value={subReqModal?.current_meter ?? ""}
                onChange={(e) => subReqModal && setSubReqModal({ ...subReqModal, current_meter: e.target.value })}
                placeholder="Optional"
              />
            </div>
          </div>
          <div>
            <label className="dharti-label">Handover Notes for Substitute</label>
            <textarea
              className="dharti-input"
              rows={2}
              value={subReqModal?.handover_notes ?? ""}
              onChange={(e) => subReqModal && setSubReqModal({ ...subReqModal, handover_notes: e.target.value })}
              placeholder="e.g. Left half field completed near north canal, fuel half full"
            />
          </div>
          <button type="submit" className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm transition">
            ⇄ Request Substitute Now
          </button>
        </form>
      </Modal>

      <Modal open={!!finishModal} onClose={() => setFinishModal(null)} title={`Finish Job — ${finishModal?.job_code || ""}`}>
        {finishModal && (
          <form onSubmit={handleFinishJobSubmit} className="space-y-3">
            <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-xs">
              Start Meter: <b>{finishModal.start_hour_meter ?? 0} hrs</b> · Rate: <b>{formatINR(finishModal.hourly_wage_rate || 150)}/hr</b>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="dharti-label">End Hour Meter</label>
                <input
                  className="dharti-input"
                  type="number"
                  step="0.1"
                  required
                  value={finishForm.end_meter}
                  onChange={(e) => {
                    const endVal = e.target.value;
                    const diff = Number(endVal) - Number(finishModal.start_hour_meter ?? 0);
                    setFinishForm({
                      ...finishForm,
                      end_meter: endVal,
                      actual_hours: Number.isFinite(diff) && diff > 0 ? String(Number(diff.toFixed(2))) : finishForm.actual_hours,
                    });
                  }}
                />
              </div>
              <div>
                <label className="dharti-label">Number of Hours Worked</label>
                <input className="dharti-input" type="number" step="0.25" min="0.25" required value={finishForm.actual_hours} onChange={(e) => setFinishForm({ ...finishForm, actual_hours: e.target.value })} placeholder="e.g. 3.5" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="dharti-label">Diesel Used (L)</label>
                <input className="dharti-input" type="number" step="0.5" min="0" required value={finishForm.diesel_liters} onChange={(e) => setFinishForm({ ...finishForm, diesel_liters: e.target.value })} placeholder="e.g. 12" />
              </div>
              <div>
                <label className="dharti-label">Rate (₹/L)</label>
                <input className="dharti-input" type="number" step="0.5" value={finishForm.diesel_rate} onChange={(e) => setFinishForm({ ...finishForm, diesel_rate: e.target.value })} />
              </div>
              <div>
                <label className="dharti-label">Area (Acres)</label>
                <input className="dharti-input" type="number" step="0.01" value={finishForm.area_covered} onChange={(e) => setFinishForm({ ...finishForm, area_covered: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-amber-950 p-2.5 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer">
              <input type="checkbox" checked={finishForm.stuck} onChange={(e) => setFinishForm({ ...finishForm, stuck: e.target.checked })} className="w-4 h-4 accent-amber-600" />
              Any Stuck-in-Soil?
            </label>
            {finishForm.stuck && (
              <div className="grid grid-cols-2 gap-3">
                <div><label className="dharti-label">Stuck Hours</label><input className="dharti-input" type="number" step="0.25" value={finishForm.stuck_hours} onChange={(e) => setFinishForm({ ...finishForm, stuck_hours: e.target.value })} /></div>
                <div><label className="dharti-label">Reason</label><input className="dharti-input" value={finishForm.stuck_reason} onChange={(e) => setFinishForm({ ...finishForm, stuck_reason: e.target.value })} /></div>
              </div>
            )}
            <div className="p-3 rounded-xl bg-cream-100 border border-cream-300 space-y-1.5">
              <label className="dharti-label mb-0">Upload Field Photo (Required — Farmer Inspects Before Paying)</label>
              <input
                className="dharti-input bg-white"
                type="file"
                accept="image/*"
                required={!finishModal?.evidence?.length}
                onChange={(e) => setFinishPhoto(e.target.files?.[0] || null)}
              />
              {finishPhoto && <div className="text-[11px] text-forest-800 font-semibold">Selected: {finishPhoto.name}</div>}
            </div>
            <div className="p-3 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs space-y-1 text-forest-900">
              <div>
                Your Calculated Wage: <b>{formatINR(Math.round(Number(finishForm.actual_hours || 0) * Number(finishModal.hourly_wage_rate || 150)))}</b> ({finishForm.actual_hours || 0} hrs × {formatINR(finishModal.hourly_wage_rate || 150)}/hr)
              </div>
              {(() => {
                const hrs = Number(finishForm.actual_hours || 0);
                const area = Number(finishForm.area_covered || finishModal.area_acres || 0);
                const hrsPerAcre = finishModal.category_code === "TRACTOR" ? 1.5 : finishModal.category_code === "HARVESTER" ? 0.75 : 1;
                const rate = Number(finishModal.rate_per_unit || 1000);
                const timeAmt = finishModal.billing_unit === "HOUR" ? Math.round(hrs * rate) : Math.round(hrs * Math.round(rate / hrsPerAcre));
                const areaAmt = finishModal.billing_unit === "ACRE" ? Math.round(area * rate) : Math.round(area * hrsPerAcre * rate);
                return (
                  <div className="text-[11px] text-forest-800 pt-1 border-t border-limeaccent-200">
                    Area vs Time Comparison: <b>{area} ac ({formatINR(areaAmt)})</b> vs <b>{hrs} hrs ({formatINR(timeAmt)})</b> · Billed by <b>{finishModal.billing_unit}</b>
                  </div>
                );
              })()}
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-amber-950">Farmer Field Sign-Off OTP</span>
                <button
                  type="button"
                  disabled={otpSending}
                  onClick={() => sendJobOtp(finishModal.id, "SEND_END_OTP")}
                  className="dharti-btn-primary text-xs py-1.5 px-3 disabled:opacity-60"
                >
                  {otpSending ? "Sending..." : "Send Sign-Off OTP to Farmer"}
                </button>
              </div>
              <input
                className="dharti-input bg-white font-mono tracking-widest text-center text-base"
                required
                maxLength={4}
                value={finishForm.otp}
                onChange={(e) => setFinishForm({ ...finishForm, otp: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                placeholder="Enter 4-digit Sign-Off OTP from Farmer"
              />
            </div>
            <button type="submit" className="dharti-btn-lime w-full py-3.5 text-sm">
              ✓ Verify Sign-Off OTP &amp; Save Details
            </button>
          </form>
        )}
      </Modal>

      <Modal
        open={!!whModal}
        onClose={() => setWhModal(null)}
        title={whModal?.eventType === "COLLECTED" ? `Collect Vehicle from Warehouse — ${whModal?.jobCode}` : `Deploy Vehicle in Warehouse — ${whModal?.jobCode}`}
      >
        <form onSubmit={handleWarehouseSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Date / दिनांक</label>
              <input className="dharti-input" type="date" required value={whForm.log_date} onChange={(e) => setWhForm({ ...whForm, log_date: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Time / समय</label>
              <input className="dharti-input" type="time" required value={whForm.log_time} onChange={(e) => setWhForm({ ...whForm, log_time: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="dharti-label">Hour Meter Reading (Optional)</label>
            <input className="dharti-input" type="number" step="0.1" value={whForm.meter_reading} onChange={(e) => setWhForm({ ...whForm, meter_reading: e.target.value })} placeholder="e.g. 100.5" />
          </div>
          <div>
            <label className="dharti-label">Notes (Optional)</label>
            <input className="dharti-input" value={whForm.notes} onChange={(e) => setWhForm({ ...whForm, notes: e.target.value })} placeholder="Vehicle checked & fuel OK" />
          </div>
          <button type="submit" className="dharti-btn-lime w-full py-3">
            {whModal?.eventType === "COLLECTED" ? "Confirm Collected from Warehouse" : "Confirm Deployed in Warehouse"}
          </button>
        </form>
      </Modal>

      <Modal open={!!photoPreview} onClose={() => setPhotoPreview(null)} title={`${photoPreview?.jobCode || "Field"} — ${photoPreview?.type || "Photo"}`}>
        {photoPreview && (
          <div className="space-y-3">
            <img src={photoPreview.url} alt={photoPreview.caption || "Field evidence"} className="w-full max-h-[65vh] object-contain rounded-xl border border-cream-200 bg-charcoal-950/5" />
            {photoPreview.caption && <div className="text-xs text-charcoal-700 font-medium">{photoPreview.caption}</div>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!breakPinModal}
        onClose={() => { setBreakPinModal(null); setBreakPin(""); }}
        title={breakPinModal === "START" ? "Confirm Lunch Break (Switch OFF)" : "End Lunch Break (Switch ON)"}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (breakPin.trim() !== "100") {
              setToast({ msg: lang === "hi" ? "गलत पासवर्ड! कृपया 100 दर्ज करें।" : "Incorrect password. Enter 100 to switch.", type: "error" });
              return;
            }
            const action = breakPinModal;
            setBreakPinModal(null);
            setBreakPin("");
            if (action) await handleLunchBreak(action);
          }}
          className="space-y-3"
        >
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
            {breakPinModal === "START"
              ? (lang === "hi"
                ? "गलती से स्विच न दबे इसलिए 1 घंटे का लंच ब्रेक (OFF) शुरू करने हेतु पासवर्ड दर्ज करें।"
                : "To avoid accidental touch, enter password to switch OFF for your 1-hour lunch break.")
              : (lang === "hi"
                ? "लंच ब्रेक समाप्त करके वापस ON होने हेतु पासवर्ड दर्ज करें।"
                : "To avoid accidental touch, enter password to switch back ON.")}
          </div>
          <div>
            <label className="dharti-label">{lang === "hi" ? "पासवर्ड" : "Password"}</label>
            <input
              className="dharti-input font-mono text-center text-lg tracking-widest"
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={breakPin}
              onChange={(e) => setBreakPin(e.target.value)}
              placeholder="Enter password"
            />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setBreakPinModal(null); setBreakPin(""); }} className="dharti-btn-secondary flex-1 py-2.5">
              {lang === "hi" ? "रद्द करें" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={breakLoading}
              className={`flex-1 rounded-xl font-bold text-xs py-2.5 text-white transition disabled:opacity-60 ${
                breakPinModal === "START" ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              {breakPinModal === "START" ? "Confirm Switch OFF" : "Confirm Switch ON"}
            </button>
          </div>
        </form>
      </Modal>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </PortalShell>
  );
}
