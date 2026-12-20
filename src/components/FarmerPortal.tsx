"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight, CalendarPlus, CheckCircle2, CreditCard, Download, Home, LandPlot,
  MessageSquare, Plus, ReceiptText, ShieldCheck, Sprout, Tractor, Users, Wallet,
} from "lucide-react";
import { PortalShell, type NavItem } from "./PortalShell";
import { EmptyState, Modal, StatCard, StatusBadge, Toast } from "./ui";
import { CameraPhotoPicker } from "./CameraPhotoPicker";
import { EQUIPMENT_IMAGES, formatDateTime, formatINR } from "@/lib/constants";
import { exportFarmerInvoicePdf } from "@/lib/exportReports";
import { openLiveRazorpayCheckout } from "@/lib/razorpay";
import type { Lang } from "@/lib/i18n";

interface UserInfo {
  userId: number;
  name: string;
  email: string;
  role: string;
  farmerId?: number | null;
  language?: Lang;
}

const FARMER_NAV: NavItem[] = [
  { id: "home", label: "Home", labelHi: "होम", icon: Home },
  { id: "fields", label: "My Fields", labelHi: "मेरे खेत", icon: LandPlot },
  { id: "book", label: "Book Equipment", labelHi: "मशीन बुक करें", icon: CalendarPlus },
  { id: "deposits", label: "Rent Tools", labelHi: "उपकरण किराया", icon: ShieldCheck },
  { id: "bookings", label: "My Bookings", labelHi: "मेरी बुकिंग", icon: Tractor },
  { id: "verify", label: "Verify Work", labelHi: "कार्य पुष्टि", icon: CheckCircle2 },
  { id: "bills", label: "Bills & Payments", labelHi: "बिल और भुगतान", icon: ReceiptText },
  { id: "queries", label: "Queries & Support", labelHi: "मेरे प्रश्न", icon: MessageSquare },
];

const STEP_ORDER = ["QUEUED", "ALLOCATED", "IN_PROGRESS", "COMPLETED", "VERIFIED"];

function estimateDurationHours(categoryCode: string | undefined, areaAcres: number): number {
  const acres = Math.max(0.5, areaAcres || 1);
  const hrsPerAcre = categoryCode === "TRACTOR" ? 1.5 : categoryCode === "HARVESTER" ? 0.75 : 1;
  return Math.max(1, Math.round(acres * hrsPerAcre * 2) / 2);
}

function addHoursToTime(startTime: string, durationHours: number): string {
  const [hStr, mStr] = (startTime || "08:00").split(":");
  const startMins = (Number(hStr) || 8) * 60 + (Number(mStr) || 0);
  const endMins = (startMins + Math.round(durationHours * 60)) % (24 * 60);
  const hh = String(Math.floor(endMins / 60)).padStart(2, "0");
  const mm = String(endMins % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

const STATUS_HI: Record<string, string> = {
  QUEUED: "कतार में",
  WAITING: "प्रतीक्षा में",
  ALLOCATED: "आवंटित",
  ASSIGNED: "आवंटित",
  ACCEPTED: "स्वीकृत",
  ON_THE_WAY: "रास्ते में",
  IN_PROGRESS: "कार्य जारी",
  STUCK_IN_SOIL: "मिट्टी में फंसी",
  PAUSED: "रुका हुआ",
  COMPLETED: "पूर्ण",
  VERIFIED: "सत्यापित",
  DISPUTED: "विवादित",
  CANCELLED: "रद्द",
  UNPAID: "अदत्त",
  PARTIAL: "आंशिक भुगतान",
  PAID: "भुगतान पूर्ण",
  HELD: "जमा",
  REFUNDED: "वापस किया गया",
  PARTIAL_REFUND: "आंशिक वापसी",
  FORFEITED: "जब्त",
  OPEN: "खुला",
  IN_REVIEW: "समीक्षा में",
  RESOLVED: "हल हो गया",
  DAMAGED: "क्षतिग्रस्त (अनुपलब्ध)",
  MAINTENANCE: "मरम्मत में",
};

function LocalizedBadge({ status, lang }: { status: string; lang: Lang }) {
  if (lang === "en") return <StatusBadge status={status} />;
  const label = STATUS_HI[status] || status.replace(/_/g, " ");
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
      status === "VERIFIED" || status === "COMPLETED" || status === "PAID" || status === "RESOLVED" || status === "REFUNDED"
        ? "bg-emerald-100 text-emerald-800 border-emerald-200"
        : status === "IN_PROGRESS" || status === "ALLOCATED" || status === "ASSIGNED" || status === "ACCEPTED" || status === "ON_THE_WAY" || status === "PARTIAL"
          ? "bg-lime-100 text-forest-800 border-lime-300"
          : status === "DISPUTED" || status === "CANCELLED" || status === "STUCK_IN_SOIL" || status === "FORFEITED" || status === "DAMAGED"
            ? "bg-red-100 text-red-800 border-red-200"
            : "bg-amber-100 text-amber-900 border-amber-200"
    }`}>
      {label}
    </span>
  );
}

function unitLabel(unit: string, lang: Lang): string {
  if (lang === "en") return unit.toLowerCase();
  if (unit === "HOUR") return "घंटा";
  if (unit === "ACRE") return "एकड़";
  if (unit === "DAY") return "दिन";
  return unit;
}

function BookingStepper({ status, lang }: { status: string; lang: Lang }) {
  if (status === "CANCELLED" || status === "DISPUTED") {
    return <LocalizedBadge status={status} lang={lang} />;
  }
  const normalized = status === "WAITING" ? "QUEUED" : status === "ACCEPTED" || status === "ON_THE_WAY" ? "ALLOCATED" : status === "STUCK_IN_SOIL" || status === "PAUSED" ? "IN_PROGRESS" : status;
  const activeIdx = Math.max(0, STEP_ORDER.indexOf(normalized));
  const labels = lang === "hi"
    ? ["कतार में", "आवंटित", "खेत में", "पूर्ण", "सत्यापित"]
    : ["Queued", "Assigned", "In Field", "Done", "Verified"];
  return (
    <div className="flex items-center gap-1 pt-2 overflow-x-auto">
      {labels.map((lbl, idx) => (
        <React.Fragment key={lbl}>
          <div className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
            idx <= activeIdx ? "bg-forest-800 text-limeaccent-300" : "bg-cream-200 text-charcoal-500"
          }`}>
            {lbl}
          </div>
          {idx < labels.length - 1 && (
            <div className={`h-0.5 w-4 shrink-0 ${idx < activeIdx ? "bg-forest-700" : "bg-cream-300"}`} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

export function FarmerPortal({ user }: { user: UserInfo }) {
  const [activeTab, setActiveTab] = useState("home");
  const [lang, setLang] = useState<Lang>("en");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [meta, setMeta] = useState<any>({ villages: [], crops: [], categories: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [farmerProfile, setFarmerProfile] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [fields, setFields] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bookings, setBookings] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [jobs, setJobs] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [invoices, setInvoices] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [payments, setPayments] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [deposits, setDeposits] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [tools, setTools] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [toolTypes, setToolTypes] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [toolRentals, setToolRentals] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [toolWaitlist, setToolWaitlist] = useState<any[]>([]);
  const [overdueTools, setOverdueTools] = useState(0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [rentToolModal, setRentToolModal] = useState<any>(null);
  const [rentToolForm, setRentToolForm] = useState({ checkout_date: new Date().toISOString().slice(0, 10), expected_return_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), payment_mode: "WALLET" as "WALLET" | "CASH", notes: "" });
  const [rentPhotoFile, setRentPhotoFile] = useState<File | null>(null);
  const [wallet, setWallet] = useState<{ balance: number }>({ balance: 0 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [walletTxns, setWalletTxns] = useState<any[]>([]);
  const [topupModal, setTopupModal] = useState(false);
  const [walletTab, setWalletTab] = useState<"add" | "history">("add");
  const [topupForm, setTopupForm] = useState({ amount: "1000", method: "RAZORPAY", upi_ref: "", description: "Wallet Top-up" });
  const [rzpLoading, setRzpLoading] = useState(false);
  const [rzpDemoModal, setRzpDemoModal] = useState<{
    purpose: "INVOICE" | "WALLET_TOPUP";
    orderId: string;
    amount: number;
    description: string;
    invoiceId?: number;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [returnReqModal, setReturnReqModal] = useState<any>(null);
  const [returnPhotoFile, setReturnPhotoFile] = useState<File | null>(null);
  const [returnReqNote, setReturnReqNote] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [queries, setQueries] = useState<any[]>([]);

  const [fieldForm, setFieldForm] = useState({ field_name: "", village_id: "", crop_id: "", area_value: "", input_unit: "BIGHA", custom_bigha_factor: "0.625", survey_number: "" });
  const [bookForm, setBookForm] = useState({
    village_id: "",
    field_ids: [] as string[],
    category_id: "",
    preferred_date: new Date().toISOString().slice(0, 10),
    start_time: "08:00",
    group_id: "",
    notes: "",
  });
  const [addMoreFields, setAddMoreFields] = useState(false);
  const [customEndTime, setCustomEndTime] = useState<string | null>(null);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [availabilityPred, setAvailabilityPred] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [groups, setGroups] = useState<any[]>([]);
  const [groupModal, setGroupModal] = useState(false);
  const [groupForm, setGroupForm] = useState({
    title: "",
    village_id: "",
    sarpanch_name: "",
    sarpanch_phone: "",
    discount_pct: "5",
    target_date: new Date().toISOString().slice(0, 10),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [extensions, setExtensions] = useState<any[]>([]);
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; caption?: string } | null>(null);
  const [lastConfirmHi, setLastConfirmHi] = useState<string | null>(null);
  const [payModal, setPayModal] = useState<{ id: number; invoice_no: string; balance: number } | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "WALLET", upi_ref: "", cashRecipient: "OPERATOR" as "OPERATOR" | "MANAGER" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [pendingCashOtps, setPendingCashOtps] = useState<any[]>([]);
  const [generatedOtp, setGeneratedOtp] = useState<{ otpCode: string; recipientRole: string; invoiceNo: string; amount: number } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [rescheduleModal, setRescheduleModal] = useState<any>(null);
  const [rescheduleForm, setRescheduleForm] = useState({ new_date: "", new_time: "07:00", new_end_time: "09:30", reason: "" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [reschedulePred, setReschedulePred] = useState<any>(null);
  const [billFilter, setBillFilter] = useState<"ALL" | "UNPAID" | "PAID">("ALL");
  const [reworkModal, setReworkModal] = useState<{ jobId: number; jobCode: string; comment: string } | null>(null);
  const [queryForm, setQueryForm] = useState({ subject: "", description: "" });

  const loadAll = useCallback(async () => {
    const [mRes, fRes, flRes, bRes, jRes, iRes, tRes, cRes, wRes, extRes, otpRes, gRes] = await Promise.all([
      fetch("/api/meta"),
      fetch("/api/farmers"),
      fetch("/api/fields"),
      fetch("/api/bookings"),
      fetch("/api/jobs"),
      fetch("/api/finance/invoices"),
      fetch("/api/tools"),
      fetch("/api/complaints"),
      fetch("/api/wallet"),
      fetch("/api/extensions"),
      fetch("/api/finance/cash-otp"),
      fetch("/api/bookings/groups"),
    ]);
    if (mRes.ok) {
      const m = await mRes.json();
      setMeta(m);
      if (!fieldForm.village_id && m.villages?.[0]) {
        setFieldForm((p) => ({ ...p, village_id: String(m.villages[0].id), crop_id: String(m.crops?.[0]?.id || "") }));
      }
      if (!groupForm.village_id && m.villages?.[0]) {
        setGroupForm((p) => ({ ...p, village_id: String(m.villages[0].id) }));
      }
      if (!bookForm.category_id && m.categories?.[0]) {
        setBookForm((p) => ({ ...p, category_id: String(m.categories[0].id) }));
      }
    }
    if (fRes.ok) setFarmerProfile((await fRes.json()).farmers?.[0] || null);
    if (flRes.ok) {
      const fld = await flRes.json();
      setFields(fld.fields || []);
      if (bookForm.field_ids.length === 0 && fld.fields?.[0]) {
        setBookForm((p) => ({ ...p, field_ids: [String(fld.fields[0].id)] }));
      }
    }
    if (bRes.ok) setBookings((await bRes.json()).bookings || []);
    if (jRes.ok) setJobs((await jRes.json()).jobs || []);
    if (iRes.ok) {
      const id = await iRes.json();
      setInvoices(id.invoices || []);
      setPayments(id.payments || []);
    }
    if (tRes.ok) {
      const td = await tRes.json();
      setDeposits(td.deposits || []);
      setTools(td.tools || []);
      setToolTypes(td.toolTypes || []);
      setToolRentals(td.rentals || []);
      setToolWaitlist(td.waitlist || []);
      setOverdueTools(Number(td.overdueCount || 0));
    }
    if (cRes.ok) setQueries((await cRes.json()).complaints || []);
    if (wRes.ok) {
      const wd = await wRes.json();
      setWallet(wd.wallet || { balance: 0 });
      setWalletTxns(wd.transactions || []);
    }
    if (extRes.ok) setExtensions((await extRes.json()).extensions || []);
    if (otpRes.ok) setPendingCashOtps((await otpRes.json()).pendingCashOtps || []);
    if (gRes.ok) setGroups((await gRes.json()).groups || []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const selectedCat = (meta.categories || []).find((c: any) => String(c.id) === bookForm.category_id);
  const filteredBookFields = bookForm.village_id
    ? fields.filter((fl) => String(fl.village_id) === bookForm.village_id)
    : fields;
  const selectedFields = fields.filter((f) => bookForm.field_ids.includes(String(f.id)));
  const totalSelectedAcres = selectedFields.length > 0
    ? Number(selectedFields.reduce((s, f) => s + Number(f.area_acres || 0), 0).toFixed(2))
    : 1;
  const autoDurationHrs = estimateDurationHours(selectedCat?.code, totalSelectedAcres);
  const autoEndTime = addHoursToTime(bookForm.start_time, autoDurationHrs);
  const estEndTime = customEndTime || autoEndTime;
  const estDurationHrs = (() => {
    if (!customEndTime) return autoDurationHrs;
    const [sh, sm] = (bookForm.start_time || "08:00").split(":").map(Number);
    const [eh, em] = (customEndTime || autoEndTime).split(":").map(Number);
    const diffMins = (eh * 60 + em) - (sh * 60 + sm);
    if (!Number.isFinite(diffMins) || diffMins <= 0) return autoDurationHrs;
    return Math.max(0.5, Number((diffMins / 60).toFixed(2)));
  })();
  const hasMinWallet = Number(wallet.balance || 0) >= 2000;
  const isFieldRunning = (fieldId: string | number) => bookings.find((b) =>
    String(b.field_id) === String(fieldId) &&
    String(b.category_id) === bookForm.category_id &&
    (["ALLOCATED", "IN_PROGRESS"].includes(b.status) ||
      ["ASSIGNED", "ACCEPTED", "ON_THE_WAY", "IN_PROGRESS", "STUCK_IN_SOIL", "PAUSED"].includes(b.job_status))
  );
  const activeRunningOnField = selectedFields.map((f) => isFieldRunning(f.id)).find(Boolean);

  useEffect(() => {
    if (!bookForm.category_id || !bookForm.preferred_date) return;
    let cancelled = false;
    const qs = new URLSearchParams({
      category_id: bookForm.category_id,
      preferred_date: bookForm.preferred_date,
      start_time: bookForm.start_time || "08:00",
      duration_hrs: String(estDurationHrs),
    });
    fetch(`/api/bookings/predict?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.prediction) setAvailabilityPred(d.prediction);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bookForm.category_id, bookForm.preferred_date, bookForm.start_time, estDurationHrs, bookings.length]);

  useEffect(() => {
    if (!rescheduleModal || !rescheduleForm.new_date) {
      setReschedulePred(null);
      return;
    }
    let cancelled = false;
    const [sh, sm] = (rescheduleForm.new_time || "08:00").split(":").map(Number);
    const [eh, em] = (rescheduleForm.new_end_time || "09:30").split(":").map(Number);
    const diffMins = (eh * 60 + em) - (sh * 60 + sm);
    const durHrs = diffMins > 0 ? Math.max(0.5, Number((diffMins / 60).toFixed(2))) : 1.5;
    const qs = new URLSearchParams({
      category_id: String(rescheduleModal.category_id),
      preferred_date: rescheduleForm.new_date,
      start_time: rescheduleForm.new_time || "08:00",
      duration_hrs: String(durHrs),
    });
    fetch(`/api/bookings/predict?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.prediction) setReschedulePred(d.prediction);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rescheduleModal, rescheduleForm.new_date, rescheduleForm.new_time, rescheduleForm.new_end_time]);

  const submitField = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/fields", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fieldForm) });
    const d = await res.json();
    if (res.ok) {
      setFieldForm({ ...fieldForm, field_name: "", area_value: "", survey_number: "" });
      setToast({ msg: lang === "hi" ? `खेत सुरक्षित (${d.field.area_acres} एकड़)` : `Field saved (${d.field.area_acres} acres)`, type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Failed", type: "error" });
  };

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bookingSubmitting) return;
    if (selectedFields.length === 0) {
      setToast({ msg: lang === "hi" ? "कृपया कम से कम एक खेत चुनें।" : "Please select at least one field.", type: "error" });
      return;
    }
    setBookingSubmitting(true);
    try {
      let cursorTime = bookForm.start_time;
      const createdCodes: string[] = [];
      let lastHindi: string | null = null;
      const errors: string[] = [];
      const batchId = selectedFields.length > 1 ? `MB-${Date.now().toString().slice(-6)}` : null;

      for (const fl of selectedFields) {
        const flHrs = selectedFields.length === 1 && customEndTime
          ? estDurationHrs
          : estimateDurationHours(selectedCat?.code, Number(fl.area_acres || 1));
        const flEnd = selectedFields.length === 1 && customEndTime
          ? customEndTime
          : addHoursToTime(cursorTime, flHrs);
        const combinedNotes = [
          batchId ? `[SAME_MACHINE_BATCH:${batchId}]` : "",
          `[Time: ${cursorTime} - ${flEnd} (~${flHrs} hrs for ${fl.area_acres} ac)]`,
          bookForm.notes.trim(),
        ].filter(Boolean).join(" ");

        const res = await fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            field_id: Number(fl.id),
            category_id: Number(bookForm.category_id),
            preferred_date: bookForm.preferred_date,
            notes: combinedNotes,
            group_id: bookForm.group_id ? Number(bookForm.group_id) : null,
            source: bookForm.group_id ? "GROUP_SARPANCH" : "PORTAL",
          }),
        });
        const d = await res.json();
        if (res.ok) {
          createdCodes.push(`${d.booking.bookingCode} (#${d.booking.queuePos})`);
          lastHindi = d.booking.hindiConfirm;
          cursorTime = flEnd;
        } else {
          errors.push(`${fl.field_name}: ${d.error || "Failed"}`);
        }
      }

      if (createdCodes.length > 0) {
        if (lastHindi) setLastConfirmHi(lastHindi);
        setBookForm((p) => ({ ...p, notes: "" }));
        setToast({
          msg: errors.length > 0
            ? `Booked: ${createdCodes.join(", ")} | Skipped: ${errors.join("; ")}`
            : `Booked ${createdCodes.length} field(s): ${createdCodes.join(", ")}`,
          type: "success",
        });
        loadAll();
      } else {
        setToast({ msg: errors[0] || "Failed", type: "error" });
      }
    } finally {
      setBookingSubmitting(false);
    }
  };

  const submitGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/bookings/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...groupForm,
        village_id: Number(groupForm.village_id),
        discount_pct: Number(groupForm.discount_pct || 5),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setGroupModal(false);
      setGroupForm((p) => ({ ...p, title: "", sarpanch_name: "", sarpanch_phone: "" }));
      if (d.id) setBookForm((p) => ({ ...p, group_id: String(d.id) }));
      setToast({ msg: `Village group ${d.group_code} created!`, type: "success" });
      loadAll();
    } else {
      setToast({ msg: d.error || "Failed to create group", type: "error" });
    }
  };

  const confirmJob = async (jobId: number, status: "CONFIRMED" | "DISPUTED", customComment?: string) => {
    const res = await fetch(`/api/jobs/${jobId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        rating: status === "CONFIRMED" ? 5 : undefined,
        comments: customComment || (status === "CONFIRMED" ? "Work and photo verified" : "Please redo work and upload a new photo"),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setReworkModal(null);
      setToast({
        msg: status === "CONFIRMED"
          ? `Verified! Invoice ${d.result.invoice?.invoice_no} confirmed.`
          : (lang === "hi" ? "टिप्पणी ऑपरेटर और प्रबंधक को भेज दी गई।" : "Comment sent to Operator & Manager for rework."),
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Failed", type: "error" });
  };

  const verifyRazorpayPayment = async (payload: {
    purpose: "INVOICE" | "WALLET_TOPUP";
    amount: number;
    invoice_id?: number;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature?: string;
    mode: "LIVE" | "DEMO";
  }) => {
    const vRes = await fetch("/api/payments/razorpay/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const vd = await vRes.json();
    if (!vRes.ok) {
      setToast({ msg: vd.error || "Payment verification failed", type: "error" });
      return false;
    }
    if (payload.purpose === "INVOICE") {
      setPayModal(null);
      setToast({
        msg: lang === "hi"
          ? `Razorpay भुगतान सफल! शेष राशि: ${formatINR(vd.result.newBalance)}`
          : `Razorpay payment verified! Remaining balance: ${formatINR(vd.result.newBalance)}`,
        type: "success",
      });
    } else {
      setTopupModal(false);
      setToast({
        msg: lang === "hi"
          ? `Razorpay वॉलेट रिचार्ज सफल! नया बैलेंस: ${formatINR(vd.result.walletBalance)}`
          : `Wallet topped up via Razorpay! Balance: ${formatINR(vd.result.walletBalance)}`,
        type: "success",
      });
    }
    loadAll();
    return true;
  };

  const startRazorpayFlow = async (params: {
    purpose: "INVOICE" | "WALLET_TOPUP";
    amount: number;
    invoice_id?: number;
  }) => {
    setRzpLoading(true);
    try {
      const oRes = await fetch("/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const od = await oRes.json();
      if (!oRes.ok) {
        setToast({ msg: od.error || "Could not start Razorpay checkout", type: "error" });
        return;
      }
      if (od.mode === "LIVE") {
        const resp = await openLiveRazorpayCheckout({
          keyId: od.keyId,
          orderId: od.orderId,
          amountPaise: od.amountPaise,
          description: od.description,
          name: user.name,
          email: user.email,
          phone: farmerProfile?.phone || "",
        });
        await verifyRazorpayPayment({
          purpose: params.purpose,
          amount: params.amount,
          invoice_id: params.invoice_id,
          razorpay_order_id: resp.razorpay_order_id,
          razorpay_payment_id: resp.razorpay_payment_id,
          razorpay_signature: resp.razorpay_signature,
          mode: "LIVE",
        });
      } else {
        setRzpDemoModal({
          purpose: params.purpose,
          orderId: od.orderId,
          amount: od.amount,
          description: od.description,
          invoiceId: params.invoice_id,
        });
      }
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : "Razorpay checkout cancelled", type: "error" });
    } finally {
      setRzpLoading(false);
    }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    if (payForm.method === "RAZORPAY") {
      await startRazorpayFlow({
        purpose: "INVOICE",
        amount: Number(payForm.amount || payModal.balance),
        invoice_id: payModal.id,
      });
      return;
    }
    if (payForm.method === "CASH") {
      const res = await fetch("/api/finance/cash-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST",
          invoice_id: payModal.id,
          amount: Number(payForm.amount),
          recipient_role: payForm.cashRecipient,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setGeneratedOtp({
          otpCode: d.result.otpCode,
          recipientRole: d.result.recipientRole,
          invoiceNo: d.result.invoiceNo,
          amount: Number(payForm.amount),
        });
        setToast({
          msg: lang === "hi"
            ? `नकद भुगतान OTP: ${d.result.otpCode} — ${d.result.recipientRole === "OPERATOR" ? "ऑपरेटर" : "प्रबंधक"} को बताएं`
            : `Cash OTP generated: ${d.result.otpCode}. Share with ${d.result.recipientRole === "OPERATOR" ? "Operator" : "Manager"} to confirm.`,
          type: "success",
        });
        loadAll();
      } else {
        setToast({ msg: d.error || "Failed to generate Cash OTP", type: "error" });
      }
      return;
    }
    const res = await fetch("/api/finance/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoice_id: payModal.id, ...payForm }),
    });
    const d = await res.json();
    if (res.ok) {
      setPayModal(null);
      setToast({ msg: `Payment recorded! Balance: ${formatINR(d.result.newBalance)}`, type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Failed", type: "error" });
  };

  const submitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleModal) return;
    const res = await fetch("/api/bookings/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        booking_id: rescheduleModal.id,
        action: "RESCHEDULE",
        new_date: rescheduleForm.new_date,
        new_time: rescheduleForm.new_time,
        new_end_time: rescheduleForm.new_end_time,
        reason: rescheduleForm.reason,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setRescheduleModal(null);
      setToast({
        msg: lang === "hi"
          ? `बुकिंग सफलतापूर्वक पुनर्निर्धारित की गई (${rescheduleForm.new_date} ${rescheduleForm.new_time})`
          : `Booking rescheduled to ${rescheduleForm.new_date} (${rescheduleForm.new_time}–${rescheduleForm.new_end_time})`,
        type: "success",
      });
      loadAll();
    } else {
      setToast({ msg: d.error || "Failed to reschedule", type: "error" });
    }
  };

  const submitRentTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rentToolModal) return;
    if (!hasMinWallet) {
      setToast({ msg: lang === "hi" ? "न्यूनतम ₹2,000 वॉलेट बैलेंस आवश्यक है।" : "Minimum ₹2,000 wallet balance is required.", type: "error" });
      return;
    }
    if (!rentPhotoFile) {
      setToast({ msg: lang === "hi" ? "कृपया उपकरण लेते समय की फोटो अपलोड करें।" : "Please upload a receiving condition photo.", type: "error" });
      return;
    }
    const fd = new FormData();
    fd.append("file", rentPhotoFile);
    const upRes = await fetch("/api/upload", { method: "POST", body: fd });
    const upData = await upRes.json();
    if (!upRes.ok || !upData.file_url) {
      setToast({ msg: "Photo upload failed. Please retry.", type: "error" });
      return;
    }
    const res = await fetch("/api/tools/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool_id: rentToolModal.id,
        checkout_date: rentToolForm.checkout_date,
        expected_return_date: rentToolForm.expected_return_date,
        deposit_collected: rentToolModal.deposit_amount ?? 1000,
        checkout_photo_url: upData.file_url,
        payment_mode: "WALLET",
        notes: rentToolForm.notes,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setRentToolModal(null);
      setRentPhotoFile(null);
      setRentToolForm((p) => ({ ...p, notes: "" }));
      setToast({ msg: lang === "hi" ? `उपकरण किराए पर लिया गया (${d.result.rentalCode})` : `Tool rented (${d.result.rentalCode})!`, type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Failed", type: "error" });
  };

  const joinToolWaitlist = async (toolType: string) => {
    const res = await fetch("/api/tools/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool_type: toolType }),
    });
    const d = await res.json();
    if (res.ok) {
      setToast({ msg: lang === "hi" ? "आप प्रतीक्षा सूची में जुड़ गए हैं।" : "Added to waiting list!", type: "success" });
      loadAll();
    } else {
      setToast({ msg: d.error || "Could not join waiting list", type: "error" });
    }
  };

  const cancelBooking = async (bookingId: number) => {
    const res = await fetch("/api/bookings/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: bookingId, action: "CANCEL", reason: "Cancelled by farmer" }),
    });
    const d = await res.json();
    if (res.ok) {
      const fee = d.result?.penaltyCharged || 0;
      setToast({
        msg: fee > 0
          ? (lang === "hi" ? `बुकिंग रद्द हुई। ≤4 घंटे नियम के कारण वॉलेट से ₹${fee} काटे गए।` : `Booking cancelled. ₹${fee} deducted from wallet (cancelled ≤4 hrs before assigned slot).`)
          : (lang === "hi" ? "बुकिंग रद्द कर दी गई।" : "Booking cancelled."),
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Failed to cancel", type: "error" });
  };

  const respondSlotExtension = async (extId: number, jobId: number, accept: boolean) => {
    const res = await fetch(`/api/jobs/${jobId}/extend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "FARMER_RESPOND", extension_id: extId, accept }),
    });
    const d = await res.json();
    if (res.ok) {
      setToast({
        msg: accept
          ? (lang === "hi" ? "आपने समय विस्तार स्वीकार किया। प्रबंधक को सूचना भेजी गई।" : "Accepted slot extension. Manager has been notified.")
          : (lang === "hi" ? "आपने समय विस्तार अस्वीकार किया। प्रबंधक को सूचना भेजी गई।" : "Rejected slot extension. Manager has been notified."),
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Response failed", type: "error" });
  };

  const submitTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (topupForm.method === "RAZORPAY") {
      await startRazorpayFlow({
        purpose: "WALLET_TOPUP",
        amount: Number(topupForm.amount),
      });
      return;
    }
    const res = await fetch("/api/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "FARMER_TOPUP", amount: Number(topupForm.amount), description: topupForm.description }),
    });
    const d = await res.json();
    if (res.ok) {
      setTopupModal(false);
      setToast({ msg: lang === "hi" ? `वॉलेट में ₹${topupForm.amount} जोड़े गए! नया बैलेंस: ${formatINR(d.result.balanceAfter)}` : `Added ₹${topupForm.amount} to wallet! Balance: ${formatINR(d.result.balanceAfter)}`, type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Top-up failed", type: "error" });
  };

  const requestToolReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnReqModal) return;
    if (!returnPhotoFile) {
      setToast({ msg: lang === "hi" ? "कृपया वापसी से पहले उपकरण की फोटो अपलोड करें।" : "Please upload a photo of the tool before requesting return.", type: "error" });
      return;
    }
    const fd = new FormData();
    fd.append("file", returnPhotoFile);
    const upRes = await fetch("/api/upload", { method: "POST", body: fd });
    const upData = await upRes.json();
    if (!upRes.ok || !upData.file_url) {
      setToast({ msg: "Photo upload failed. Please retry.", type: "error" });
      return;
    }
    const res = await fetch("/api/tools/request-return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rental_id: returnReqModal.id, return_photo_url: upData.file_url, note: returnReqNote || undefined }),
    });
    const d = await res.json();
    if (res.ok) {
      setReturnReqModal(null);
      setReturnPhotoFile(null);
      setReturnReqNote("");
      setToast({
        msg: lang === "hi" ? "फोटो सहित वापसी अनुरोध प्रबंधक को भेज दिया गया है।" : "Return request with photo sent to Manager for review.",
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Failed", type: "error" });
  };

  const submitQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(queryForm),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setQueryForm({ subject: "", description: "" });
        setToast({ msg: lang === "hi" ? "प्रश्न प्रबंधक को भेज दिया गया" : "Query sent to Rental Manager", type: "success" });
        loadAll();
      } else {
        setToast({ msg: d.error || "Failed to send query. Please try again.", type: "error" });
      }
    } catch {
      setToast({ msg: "Network error. Could not send query.", type: "error" });
    }
  };

  const totalDue = invoices.reduce((s, i) => s + Number(i.balance_amount || 0), 0);
  const totalPaid = invoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
  const totalBilled = invoices.reduce((s, i) => s + Number(i.total_amount || 0), 0);
  const unpaidInvoices = invoices.filter((i) => i.status === "UNPAID" || i.status === "PARTIAL");
  const paidInvoices = invoices.filter((i) => i.status === "PAID");
  const totalAcres = fields.reduce((s, f) => s + Number(f.area_acres || 0), 0);
  const pendingVerify = jobs.filter((j) => j.status === "COMPLETED");
  const resolvedQueries = queries.filter((q) => q.status === "RESOLVED");
  const hasHarvesterDone = jobs.some((j) => j.category_code === "HARVESTER" && (j.status === "COMPLETED" || j.status === "VERIFIED"));

  return (
    <PortalShell
      roleTitle={lang === "hi" ? "किसान पोर्टल" : "Farmer Portal"}
      roleSubtitle={farmerProfile ? `${farmerProfile.farmer_code} · ${farmerProfile.village_name}` : "Dharti Agri Rentals"}
      userName={user.name}
      userEmail={user.email}
      navItems={FARMER_NAV.map((n) => ({
        ...n,
        badge: n.id === "verify" ? pendingVerify.length : n.id === "bills" ? unpaidInvoices.length : n.id === "queries" ? resolvedQueries.length : undefined,
      }))}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      lang={lang}
      onToggleLang={() => setLang((l) => (l === "hi" ? "en" : "hi"))}
      headerLeftOfLang={
        <button
          type="button"
          onClick={() => {
            setWalletTab("add");
            setTopupModal(true);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
            hasMinWallet
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
              : "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
          }`}
          title={lang === "hi" ? "वॉलेट खोलें" : "Open Wallet (Add Funds & History)"}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>{formatINR(wallet.balance)}</span>
        </button>
      }
    >
      {/* HOME */}
      {activeTab === "home" && (
        <div className="space-y-5">
          <div className="relative rounded-2xl overflow-hidden bg-forest-900 text-white shadow-card-3d">
            <img src="/images/hero-farm.jpg" alt="Soybean field" className="absolute inset-0 w-full h-full object-cover opacity-30" />
            <div className="relative z-10 p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-forest-800 border border-limeaccent-400/30 text-[11px] font-bold text-limeaccent-300">
                {farmerProfile?.farmer_code || "DHARTI"} · {farmerProfile?.village_name || "Indore"}
              </div>
              <h2 className="font-display font-bold text-2xl sm:text-3xl mt-2">
                {lang === "hi" ? `नमस्ते, ${user.name} जी` : `Welcome, ${user.name}`}
              </h2>
              <p className="text-xs sm:text-sm text-forest-100/80 mt-1 max-w-xl">
                {lang === "hi"
                  ? "अपने खेत सहेजें, एक क्लिक में मशीन बुक करें और सभी बिल GST ₹0 (कर-मुक्त) प्राप्त करें।"
                  : "Save your fields, book farm machinery with fair queue tracking, and pay GST-exempt bills."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setActiveTab("fields")} className="rounded-xl bg-forest-800 border border-forest-700 px-4 py-2.5 text-xs font-bold hover:bg-forest-700 transition">
                + {lang === "hi" ? "खेत जोड़ें" : "Add Field"}
              </button>
              <button onClick={() => setActiveTab("book")} className="dharti-btn-lime">
                <CalendarPlus className="w-4 h-4" /> {lang === "hi" ? "मशीन बुक करें" : "Book Equipment"}
              </button>
            </div>
            </div>
          </div>

          {hasHarvesterDone && (
            <div className="p-4 rounded-2xl bg-limeaccent-100 border border-limeaccent-300 text-forest-950 flex flex-wrap justify-between items-center gap-3 text-xs sm:text-sm font-semibold">
              <div className="flex items-center gap-2"><Sprout className="w-5 h-5 text-forest-700" />
                {lang === "hi" ? "हार्वेस्टर कटाई पूर्ण! अब स्ट्रॉ रीपर (₹1,200/एकड़) बुक करें।" : "Combine harvesting done! Book a Straw Reaper (₹1,200/acre) to collect fodder."}
              </div>
              <button
                onClick={() => {
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const sr = (meta.categories || []).find((c: any) => c.code === "STRAW_REAPER");
                  if (sr) setBookForm((p) => ({ ...p, category_id: String(sr.id) }));
                  setActiveTab("book");
                }}
                className="dharti-btn-primary text-xs py-1.5"
              >
                {lang === "hi" ? "स्ट्रॉ रीपर बुक करें" : "Book Straw Reaper"}
              </button>
            </div>
          )}

          {pendingVerify.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex justify-between items-center text-xs sm:text-sm font-semibold">
              <span>{lang === "hi" ? `${pendingVerify.length} कार्य आपकी पुष्टि के लिए तैयार हैं।` : `${pendingVerify.length} completed job(s) ready for your verification.`}</span>
              <button onClick={() => setActiveTab("verify")} className="underline font-bold">{lang === "hi" ? "अभी पुष्टि करें" : "Verify Now"}</button>
            </div>
          )}

          {extensions.filter((ex) => ex.status === "SENT_TO_FARMER").map((ex) => (
            <div key={ex.id} className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2 text-xs">
              <div className="font-bold text-sm">
                {lang === "hi" ? `स्लॉट समय विस्तार अनुरोध (${ex.next_booking_code || ex.job_code})` : `Slot Extension Request (${ex.next_booking_code || ex.job_code})`}
              </div>
              <div>{ex.manager_note || ex.operator_message} (+{ex.extra_minutes} mins)</div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={() => respondSlotExtension(ex.id, ex.job_id, true)} className="dharti-btn-primary text-xs py-2 px-3">
                  ✓ {lang === "hi" ? "ठीक है (स्वीकार करें)" : "Okay (Accept Delay)"}
                </button>
                <button onClick={() => respondSlotExtension(ex.id, ex.job_id, false)} className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs py-2 px-3">
                  ✗ {lang === "hi" ? "अस्वीकार करें (प्रबंधक को बताएं)" : "Reject Delay"}
                </button>
              </div>
            </div>
          ))}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label={lang === "hi" ? "सहेजे गए खेत" : "Saved Fields"} value={fields.length} sublabel={lang === "hi" ? `कुल ${totalAcres.toFixed(2)} एकड़` : `${totalAcres.toFixed(2)} acres total`} icon={LandPlot} accent="forest" />
            <StatCard label={lang === "hi" ? "मेरा वॉलेट बैलेंस" : "Wallet Balance"} value={formatINR(wallet.balance)} sublabel={wallet.balance >= 3000 ? (lang === "hi" ? "बुकिंग के लिए तैयार" : "Eligible to book") : (lang === "hi" ? "न्यूनतम ₹3,000 आवश्यक" : "Min ₹3,000 required")} icon={CreditCard} accent={wallet.balance >= 3000 ? "lime" : "red"} />
            <StatCard label={lang === "hi" ? "मेरी बुकिंग" : "My Bookings"} value={bookings.length} sublabel={lang === "hi" ? `${bookings.filter((b) => b.status === "QUEUED").length} कतार में` : `${bookings.filter((b) => b.status === "QUEUED").length} in queue`} icon={Tractor} accent="forest" />
            <StatCard label={lang === "hi" ? "बकाया राशि" : "Balance Due"} value={formatINR(totalDue)} sublabel={lang === "hi" ? "GST ₹0 (कर-मुक्त)" : "GST ₹0 Exempt"} icon={ReceiptText} accent="earth" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="dharti-card p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="font-display font-bold text-sm text-forest-900">{lang === "hi" ? "ताज़ा बुकिंग" : "Recent Bookings"}</h3>
                <button onClick={() => setActiveTab("bookings")} className="text-xs font-bold text-forest-700 inline-flex items-center gap-1 hover:underline">{lang === "hi" ? "सभी देखें" : "View all"} <ArrowRight className="w-3 h-3" /></button>
              </div>
              {bookings.length === 0 ? (
                <EmptyState title={lang === "hi" ? "कोई बुकिंग नहीं" : "No bookings yet"} description={lang === "hi" ? "पहले अपना खेत जोड़ें और मशीन बुक करें।" : "Add a field first, then book your first machine."} />
              ) : bookings.slice(0, 3).map((b) => (
                <div key={b.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 text-xs">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="font-mono font-bold text-forest-800">{b.booking_code}</span> · {lang === "hi" ? "कतार" : "Queue"} <b>#{b.queue_position}</b>
                      <div className="font-semibold text-charcoal-900 mt-0.5">{lang === "hi" ? b.category_name_hi : b.category_name} — {b.field_name}</div>
                    </div>
                    <LocalizedBadge status={b.job_status || b.status} lang={lang} />
                  </div>
                  <BookingStepper status={b.job_status || b.status} lang={lang} />
              {(b.status === "QUEUED" || b.status === "ALLOCATED") && !["IN_PROGRESS", "PAUSED", "COMPLETED", "VERIFIED"].includes(b.job_status) && (
                <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                  <span className="text-[10px] text-charcoal-500">
                    {b.status === "ALLOCATED"
                      ? (lang === "hi" ? "आवंटित स्लॉट ≤4 घंटे पहले रद्द करने पर ₹150 वॉलेट से कटेंगे।" : "Cancelling an assigned slot ≤4 hrs before time deducts ₹150 from wallet.")
                      : ""}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => {
                        setRescheduleModal(b);
                        setRescheduleForm({
                          new_date: b.preferred_date || new Date().toISOString().slice(0, 10),
                          new_time: b.preferred_time || "07:00",
                          new_end_time: b.preferred_end_time || "09:30",
                          reason: "",
                        });
                      }}
                      className="rounded-lg border border-forest-400 text-forest-800 bg-forest-50 hover:bg-forest-100 px-3 py-1 font-bold text-[11px]"
                    >
                      {lang === "hi" ? "समय बदलें (Reschedule)" : "Reschedule"}
                    </button>
                    <button onClick={() => cancelBooking(b.id)} className="rounded-lg border border-red-300 text-red-700 hover:bg-red-50 px-3 py-1 font-bold text-[11px]">
                      {lang === "hi" ? "बुकिंग रद्द करें" : "Cancel Booking"}
                    </button>
                  </div>
                </div>
              )}
                </div>
              ))}
            </div>

            <div className="dharti-card p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="font-display font-bold text-sm text-forest-900">{lang === "hi" ? "मशीन किराया दरें" : "Standard Rental Rates"}</h3>
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">{lang === "hi" ? "GST ₹0 कर-मुक्त" : "GST ₹0 Exempt"}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.categories || []).map((c: any) => (
                  <button
                    key={c.id}
                    onClick={() => { setBookForm((p) => ({ ...p, category_id: String(c.id) })); setActiveTab("book"); }}
                    className="rounded-xl overflow-hidden border border-cream-300 bg-cream-50 hover:border-forest-500 text-left transition group"
                  >
                    <div className="h-24 w-full overflow-hidden bg-forest-900">
                      <img src={EQUIPMENT_IMAGES[c.code] || "/images/tractor.jpg"} alt={c.name} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                    </div>
                    <div className="p-3">
                      <div className="font-bold text-forest-900">{lang === "hi" ? c.name_hi : c.name}</div>
                      <div className="font-display font-extrabold text-base text-forest-700 mt-0.5">₹{c.default_rate}<span className="text-[11px] font-normal text-charcoal-500"> / {unitLabel(c.billing_unit, lang)}</span></div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MY FIELDS */}
      {activeTab === "fields" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={submitField} className="dharti-card p-5 space-y-3.5 h-fit">
            <h3 className="font-display font-bold text-base text-forest-900">{lang === "hi" ? "नया खेत जोड़ें" : "Save New Field"}</h3>
            <div><label className="dharti-label">{lang === "hi" ? "खेत का नाम" : "Field Name"}</label><input className="dharti-input" required value={fieldForm.field_name} onChange={(e) => setFieldForm({ ...fieldForm, field_name: e.target.value })} placeholder={lang === "hi" ? "उदा: नदी वाला खेत" : "e.g. North River Plot"} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="dharti-label">{lang === "hi" ? "गांव" : "Village"}</label><select className="dharti-input" value={fieldForm.village_id} onChange={(e) => setFieldForm({ ...fieldForm, village_id: e.target.value })}>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.villages || []).map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select></div>
              <div><label className="dharti-label">{lang === "hi" ? "फसल" : "Crop"}</label><select className="dharti-input" value={fieldForm.crop_id} onChange={(e) => setFieldForm({ ...fieldForm, crop_id: e.target.value })}>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.crops || []).map((c: any) => <option key={c.id} value={c.id}>{lang === "hi" ? c.name_hi : c.name}</option>)}
              </select></div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div><label className="dharti-label">{lang === "hi" ? "क्षेत्रफल" : "Area"}</label><input className="dharti-input" type="number" step="0.01" required value={fieldForm.area_value} onChange={(e) => setFieldForm({ ...fieldForm, area_value: e.target.value })} /></div>
              <div><label className="dharti-label">{lang === "hi" ? "इकाई" : "Unit"}</label><select className="dharti-input" value={fieldForm.input_unit} onChange={(e) => setFieldForm({ ...fieldForm, input_unit: e.target.value })}><option value="BIGHA">{lang === "hi" ? "बीघा" : "Bigha"}</option><option value="ACRE">{lang === "hi" ? "एकड़" : "Acre"}</option></select></div>
              <div><label className="dharti-label">{lang === "hi" ? "गुणांक" : "Factor"}</label><input className="dharti-input" type="number" step="0.001" value={fieldForm.custom_bigha_factor} onChange={(e) => setFieldForm({ ...fieldForm, custom_bigha_factor: e.target.value })} /></div>
            </div>
            <div className="p-3 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs font-semibold text-forest-900">
              {lang === "hi" ? "सहेजा जाएगा (एकड़):" : "Stored permanently as:"} {fieldForm.area_value ? (Number(fieldForm.area_value) * (fieldForm.input_unit === "BIGHA" ? Number(fieldForm.custom_bigha_factor || 0.625) : 1)).toFixed(3) : "0"} {lang === "hi" ? "एकड़" : "acres"}
            </div>
            <button type="submit" className="dharti-btn-primary w-full"><Plus className="w-4 h-4" /> {lang === "hi" ? "खेत सहेजें" : "Save Field"}</button>
          </form>

          <div className="dharti-card p-5 lg:col-span-2 space-y-3">
            <h3 className="font-display font-bold text-sm text-forest-900">{lang === "hi" ? "मेरे सहेजे गए खेत" : "Saved Fields"} ({fields.length})</h3>
            {fields.length === 0 ? <EmptyState title={lang === "hi" ? "अभी कोई खेत नहीं जुड़ा" : "No fields saved yet"} description={lang === "hi" ? "बीघा-से-एकड़ रूपांतरण के साथ अपना खेत एक बार सहेजें।" : "Save your plot once with Bigha-to-Acre conversion and reuse it for every future booking."} /> : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fields.map((fl) => (
                  <div key={fl.id} className="p-4 rounded-xl bg-cream-50 border border-cream-200 text-xs flex flex-col justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-base text-forest-900">{fl.field_name}</div>
                      <div className="text-charcoal-600 mt-0.5">{fl.village_name} · {lang === "hi" ? fl.crop_name_hi : fl.crop_name}</div>
                    </div>
                    <div className="pt-2 border-t border-cream-200 flex justify-between items-center">
                      <span className="font-bold text-forest-800">{fl.area_acres} {lang === "hi" ? "एकड़" : "acres"}</span>
                      <span className="text-[11px] text-charcoal-500">({fl.original_input_value} {fl.input_unit === "BIGHA" ? (lang === "hi" ? "बीघा" : "Bigha") : (lang === "hi" ? "एकड़" : "Acre")})</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BOOK EQUIPMENT */}
      {activeTab === "book" && (
        <div className="max-w-3xl space-y-4">
          {lastConfirmHi && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-950 font-medium leading-relaxed">
              <div className="font-bold text-emerald-800 mb-1">
                {lang === "hi" ? "✓ बुकिंग पुष्टि:" : "✓ Booking Confirmed:"}
              </div>
              {lang === "hi" ? lastConfirmHi : "Your booking request has been saved to the fair queue. View queue status under My Bookings."}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {(meta.categories || []).map((c: any) => {
              const selected = String(c.id) === bookForm.category_id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCustomEndTime(null);
                    setBookForm({ ...bookForm, category_id: String(c.id) });
                  }}
                  className={`rounded-2xl overflow-hidden border text-left transition ${
                    selected ? "bg-forest-900 text-white border-forest-900 shadow-card-3d ring-2 ring-limeaccent-400" : "bg-white border-cream-300 hover:border-forest-400"
                  }`}
                >
                  <img src={EQUIPMENT_IMAGES[c.code] || "/images/tractor.jpg"} alt={c.name} className="w-full h-24 object-cover" />
                  <div className="p-3">
                    <div className={`text-xs font-bold ${selected ? "text-limeaccent-300" : "text-forest-900"}`}>{lang === "hi" ? c.name_hi : c.name}</div>
                    <div className="font-display font-extrabold text-lg mt-0.5">₹{c.default_rate}</div>
                    <div className={`text-[10px] ${selected ? "text-forest-200" : "text-charcoal-500"}`}>
                      {lang === "hi" ? `प्रति ${unitLabel(c.billing_unit, lang)} · GST ₹0` : `per ${unitLabel(c.billing_unit, lang)} · GST ₹0`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <form onSubmit={submitBooking} className="dharti-card p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-forest-900">
              {selectedCat ? `${lang === "hi" ? selectedCat.name_hi : selectedCat.name} — ${lang === "hi" ? "बुकिंग विवरण" : "Booking Details"}` : (lang === "hi" ? "बुकिंग विवरण" : "Booking Details")}
            </h3>
            {fields.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex justify-between items-center">
                <span>{lang === "hi" ? "बुकिंग से पहले कृपया अपना खेत जोड़ें।" : "Please save at least one field before booking equipment."}</span>
                <button type="button" onClick={() => setActiveTab("fields")} className="dharti-btn-primary text-xs py-1.5">{lang === "hi" ? "खेत जोड़ें" : "Add Field"}</button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="dharti-label">{lang === "hi" ? "गांव" : "Village"}</label>
                    <select
                      className="dharti-input"
                      value={bookForm.village_id}
                      onChange={(e) => {
                        const vid = e.target.value;
                        const matching = vid ? fields.filter((fl) => String(fl.village_id) === vid) : fields;
                        setAddMoreFields(false);
                        setCustomEndTime(null);
                        setBookForm({
                          ...bookForm,
                          village_id: vid,
                          field_ids: matching[0] ? [String(matching[0].id)] : [],
                        });
                      }}
                    >
                      <option value="">{lang === "hi" ? "सभी गांव" : "All Villages"}</option>
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {(meta.villages || []).map((v: any) => (
                        <option key={v.id} value={v.id}>{v.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="dharti-label">{lang === "hi" ? "खेत चुनें" : "Select Field"}</label>
                    {filteredBookFields.length === 0 ? (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                        <span>{lang === "hi" ? "इस गांव में कोई खेत नहीं" : "No saved field here"}</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (bookForm.village_id) setFieldForm((p) => ({ ...p, village_id: bookForm.village_id }));
                            setActiveTab("fields");
                          }}
                          className="font-bold underline shrink-0"
                        >
                          + {lang === "hi" ? "जोड़ें" : "Add"}
                        </button>
                      </div>
                    ) : (
                      <select
                        className="dharti-input"
                        required
                        value={bookForm.field_ids[0] || ""}
                        onChange={(e) => {
                          const primaryId = e.target.value;
                          setAddMoreFields(false);
                          setCustomEndTime(null);
                          setBookForm({ ...bookForm, field_ids: primaryId ? [primaryId] : [] });
                        }}
                      >
                        {filteredBookFields.map((fl) => {
                          const running = isFieldRunning(fl.id);
                          return (
                            <option key={fl.id} value={fl.id}>
                              {fl.field_name} ({fl.area_acres} ac · {fl.village_name}){running ? " — Running" : ""}
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </div>
                  <div>
                    <label className="dharti-label">{lang === "hi" ? "पसंदीदा तारीख" : "Preferred Date"}</label>
                    <input className="dharti-input" type="date" required value={bookForm.preferred_date} onChange={(e) => setBookForm({ ...bookForm, preferred_date: e.target.value })} />
                  </div>
                </div>

                {(() => {
                  const primaryField = selectedFields[0];
                  const sameVillageOthers = primaryField
                    ? fields.filter((fl) =>
                        String(fl.id) !== String(primaryField.id) &&
                        String(fl.village_id) === String(primaryField.village_id)
                      )
                    : [];
                  if (sameVillageOthers.length === 0) return null;
                  return (
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-forest-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={addMoreFields}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAddMoreFields(checked);
                            if (!checked && primaryField) {
                              setBookForm((p) => ({ ...p, field_ids: [String(primaryField.id)] }));
                            }
                          }}
                          className="w-4 h-4 accent-forest-700"
                        />
                        {lang === "hi"
                          ? `+ इसी गांव (${primaryField.village_name}) में एक और खेत जोड़ें`
                          : `+ Add another field in ${primaryField.village_name} (same equipment)`}
                      </label>

                      {addMoreFields && (
                        <div className="p-3 rounded-xl bg-cream-50 border border-cream-200 space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {sameVillageOthers.map((fl) => {
                              const fid = String(fl.id);
                              const checked = bookForm.field_ids.includes(fid);
                              const running = isFieldRunning(fl.id);
                              return (
                                <label
                                  key={fl.id}
                                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition ${
                                    checked
                                      ? "bg-forest-900 text-white border-forest-900 cursor-pointer"
                                      : running
                                        ? "bg-red-50 border-red-200 text-red-900 opacity-70 cursor-not-allowed"
                                        : "bg-white border-cream-300 hover:border-forest-500 text-charcoal-900 cursor-pointer"
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      disabled={!!running && !checked}
                                      checked={checked}
                                      onChange={(e) => {
                                        if (running && e.target.checked) return;
                                        const next = e.target.checked
                                          ? [...bookForm.field_ids, fid]
                                          : bookForm.field_ids.filter((id) => id !== fid);
                                        setCustomEndTime(null);
                                        setBookForm({ ...bookForm, field_ids: next });
                                      }}
                                      className="w-4 h-4 accent-lime-400 shrink-0 disabled:cursor-not-allowed"
                                    />
                                    <span className="truncate font-semibold">{fl.field_name}</span>
                                  </div>
                                  <span className={`text-[11px] shrink-0 ${checked ? "text-limeaccent-300" : "text-charcoal-500"}`}>
                                    {fl.area_acres} ac{running ? " (Running)" : ""}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                          {selectedFields.length > 1 && (
                            <div className="text-[11px] font-semibold text-forest-800">
                              {lang === "hi"
                                ? `चयनित: ${selectedFields.length} खेत (${totalSelectedAcres} एकड़) — एक ही ${selectedCat?.name_hi || "मशीन"} लगातार कार्य करेगी।`
                                : `Selected: ${selectedFields.length} fields (${totalSelectedAcres} ac total) — same ${selectedCat?.name || "machine"} will work consecutively.`}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div>
                    <label className="dharti-label">{lang === "hi" ? "प्रारंभ समय" : "Start Time"}</label>
                    <input
                      className="dharti-input"
                      type="time"
                      required
                      value={bookForm.start_time}
                      onChange={(e) => {
                        setCustomEndTime(null);
                        setBookForm({ ...bookForm, start_time: e.target.value });
                      }}
                    />
                  </div>
                  <div>
                    <label className="dharti-label">{lang === "hi" ? "समाप्ति समय" : "End Time"}</label>
                    <input
                      className="dharti-input font-semibold text-forest-900"
                      type="time"
                      required
                      value={estEndTime}
                      onChange={(e) => setCustomEndTime(e.target.value || null)}
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs font-semibold text-forest-900 flex items-center justify-between gap-2">
                    <span>
                      {lang === "hi"
                        ? `${totalSelectedAcres} एकड़: ~${estDurationHrs} घंटे (${bookForm.start_time} → ${estEndTime})`
                        : `Est. for ${totalSelectedAcres} ac: ~${estDurationHrs} hrs (${bookForm.start_time} → ${estEndTime})`}
                    </span>
                    {customEndTime && (
                      <button
                        type="button"
                        onClick={() => setCustomEndTime(null)}
                        className="text-[10px] font-bold underline text-forest-700 shrink-0"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {availabilityPred && (
                  <div className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    availabilityPred.availableNow
                      ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                      : "bg-amber-50 border-amber-300 text-amber-950"
                  }`}>
                    <div>
                      {availabilityPred.availableNow ? (
                        <span>
                          <b>{lang === "hi" ? "मशीन उपलब्धता (कार्य-आधारित):" : "Work-Based Availability:"}</b>{" "}
                          {availabilityPred.freeCount} / {availabilityPred.totalCount}{" "}
                          {lang === "hi" ? "मशीनें कार्य के लिए तैयार हैं" : "machines ready for next task"}{" "}
                          ({bookForm.start_time} → {estEndTime})
                          {availabilityPred.queueCount > 0 && ` · ${availabilityPred.queueCount} ${lang === "hi" ? "कतार में" : "in queue"}`}
                        </span>
                      ) : (
                        <span>
                          <b>{lang === "hi" ? "प्रतीक्षा सूची पूर्वानुमान:" : "Work Queue Prediction:"}</b>{" "}
                          {lang === "hi"
                            ? `सभी ${availabilityPred.totalCount} मशीनें कार्य पर हैं। वर्तमान कार्य पूर्ण होने पर उपलब्धता: ${availabilityPred.expectedDate} को ~${availabilityPred.expectedAvailableTime}`
                            : `All ${availabilityPred.totalCount} machines currently on tasks. Next machine frees up after task completion (~${availabilityPred.expectedAvailableTime} on ${availabilityPred.expectedDate})`}
                        </span>
                      )}
                    </div>
                    {!availabilityPred.availableNow && (
                      <button
                        type="button"
                        onClick={() => setBookForm((p) => ({
                          ...p,
                          preferred_date: availabilityPred.expectedDate,
                          start_time: availabilityPred.expectedAvailableTime,
                        }))}
                        className="dharti-btn-primary text-xs py-1 px-2.5 shrink-0"
                      >
                        {lang === "hi" ? `${availabilityPred.expectedAvailableTime} चुनें` : `Use ${availabilityPred.expectedAvailableTime}`}
                      </button>
                    )}
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 space-y-2">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <label className="dharti-label mb-0 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-forest-700" />
                      {lang === "hi" ? "सरपंच / ग्राम समूह बुकिंग (वैकल्पिक)" : "Sarpanch / Village Group Booking (Optional)"}
                    </label>
                    <button type="button" onClick={() => setGroupModal(true)} className="text-xs font-bold text-forest-700 hover:underline">
                      + {lang === "hi" ? "नया समूह बनाएं" : "Create Group"}
                    </button>
                  </div>
                  <select className="dharti-input" value={bookForm.group_id} onChange={(e) => setBookForm({ ...bookForm, group_id: e.target.value })}>
                    <option value="">{lang === "hi" ? "व्यक्तिगत बुकिंग (कोई समूह नहीं)" : "Individual Booking (No Group)"}</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.group_code} · {g.title} ({g.village_name} · {g.discount_pct}% {lang === "hi" ? "छूट" : "off"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="dharti-label">{lang === "hi" ? "नोट्स (वैकल्पिक)" : "Notes (Optional)"}</label>
                  <input className="dharti-input" value={bookForm.notes} onChange={(e) => setBookForm({ ...bookForm, notes: e.target.value })} placeholder={lang === "hi" ? "सुबह का समय, कुएं के पास वाला रास्ता..." : "Morning slot preferred, landmark near well..."} />
                </div>

                {activeRunningOnField && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-semibold">
                    {lang === "hi"
                      ? `यह मशीन (${selectedCat?.name_hi}) पहले से चयनित खेत पर आवंटित / चल रही है (${activeRunningOnField.booking_code})। कार्य पूरा होने तक नई बुकिंग नहीं की जा सकती।`
                      : `${selectedCat?.name} is already assigned or running on a selected field (${activeRunningOnField.booking_code}). Uncheck that field or wait until it completes.`}
                  </div>
                )}

                {!hasMinWallet && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>
                      {lang === "hi"
                        ? `बुकिंग के लिए वॉलेट में न्यूनतम ₹2,000 होना आवश्यक है (वर्तमान: ${formatINR(wallet.balance)})।`
                        : `Minimum ₹2,000 wallet balance is required to book equipment (current: ${formatINR(wallet.balance)}).`}
                    </span>
                    <button type="button" onClick={() => setTopupModal(true)} className="dharti-btn-primary text-xs py-1 px-3">
                      + {lang === "hi" ? "रिचार्ज करें" : "Top Up Wallet"}
                    </button>
                  </div>
                )}

                <button type="submit" disabled={bookingSubmitting || !!activeRunningOnField || !hasMinWallet} className="dharti-btn-lime w-full py-3.5 text-sm disabled:opacity-60 disabled:cursor-not-allowed">
                  {bookingSubmitting
                    ? (lang === "hi" ? "दर्ज किया जा रहा है..." : "Submitting...")
                    : activeRunningOnField
                      ? (lang === "hi" ? "इस खेत पर मशीन पहले से चल रही है" : "Equipment Already Running on This Field")
                      : (lang === "hi" ? "बुकिंग कतार में दर्ज करें" : "Submit Booking to Fair Queue")}
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* MY BOOKINGS & QUEUE */}
      {activeTab === "bookings" && (
        <div className="space-y-3">
          {bookings.length === 0 ? (
            <EmptyState
              title={lang === "hi" ? "कोई बुकिंग नहीं मिली" : "No bookings yet"}
              description={lang === "hi" ? "लाइव कतार और ऑपरेटर देखने के लिए मशीन बुक करें।" : "Book a tractor, seed drill, harvester, or straw reaper to see live queue position and assigned operator."}
              action={<button onClick={() => setActiveTab("book")} className="dharti-btn-lime text-xs">{lang === "hi" ? "मशीन बुक करें" : "Book Equipment"}</button>}
            />
          ) : bookings.map((b) => (
            <div key={b.id} className="dharti-card p-5 text-xs space-y-2.5">
              <div className="flex flex-wrap justify-between items-start gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-forest-800">{b.booking_code}</span>
                    <span className="px-2 py-0.5 rounded-full bg-forest-100 text-forest-900 font-bold text-[10px]">{lang === "hi" ? `कतार #${b.queue_position}` : `Queue #${b.queue_position}`}</span>
                  </div>
                  <div className="font-display font-bold text-base text-charcoal-900 mt-1">{lang === "hi" ? b.category_name_hi : b.category_name} — {b.field_name} ({b.area_acres} {lang === "hi" ? "एकड़" : "ac"})</div>
                  <div className="text-charcoal-500 mt-0.5">{lang === "hi" ? "तिथि" : "Date"}: {b.preferred_date} · {lang === "hi" ? "अनुमानित" : "Estimate"}: <b>{formatINR(b.estimated_amount)}</b> (GST ₹0)</div>
                  {b.notes && <div className="text-[11px] font-semibold text-forest-800 mt-0.5">{b.notes}</div>}
                  {b.allocated_asset_code && (
                    <div className="text-forest-800 font-semibold mt-1">{lang === "hi" ? "आवंटित" : "Assigned"}: {b.allocated_asset_code} · {lang === "hi" ? "ऑपरेटर" : "Operator"}: {b.allocated_operator_name} ({b.allocated_operator_phone})</div>
                  )}
                  {(() => {
                    const linkedJob = jobs.find((j) => j.booking_id === b.id);
                    const jNotes = String(linkedJob?.notes || "");
                    if (jNotes.includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(linkedJob?.status)) {
                      return (
                        <div className="mt-1.5 inline-block px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 font-semibold text-[11px]">
                          {lang === "hi"
                            ? "⚠ ऑपरेटर को अचानक जाना पड़ा — प्रबंधक नया विकल्प ऑपरेटर नियुक्त कर रहे हैं।"
                            : "⚠ Operator had to leave — Manager is assigning a substitute operator."}
                        </div>
                      );
                    }
                    const handover = jNotes.match(/\[HANDOVER:\s*([^\]]+)\]/);
                    if (handover) {
                      return (
                        <div className="mt-1.5 inline-block px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-semibold text-[11px]">
                          {lang === "hi" ? "⇄ ऑपरेटर बदलाव:" : "⇄ Operator Handover:"} {linkedJob?.operator_name || b.allocated_operator_name}
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>
                <LocalizedBadge status={b.job_status || b.status} lang={lang} />
              </div>
              <BookingStepper status={b.job_status || b.status} lang={lang} />
              {(b.status === "QUEUED" || b.status === "ALLOCATED") && !["IN_PROGRESS", "PAUSED", "COMPLETED", "VERIFIED"].includes(b.job_status) && (
                <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                  <span className="text-[10px] text-charcoal-500">
                    {b.status === "ALLOCATED"
                      ? (lang === "hi" ? "आवंटित स्लॉट ≤4 घंटे पहले रद्द करने पर ₹150 वॉलेट से कटेंगे।" : "Cancelling an assigned slot ≤4 hrs before time deducts ₹150 from wallet.")
                      : ""}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => {
                        setRescheduleModal(b);
                        setRescheduleForm({
                          new_date: b.preferred_date || new Date().toISOString().slice(0, 10),
                          new_time: b.preferred_time || "07:00",
                          new_end_time: b.preferred_end_time || "09:30",
                          reason: "",
                        });
                      }}
                      className="rounded-lg border border-forest-400 text-forest-800 bg-forest-50 hover:bg-forest-100 px-3 py-1 font-bold text-[11px]"
                    >
                      {lang === "hi" ? "समय बदलें (Reschedule)" : "Reschedule"}
                    </button>
                    <button onClick={() => cancelBooking(b.id)} className="rounded-lg border border-red-300 text-red-700 hover:bg-red-50 px-3 py-1 font-bold text-[11px]">
                      {lang === "hi" ? "बुकिंग रद्द करें" : "Cancel Booking"}
                    </button>
                  </div>
                </div>
              )}
              {lang === "hi" && b.hindi_confirmation && (
                <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-forest-900 text-[11px]">{b.hindi_confirmation}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* VERIFY WORK */}
      {activeTab === "verify" && (
        <div className="space-y-3">
          {jobs.length === 0 ? (
            <EmptyState title={lang === "hi" ? "पुष्टि के लिए कोई कार्य नहीं है" : "No jobs ready for verification"} description={lang === "hi" ? "ऑपरेटर कार्य पूर्ण करने के बाद बिल बनाने हेतु यहाँ पुष्टि करें।" : "Once an operator completes work on your field, confirm hours and acreage here to generate your GST-exempt bill."} />
          ) : jobs.map((j) => (
            <div key={j.id} className="dharti-card p-5 text-xs space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <div className="font-mono font-bold text-forest-800">{j.job_code} · {j.asset_code}</div>
                  <div className="font-display font-bold text-base text-charcoal-900 mt-0.5">{lang === "hi" ? j.category_name_hi : j.category_name} — {j.field_name}</div>
                  <div className="text-charcoal-600 mt-1">
                    {lang === "hi"
                      ? <>कार्य समय: <b>{j.actual_hours} घंटे</b> · मिट्टी में फंसा समय (अलग): <b>{j.stuck_hours} घंटे</b> · डीजल: <b>{j.diesel_liters} लीटर</b> · क्षेत्र: <b>{j.area_covered_acres} एकड़</b></>
                      : <>Working hrs: <b>{j.actual_hours}</b> · Stuck excluded: <b>{j.stuck_hours} hrs</b> · Diesel: <b>{j.diesel_liters} L</b> · Area: <b>{j.area_covered_acres} ac</b></>}
                  </div>
                  {j.invoice_no && (
                    <div className="mt-1.5 text-forest-900 font-semibold">
                      {lang === "hi" ? `बिल ${j.invoice_no}: ` : `Bill ${j.invoice_no}: `}
                      <b>{formatINR(j.invoice_total)}</b> · {lang === "hi" ? "बकाया" : "Due"}: <b className="text-red-700">{formatINR(j.invoice_balance)}</b>
                    </div>
                  )}
                </div>
                <LocalizedBadge status={j.status} lang={lang} />
              </div>
              {j.evidence?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-forest-900">
                    {lang === "hi" ? "ऑपरेटर द्वारा अपलोड फोटो (देखने के लिए क्लिक करें):" : "Field Photos from Operator (Click to review full size):"}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {j.evidence.map((ev: any) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setPreviewPhoto({ url: ev.file_url, caption: ev.caption || ev.evidence_type })}
                        className="group relative rounded-xl overflow-hidden border border-cream-300 hover:border-forest-600 transition"
                      >
                        <img src={ev.file_url} alt={ev.caption || "Field evidence"} className="w-full h-24 object-cover group-hover:scale-105 transition" />
                        <div className="absolute bottom-0 inset-x-0 bg-forest-950/70 text-white text-[10px] font-semibold px-1.5 py-0.5 truncate">
                          {ev.evidence_type}{ev.caption ? ` · ${ev.caption}` : ""}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(j.status === "COMPLETED" || j.status === "VERIFIED" || String(j.notes || "").includes("[COMPLETION_REQUESTED:") || (j.evidence?.length > 0 && j.status !== "CANCELLED")) && (
                <div className="flex flex-wrap gap-2">
                  {j.invoice_id && Number(j.invoice_balance || 0) > 0 && (
                    <button
                      onClick={() => {
                        setPayModal({ id: j.invoice_id, invoice_no: j.invoice_no, balance: j.invoice_balance });
                        setGeneratedOtp(null);
                        setPayForm({ amount: String(j.invoice_balance), method: wallet.balance >= Number(j.invoice_balance) ? "WALLET" : "UPI", upi_ref: "", cashRecipient: "OPERATOR" });
                      }}
                      className="dharti-btn-lime text-xs py-2.5 flex-1"
                    >
                      <CreditCard className="w-3.5 h-3.5" /> {lang === "hi" ? `अभी भुगतान करें (${formatINR(j.invoice_balance)})` : `Pay Now (${formatINR(j.invoice_balance)})`}
                    </button>
                  )}
                  {j.status !== "VERIFIED" && j.status !== "CANCELLED" && (
                    <>
                      <button onClick={() => confirmJob(j.id, "CONFIRMED")} className="dharti-btn-primary text-xs py-2.5">
                        ✓ {lang === "hi" ? "फोटो व कार्य स्वीकार करें" : "Accept Photo & Work"}
                      </button>
                      <button onClick={() => setReworkModal({ jobId: j.id, jobCode: j.job_code, comment: "" })} className="dharti-btn-secondary text-xs py-2.5 text-red-700 border-red-200">
                        {lang === "hi" ? "समस्या / टिप्पणी भेजें (ऑपरेटर को)" : "Raise Issue / Comment to Operator"}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* BILLS & PAYMENTS */}
      {activeTab === "bills" && (
        <div className="space-y-4">
          <div className="dharti-card p-5 bg-forest-900 text-white flex flex-wrap justify-between items-center gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-limeaccent-300">{lang === "hi" ? "किसान वॉलेट" : "Farmer Wallet"}</div>
              <div className="font-display font-extrabold text-3xl mt-0.5">{formatINR(wallet.balance)}</div>
              <div className="text-xs text-forest-100/80 mt-0.5">
                {lang === "hi" ? "उपकरण बुक करने के लिए न्यूनतम ₹3,000 बैलेंस आवश्यक" : "Minimum ₹3,000 balance required to book equipment"}
              </div>
            </div>
            <button onClick={() => setTopupModal(true)} className="dharti-btn-lime text-xs py-2.5 px-4">
              + {lang === "hi" ? "वॉलेट में पैसे जोड़ें (UPI)" : "Add Money (UPI)"}
            </button>
          </div>
          {walletTxns.length > 0 && (
            <div className="dharti-card p-4 space-y-1.5">
              <div className="text-xs font-bold text-forest-900 mb-1">{lang === "hi" ? "वॉलेट लेनदेन इतिहास" : "Wallet Transactions"}</div>
              {walletTxns.slice(0, 6).map((t) => (
                <div key={t.id} className="flex justify-between items-center text-xs py-1.5 border-b border-cream-200 last:border-0">
                  <div>
                    <span className="font-semibold text-charcoal-800">{t.description}</span>
                    <span className="text-[10px] text-charcoal-500 ml-2">{formatDateTime(t.created_at)}</span>
                  </div>
                  <span className={`font-bold ${t.txn_type === "DEBIT" || t.txn_type === "WITHDRAWAL" ? "text-red-700" : "text-emerald-700"}`}>
                    {t.txn_type === "DEBIT" || t.txn_type === "WITHDRAWAL" ? "-" : "+"}{formatINR(t.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label={lang === "hi" ? "कुल बिल राशि" : "Total Billed"} value={formatINR(totalBilled)} sublabel={lang === "hi" ? `${invoices.length} बिल · GST ₹0` : `${invoices.length} invoices · GST ₹0`} icon={ReceiptText} accent="forest" />
            <StatCard label={lang === "hi" ? "भुगतान किया गया" : "Total Paid"} value={formatINR(totalPaid)} sublabel={lang === "hi" ? `${paidInvoices.length} भुगतान पूर्ण` : `${paidInvoices.length} paid bills`} icon={CheckCircle2} accent="lime" />
            <StatCard label={lang === "hi" ? "कुल बकाया (Dues)" : "Pending Dues"} value={formatINR(totalDue)} sublabel={lang === "hi" ? `${unpaidInvoices.length} अदत्त / आंशिक बिल` : `${unpaidInvoices.length} unpaid / partial`} icon={CreditCard} accent="earth" />
          </div>

          <div className="flex flex-wrap gap-2">
            {(["ALL", "UNPAID", "PAID"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setBillFilter(f)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                  billFilter === f ? "bg-forest-800 text-limeaccent-300 border-forest-800" : "bg-white text-charcoal-700 border-cream-300 hover:bg-cream-200"
                }`}
              >
                {f === "ALL" ? (lang === "hi" ? `सभी (${invoices.length})` : `All (${invoices.length})`)
                  : f === "UNPAID" ? (lang === "hi" ? `अदत्त / बकाया (${unpaidInvoices.length})` : `Not Paid / Dues (${unpaidInvoices.length})`)
                    : (lang === "hi" ? `भुगतान पूर्ण (${paidInvoices.length})` : `Paid (${paidInvoices.length})`)}
              </button>
            ))}
          </div>

          {pendingCashOtps.length > 0 && (
            <div className="dharti-card p-4 bg-amber-50 border-amber-300 space-y-2">
              <div className="font-display font-bold text-sm text-amber-950">
                {lang === "hi" ? "लंबित नकद भुगतान OTP (सत्यापन हेतु दिखाएं)" : "Active Cash Payment OTPs (Share to Confirm Payment)"}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {pendingCashOtps.map((o) => (
                  <div key={o.id} className="p-3 rounded-xl bg-white border border-amber-200 flex justify-between items-center text-xs">
                    <div>
                      <div className="font-mono font-bold text-forest-900">{o.invoice_no} · {formatINR(o.amount)}</div>
                      <div className="text-charcoal-600">
                        {lang === "hi" ? "प्राप्तकर्ता:" : "Pay to:"} <b>{o.recipient_role === "OPERATOR" ? (o.operator_name || (lang === "hi" ? "ऑपरेटर" : "Operator")) : (lang === "hi" ? "प्रबंधक" : "Manager")}</b>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-forest-900 text-limeaccent-300 font-mono font-bold text-base tracking-widest">
                      {o.otp_code}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {billFilter !== "PAID" && (
            <div className="dharti-card p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-earth-600">
                {lang === "hi" ? `अदत्त / बकाया बिल (${unpaidInvoices.length})` : `Not Paid / Pending Dues (${unpaidInvoices.length})`}
              </h3>
              {unpaidInvoices.length === 0 ? (
                <div className="text-xs text-charcoal-500 py-3">
                  {lang === "hi" ? "कोई बकाया बिल नहीं है।" : "No pending dues! All bills are paid."}
                </div>
              ) : unpaidInvoices.map((inv) => (
                <div key={inv.id} className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 flex flex-wrap justify-between items-center gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-mono font-bold text-forest-900">
                      {inv.invoice_no} {inv.asset_code ? `· ${inv.asset_code}` : ""} {inv.job_code ? `· ${inv.job_code}` : inv.rental_code ? `· ${inv.rental_code}` : ""}
                    </div>
                    <div className="text-charcoal-700">
                      {inv.equipment_name || inv.tool_name || (lang === "hi" ? "कृषि उपकरण" : "Agri Equipment")} · {lang === "hi" ? "मात्रा" : "Qty"}: {inv.quantity} {unitLabel(inv.billing_basis, lang)} · {lang === "hi" ? "दर" : "Rate"}: {formatINR(inv.unit_rate)} · GST: <b>{lang === "hi" ? "₹0 (कर-मुक्त)" : "₹0 (Exempt)"}</b>
                    </div>
                    {inv.actual_hours != null && (
                      <div className="text-charcoal-500">
                        {lang === "hi"
                          ? `कार्य: ${inv.actual_hours} घंटे (मिट्टी में फंसा समय ${inv.stuck_hours || 0} घंटे अलग) · क्षेत्र: ${inv.area_covered_acres || 0} एकड़`
                          : `Work: ${inv.actual_hours} hrs (stuck excluded: ${inv.stuck_hours || 0} hrs) · Area: ${inv.area_covered_acres || 0} ac`}
                      </div>
                    )}
                    {String(inv.notes || "").includes("[MANDI_PROMISE:") && (
                      <div className="text-amber-900 font-semibold">
                        {lang === "hi" ? "बाद में भुगतान (दैनिक अनुस्मारक सक्रिय) · मंडी तिथि:" : "Pay Later (Daily Reminder Active) · Mandi Date:"}{" "}
                        {String(inv.notes).match(/\[MANDI_PROMISE:([^\]]+)\]/)?.[1]}
                      </div>
                    )}
                    <div className="mt-1">{lang === "hi" ? "कुल" : "Total"}: <b>{formatINR(inv.total_amount)}</b> · {lang === "hi" ? "भुगतान" : "Paid"}: <b className="text-emerald-700">{formatINR(inv.paid_amount)}</b> · {lang === "hi" ? "बकाया" : "Due"}: <b className="text-red-700">{formatINR(inv.balance_amount)}</b></div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <LocalizedBadge status={inv.status} lang={lang} />
                    <button type="button" onClick={() => exportFarmerInvoicePdf(inv)} className="dharti-btn-secondary text-xs py-1.5 px-2.5">
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPayModal({ id: inv.id, invoice_no: inv.invoice_no, balance: inv.balance_amount });
                        setGeneratedOtp(null);
                        setPayForm((p) => ({ ...p, amount: String(inv.balance_amount), method: "UPI", upi_ref: "MANDI-PAY-LATER" }));
                      }}
                      className="dharti-btn-secondary text-xs py-1.5 px-3"
                    >
                      {lang === "hi" ? "बाद में भुगतान" : "Pay Later"}
                    </button>
                    <button onClick={() => { setPayModal({ id: inv.id, invoice_no: inv.invoice_no, balance: inv.balance_amount }); setGeneratedOtp(null); setPayForm({ amount: String(inv.balance_amount), method: wallet.balance >= Number(inv.balance_amount) ? "WALLET" : "UPI", upi_ref: "", cashRecipient: "OPERATOR" }); }} className="dharti-btn-lime text-xs py-1.5 px-3">
                      <CreditCard className="w-3.5 h-3.5" /> {lang === "hi" ? "भुगतान करें" : "Pay Now"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {billFilter !== "UNPAID" && (
            <div className="dharti-card p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-emerald-800">
                {lang === "hi" ? `भुगतान पूर्ण बिल (${paidInvoices.length})` : `Paid Bills (${paidInvoices.length})`}
              </h3>
              {paidInvoices.length === 0 ? (
                <div className="text-xs text-charcoal-500 py-3">
                  {lang === "hi" ? "अभी कोई पूर्ण भुगतान वाला बिल नहीं है।" : "No fully paid bills yet."}
                </div>
              ) : paidInvoices.map((inv) => (
                <div key={inv.id} className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 flex flex-wrap justify-between items-center gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-mono font-bold text-forest-900">
                      {inv.invoice_no} {inv.asset_code ? `· ${inv.asset_code}` : ""} {inv.job_code ? `· ${inv.job_code}` : inv.rental_code ? `· ${inv.rental_code}` : ""}
                    </div>
                    <div className="text-charcoal-600">
                      {inv.equipment_name || inv.tool_name || (lang === "hi" ? "कृषि उपकरण" : "Agri Equipment")} · {lang === "hi" ? "मात्रा" : "Qty"}: {inv.quantity} {unitLabel(inv.billing_basis, lang)} · GST: <b>₹0</b>
                    </div>
                    <div className="mt-1">{lang === "hi" ? "कुल भुगतान" : "Total Paid"}: <b className="text-emerald-800">{formatINR(inv.paid_amount)}</b></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <LocalizedBadge status={inv.status} lang={lang} />
                    <button type="button" onClick={() => exportFarmerInvoicePdf(inv)} className="dharti-btn-secondary text-xs py-1.5 px-2.5">
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {payments.length > 0 && (
            <div className="dharti-card p-5 space-y-2">
              <h3 className="font-display font-bold text-sm text-forest-900">{lang === "hi" ? "भुगतान इतिहास" : "Payment History"}</h3>
              {payments.map((p) => {
                const isRazorpay = String(p.notes || "").toLowerCase().includes("razorpay");
                const displayMethod = isRazorpay ? `Razorpay (${p.method})` : p.method;
                return (
                <div key={p.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-xs flex justify-between items-center gap-2">
                  <span>
                    <b>{p.payment_ref}</b> · {p.invoice_no} ·{" "}
                    {isRazorpay ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-bold text-[10px]">{displayMethod}</span>
                    ) : (
                      displayMethod
                    )}{" "}
                    · {formatDateTime(p.paid_at)}
                  </span>
                  <span className="font-bold text-emerald-700">{formatINR(p.amount)}</span>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* RENT TOOLS */}
      {activeTab === "deposits" && (
        <div className="space-y-5">
          <div className="dharti-card p-5 space-y-3">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div>
                <h3 className="font-display font-bold text-base text-forest-900">
                  {lang === "hi" ? "किराए के लिए उपलब्ध उपकरण" : "Available Tools to Rent"}
                </h3>
                <p className="text-xs text-charcoal-500">
                  {lang === "hi"
                    ? "जितने दिन आप उपकरण रखेंगे, वापसी पर प्रबंधक जांच (अच्छा/खराब) के बाद बिल तैयार करेगा।"
                    : "Days taken are tracked automatically. On return, manager checks Good/Bad condition and generates the bill."}
                </p>
              </div>
            </div>
            {!hasMinWallet && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  {lang === "hi"
                    ? `किसी भी उपकरण को किराए पर लेने के लिए वॉलेट में न्यूनतम ₹2,000 होना आवश्यक है (वर्तमान: ${formatINR(wallet.balance)})।`
                    : `Minimum ₹2,000 wallet balance is required to rent any tool (current: ${formatINR(wallet.balance)}). Please add funds to your wallet.`}
                </span>
                <button type="button" onClick={() => { setWalletTab("add"); setTopupModal(true); }} className="dharti-btn-primary text-xs py-1.5 px-3">
                  + {lang === "hi" ? "वॉलेट में पैसे जोड़ें" : "Add Funds to Wallet"}
                </button>
              </div>
            )}
            {overdueTools > 0 && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs font-semibold">
                {lang === "hi"
                  ? `चेतावनी: आपके ${overdueTools} किराए के उपकरण वापसी तिथि से अधिक समय से लंबित हैं। कृपया शीघ्र वापसी अनुरोध भेजें।`
                  : `Overdue Notice: ${overdueTools} rented tool(s) are past their expected return date. Please request return to avoid extra late fees.`}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {toolTypes.map((tt) => {
                const isAvailable = Number(tt.available_count || 0) > 0;
                const firstAvailable = tools.find((t) => {
                  const key = String(t.tool_code || "").startsWith("PW-")
                    ? "POWER_WEEDER"
                    : String(t.tool_code || "").startsWith("BC-")
                      ? "BRUSH_CUTTER"
                      : t.tool_type;
                  return key === tt.tool_type && t.status === "AVAILABLE";
                });
                const typeTitle = tt.tool_type === "BATTERY_SPRAYER"
                  ? (lang === "hi" ? "बैटरी स्प्रेयर 16L" : "Battery Sprayer 16L")
                  : tt.tool_type === "WATER_PUMP"
                    ? (lang === "hi" ? "वाटर पंप 5HP" : "Water Pump 5HP")
                    : tt.tool_type === "POWER_WEEDER"
                      ? (lang === "hi" ? "पावर वीडर (निराई मशीन)" : "Power Weeder (Inter-Row)")
                      : tt.tool_type === "BRUSH_CUTTER"
                        ? (lang === "hi" ? "ब्रश कटर / मिनी रीपर" : "Brush Cutter / Mini Reaper")
                        : (lang === "hi" ? "अन्य कृषि उपकरण" : "Other Farm Tools");
                return (
                  <div key={tt.tool_type} className="rounded-2xl overflow-hidden border border-cream-300 bg-cream-50 flex flex-col justify-between">
                    <img src={EQUIPMENT_IMAGES[tt.tool_type] || "/images/small-tools.jpg"} alt={typeTitle} className="w-full h-36 object-cover" />
                    <div className="p-4 text-xs space-y-2.5">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="font-display font-bold text-base text-charcoal-900">{typeTitle}</div>
                          <div className="text-[11px] text-charcoal-500 mt-0.5">
                            {lang === "hi"
                              ? `${tt.available_count} / ${tt.total_count} उपलब्ध`
                              : `${tt.available_count} of ${tt.total_count} units available`}
                          </div>
                        </div>
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                          isAvailable
                            ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                            : "bg-amber-100 text-amber-900 border-amber-200"
                        }`}>
                          {isAvailable
                            ? (lang === "hi" ? "उपलब्ध" : "Available")
                            : (lang === "hi" ? "प्रतीक्षा सूची" : "Not Available")}
                        </span>
                      </div>
                      <div className="text-charcoal-600">
                        <b>{formatINR(tt.daily_rate)}</b> / {lang === "hi" ? "दिन" : "day"} · {lang === "hi" ? "जमा" : "Deposit"}: {formatINR(tt.deposit_amount)}
                      </div>
                      {!isAvailable && (
                        <div className="space-y-2">
                          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-semibold">
                            {tt.next_available_date
                              ? (lang === "hi"
                                  ? `प्रतीक्षा सूची: अगला उपलब्ध दिनांक ${tt.next_available_date}`
                                  : `Waiting List: Next expected available on ${tt.next_available_date}`)
                              : (lang === "hi"
                                  ? "प्रतीक्षा सूची: उपलब्धता हेतु प्रबंधक से संपर्क करें"
                                  : "Waiting List: Contact manager for next return date")}
                          </div>
                          {toolWaitlist.some((w) => w.tool_type === tt.tool_type) ? (
                            <div className="text-center py-2 rounded-xl bg-emerald-100 text-emerald-900 font-bold">
                              ✓ {lang === "hi" ? "प्रतीक्षा सूची में दर्ज" : "Joined Waiting List"}
                            </div>
                          ) : (
                            <button type="button" onClick={() => joinToolWaitlist(tt.tool_type)} className="dharti-btn-primary w-full text-xs py-2">
                              {lang === "hi" ? "प्रतीक्षा सूची में जुड़ें" : "Join Waiting List"}
                            </button>
                          )}
                        </div>
                      )}
                      {isAvailable && firstAvailable && (
                        <button
                          onClick={() => {
                            if (!hasMinWallet) {
                              setToast({ msg: lang === "hi" ? "न्यूनतम ₹2,000 वॉलेट बैलेंस आवश्यक है — कृपया वॉलेट में राशि जोड़ें।" : "Minimum ₹2,000 wallet balance required. Please add funds to your wallet.", type: "error" });
                              setWalletTab("add");
                              setTopupModal(true);
                              return;
                            }
                            setRentPhotoFile(null);
                            setRentToolModal(firstAvailable);
                          }}
                          className="dharti-btn-lime w-full text-xs py-2.5"
                        >
                          {hasMinWallet
                            ? (lang === "hi" ? "किराए पर लें" : "Rent Tool")
                            : (lang === "hi" ? "वॉलेट रिचार्ज करें (₹2,000 न्यूनतम)" : "Add Funds to Rent (Min ₹2,000)")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="dharti-card p-5 space-y-3">
            <h3 className="font-display font-bold text-sm text-forest-900">
              {lang === "hi" ? "मेरे किराए के उपकरण और बिल" : "My Rented Tools & Bills"} ({toolRentals.length})
            </h3>
            {toolRentals.length === 0 ? (
              <EmptyState title={lang === "hi" ? "अभी कोई उपकरण किराए पर नहीं लिया" : "No rented tools yet"} description={lang === "hi" ? "ऊपर से बैटरी स्प्रेयर या वाटर पंप किराए पर लें।" : "Rent an available sprayer or water pump above."} />
            ) : toolRentals.map((r) => {
              const msDay = 86400000;
              const endRef = r.actual_return_date ? new Date(r.actual_return_date) : new Date();
              const daysTaken = r.days_rented || Math.max(1, Math.ceil((endRef.getTime() - new Date(r.checkout_date).getTime()) / msDay));
              const estRent = daysTaken * Number(r.daily_rate || 300);
              return (
                <div key={r.id} className="p-4 rounded-xl bg-cream-50 border border-cream-200 text-xs flex flex-wrap justify-between items-center gap-3">
                  <div className="space-y-0.5">
                    <div className="font-bold text-sm text-forest-900">{r.tool_name} <span className="font-mono text-xs text-charcoal-500">({r.rental_code})</span></div>
                    <div className="text-charcoal-600">
                      {r.checkout_date} → {r.actual_return_date || r.expected_return_date} · <b>{daysTaken} {lang === "hi" ? "दिन" : "day(s)"}</b>
                    </div>
                    {r.status === "RENTED" ? (
                      <div className="text-amber-800 font-semibold">
                        {lang === "hi" ? `अनुमानित किराया: ${formatINR(estRent)} (प्रबंधक वापसी जांच के बाद अंतिम बिल बनेगा)` : `Estimated rent: ${formatINR(estRent)} (final bill issued after manager inspection)`}
                      </div>
                    ) : (
                      <div className="text-charcoal-700">
                        {lang === "hi" ? "बिल" : "Bill"}: <b>{formatINR(r.invoice_total ?? estRent)}</b>
                        {r.damage_deduction > 0 && <span className="text-red-700 font-semibold"> (+{formatINR(r.damage_deduction)} {lang === "hi" ? "क्षति शुल्क" : "damage charge"})</span>}
                        {r.invoice_balance > 0 && <span className="text-red-700 font-bold"> · {lang === "hi" ? "बकाया" : "Due"}: {formatINR(r.invoice_balance)}</span>}
                      </div>
                    )}
                    {r.return_notes && <div className="text-[11px] text-charcoal-500">{r.return_notes}</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === "RENTED" && String(r.notes || "").includes("[RETURN_REQUESTED:") && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        {lang === "hi" ? "वापसी अनुरोधित" : "Return Requested"}
                      </span>
                    )}
                    <LocalizedBadge status={r.invoice_status || r.status} lang={lang} />
                    {r.status === "RENTED" && !String(r.notes || "").includes("[RETURN_REQUESTED:") && (
                      <button
                        onClick={() => {
                          setReturnPhotoFile(null);
                          setReturnReqNote("");
                          setReturnReqModal(r);
                        }}
                        className="dharti-btn-primary text-xs py-1.5 px-3"
                      >
                        {lang === "hi" ? "दुकान पर वापस कर फोटो भेजें" : "Deliver to Shop & Upload Photo"}
                      </button>
                    )}
                    {r.invoice_id && Number(r.invoice_balance || 0) > 0 && (
                      <button
                        onClick={() => {
                          setPayModal({ id: r.invoice_id, invoice_no: r.invoice_no, balance: r.invoice_balance });
                          setGeneratedOtp(null);
                          setPayForm((p) => ({ ...p, amount: String(r.invoice_balance), method: "UPI", upi_ref: "" }));
                        }}
                        className="dharti-btn-lime text-xs py-1.5 px-3"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> {lang === "hi" ? "बिल भुगतान करें" : "Pay Bill"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {deposits.length > 0 && (
            <div className="dharti-card p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-forest-900">
                {lang === "hi" ? "₹1,000 सुरक्षा जमा एवं वापसी विवरण" : "₹1,000 Security Deposit & Refund Ledger"} ({deposits.length})
              </h3>
              <div className="space-y-2">
                {deposits.map((d) => (
                  <div key={d.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 text-xs flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <div className="font-bold text-forest-900">{d.tool_name} <span className="font-mono text-charcoal-500">({d.rental_code})</span></div>
                      <div className="text-charcoal-600 mt-0.5">
                        {lang === "hi" ? "जमा" : "Held"}: <b>{formatINR(d.amount)}</b> · {lang === "hi" ? "कटौती" : "Deducted"}: <b className="text-red-700">{formatINR(d.deducted_amount)}</b> · {lang === "hi" ? "वापसी" : "Refunded"}: <b className="text-emerald-700">{formatINR(d.refunded_amount)}</b>
                      </div>
                    </div>
                    <LocalizedBadge status={d.status} lang={lang} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* QUERIES & SUPPORT */}
      {activeTab === "queries" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={submitQuery} className="dharti-card p-5 space-y-3.5 h-fit">
            <h3 className="font-display font-bold text-base text-forest-900">
              {lang === "hi" ? "प्रबंधक से प्रश्न पूछें" : "Send a Query to Manager"}
            </h3>
            <p className="text-xs text-charcoal-500">
              {lang === "hi"
                ? "आपका प्रश्न सीधे रेंटल मैनेजर तक पहुंचता है और समाधान यहीं दिखता है।"
                : "Your question goes directly to the Rental Manager and their reply is displayed right here."}
            </p>
            <div>
              <label className="dharti-label">{lang === "hi" ? "विषय" : "Subject"}</label>
              <input className="dharti-input" required value={queryForm.subject} onChange={(e) => setQueryForm({ ...queryForm, subject: e.target.value })} placeholder={lang === "hi" ? "उदा: ट्रैक्टर कब पहुंचेगा?" : "e.g. When will the tractor arrive?"} />
            </div>
            <div>
              <label className="dharti-label">{lang === "hi" ? "विवरण" : "Description"}</label>
              <textarea className="dharti-input" required rows={4} value={queryForm.description} onChange={(e) => setQueryForm({ ...queryForm, description: e.target.value })} placeholder={lang === "hi" ? "अपना प्रश्न लिखें..." : "Describe your question or issue..."} />
            </div>
            <button type="submit" className="dharti-btn-primary w-full">{lang === "hi" ? "प्रश्न भेजें" : "Send Query"}</button>
          </form>

          <div className="dharti-card p-5 space-y-3 text-xs">
            <h3 className="font-display font-bold text-sm text-forest-900">
              {lang === "hi" ? "मेरे प्रश्न और उत्तर" : "My Queries & Manager Replies"} ({queries.length})
            </h3>
            {queries.length === 0 ? (
              <EmptyState title={lang === "hi" ? "अभी कोई प्रश्न नहीं है" : "No queries yet"} description={lang === "hi" ? "बाएँ फ़ॉर्म से प्रश्न भेजें।" : "Submit your first query using the form on the left."} />
            ) : queries.map((c) => (
              <div key={c.id} className="p-4 rounded-xl bg-cream-50 border border-cream-200 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="font-bold text-sm text-forest-900">{c.subject}</div>
                    <div className="text-charcoal-600 mt-1">{c.description}</div>
                    <div className="text-[10px] text-charcoal-500 mt-1">{formatDateTime(c.created_at)}</div>
                  </div>
                  <LocalizedBadge status={c.status} lang={lang} />
                </div>
                {c.resolution_notes ? (
                  <div className={`p-3 rounded-xl border ${c.status === "RESOLVED" ? "bg-emerald-50 border-emerald-200 text-emerald-950" : "bg-amber-50 border-amber-200 text-amber-950"}`}>
                    <div className="font-bold mb-0.5">{lang === "hi" ? "प्रबंधक का उत्तर / समाधान:" : "Manager Reply / Resolution:"}</div>
                    <div>{c.resolution_notes}</div>
                  </div>
                ) : (
                  <div className="text-[11px] text-charcoal-500 italic">{lang === "hi" ? "प्रबंधक के उत्तर की प्रतीक्षा है..." : "Waiting for manager response..."}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={!!reworkModal} onClose={() => setReworkModal(null)} title={lang === "hi" ? `फोटो पर टिप्पणी भेजें — ${reworkModal?.jobCode}` : `Comment on Photo / Request Rework — ${reworkModal?.jobCode}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (reworkModal) confirmJob(reworkModal.jobId, "DISPUTED", reworkModal.comment);
          }}
          className="space-y-3"
        >
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
            {lang === "hi"
              ? "आपकी टिप्पणी सीधे ऑपरेटर और प्रबंधक को भेजी जाएगी। ऑपरेटर दोबारा कार्य कर नई फोटो अपलोड करेगा।"
              : "Your comment will notify both the Operator and Manager. The Operator will redo the work and upload a new field photo."}
          </div>
          <div>
            <label className="dharti-label">{lang === "hi" ? "टिप्पणी / कारण" : "Comment / Issue Found"}</label>
            <textarea
              className="dharti-input"
              required
              minLength={3}
              rows={3}
              value={reworkModal?.comment ?? ""}
              onChange={(e) => reworkModal && setReworkModal({ ...reworkModal, comment: e.target.value })}
              placeholder={lang === "hi" ? "उदा: कोने की जुताई अधूरी है, कृपया दोबारा करें..." : "e.g. Corner area not tilled properly, please redo..."}
            />
          </div>
          <button type="submit" className="w-full rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-3 text-sm transition">
            {lang === "hi" ? "टिप्पणी भेजें (ऑपरेटर व प्रबंधक को सूचना)" : "Send Comment to Operator & Manager"}
          </button>
        </form>
      </Modal>

      <Modal open={!!rentToolModal} onClose={() => setRentToolModal(null)} title={lang === "hi" ? `उपकरण किराए पर लें — ${rentToolModal?.name}` : `Rent Tool — ${rentToolModal?.name}`}>
        <form onSubmit={submitRentTool} className="space-y-3">
          <div className="p-3 rounded-xl bg-cream-100 text-xs flex flex-wrap justify-between gap-2">
            <span><b>{formatINR(rentToolModal?.daily_rate)}</b> / {lang === "hi" ? "दिन" : "day"} · {lang === "hi" ? "जमा" : "Deposit"}: <b>{formatINR(rentToolModal?.deposit_amount)}</b></span>
            <span>{lang === "hi" ? "वॉलेट:" : "Wallet:"} <b className={hasMinWallet ? "text-emerald-700" : "text-red-700"}>{formatINR(wallet.balance)}</b></span>
          </div>
          {!hasMinWallet && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-semibold flex justify-between items-center gap-2">
              <span>{lang === "hi" ? "न्यूनतम ₹2,000 वॉलेट आवश्यक" : "Min ₹2,000 wallet required"}</span>
              <button type="button" onClick={() => { setRentToolModal(null); setTopupModal(true); }} className="underline font-bold">
                + {lang === "hi" ? "रिचार्ज" : "Top Up"}
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">{lang === "hi" ? "लेने की तिथि" : "Start Date"}</label><input className="dharti-input" type="date" required value={rentToolForm.checkout_date} onChange={(e) => setRentToolForm({ ...rentToolForm, checkout_date: e.target.value })} /></div>
            <div><label className="dharti-label">{lang === "hi" ? "वापसी तिथि" : "Expected Return"}</label><input className="dharti-input" type="date" required value={rentToolForm.expected_return_date} onChange={(e) => setRentToolForm({ ...rentToolForm, expected_return_date: e.target.value })} /></div>
          </div>
          <CameraPhotoPicker
            file={rentPhotoFile}
            onChange={setRentPhotoFile}
            lang={lang}
            label={lang === "hi" ? "उपकरण लेते समय की फोटो (अनिवार्य)" : "Receiving Condition Photo (Required)"}
          />
          <div><label className="dharti-label">{lang === "hi" ? "नोट्स (वैकल्पिक)" : "Notes (Optional)"}</label><input className="dharti-input" value={rentToolForm.notes} onChange={(e) => setRentToolForm({ ...rentToolForm, notes: e.target.value })} /></div>
          <button type="submit" disabled={!hasMinWallet} className="dharti-btn-lime w-full disabled:opacity-60">{lang === "hi" ? "फोटो सहित किराए की पुष्टि करें" : "Upload Photo & Confirm Rental"}</button>
        </form>
      </Modal>

      <Modal open={!!payModal} onClose={() => setPayModal(null)} title={lang === "hi" ? `बिल भुगतान — ${payModal?.invoice_no}` : `Pay Invoice ${payModal?.invoice_no}`}>
        <form onSubmit={submitPayment} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-cream-100 text-xs flex justify-between">
            <span>{lang === "hi" ? "बकाया राशि" : "Balance Due"}: <b>{formatINR(payModal?.balance)}</b> (GST ₹0)</span>
            <span>{lang === "hi" ? "वॉलेट" : "Wallet"}: <b>{formatINR(wallet.balance)}</b></span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">{lang === "hi" ? "राशि (₹)" : "Amount (₹)"}</label><input className="dharti-input" type="number" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></div>
            <div>
              <label className="dharti-label">{lang === "hi" ? "माध्यम" : "Method"}</label>
              <select className="dharti-input" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
                <option value="RAZORPAY">Razorpay (UPI / Card / NetBanking)</option>
                <option value="WALLET">{lang === "hi" ? `किसान वॉलेट (${formatINR(wallet.balance)})` : `Farmer Wallet (${formatINR(wallet.balance)})`}</option>
                <option value="UPI">UPI</option>
                <option value="CASH">{lang === "hi" ? "नकद (Cash)" : "Cash"}</option>
              </select>
            </div>
          </div>
          {payForm.method === "WALLET" && Number(payForm.amount || 0) > wallet.balance && (
            <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[11px] font-semibold">
              {lang === "hi" ? `वॉलेट में पर्याप्त बैलेंस नहीं है (उपलब्ध: ${formatINR(wallet.balance)})` : `Insufficient wallet balance (Available: ${formatINR(wallet.balance)}).`}
            </div>
          )}
          {payForm.method === "UPI" && <div><label className="dharti-label">{lang === "hi" ? "UPI संदर्भ / UTR" : "UPI Ref / UTR"}</label><input className="dharti-input" value={payForm.upi_ref} onChange={(e) => setPayForm({ ...payForm, upi_ref: e.target.value })} /></div>}
          {payForm.method === "CASH" && (
            <div className="space-y-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
              <div>
                <label className="dharti-label">{lang === "hi" ? "नकद किसे दे रहे हैं?" : "Pay Cash To"}</label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setPayForm({ ...payForm, cashRecipient: "OPERATOR" })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${payForm.cashRecipient === "OPERATOR" ? "bg-forest-900 text-limeaccent-300 border-forest-900" : "bg-white text-charcoal-700 border-cream-300"}`}
                  >
                    {lang === "hi" ? "ऑपरेटर को दें" : "Pay for Operator"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayForm({ ...payForm, cashRecipient: "MANAGER" })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${payForm.cashRecipient === "MANAGER" ? "bg-forest-900 text-limeaccent-300 border-forest-900" : "bg-white text-charcoal-700 border-cream-300"}`}
                  >
                    {lang === "hi" ? "प्रबंधक को दें" : "Pay for Manager"}
                  </button>
                </div>
              </div>
              {generatedOtp && generatedOtp.invoiceNo === payModal?.invoice_no && (
                <div className="p-3 rounded-xl bg-white border-2 border-forest-700 text-center space-y-1">
                  <div className="text-[11px] font-semibold text-charcoal-600">
                    {lang === "hi"
                      ? `यह OTP ${generatedOtp.recipientRole === "OPERATOR" ? "ऑपरेटर" : "प्रबंधक"} को बताएं:`
                      : `Share this 6-digit OTP with ${generatedOtp.recipientRole === "OPERATOR" ? "Operator" : "Manager"}:`}
                  </div>
                  <div className="font-mono font-extrabold text-2xl tracking-[0.25em] text-forest-900">{generatedOtp.otpCode}</div>
                  <div className="text-[10px] text-emerald-700 font-semibold">
                    {lang === "hi" ? "OTP सत्यापन के बाद बिल स्वतः PAID हो जाएगा।" : "Bill will be marked PAID once they enter this OTP."}
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            type="submit"
            disabled={payForm.method === "WALLET" && Number(payForm.amount || 0) > wallet.balance}
            className="dharti-btn-lime w-full disabled:opacity-50"
          >
            {payForm.method === "WALLET"
              ? (lang === "hi" ? "वॉलेट से भुगतान करें" : "Pay from Wallet")
              : payForm.method === "CASH"
                ? (lang === "hi" ? "नकद भुगतान OTP बनाएं" : "Generate Cash OTP")
                : (lang === "hi" ? "भुगतान दर्ज करें" : "Confirm Payment")}
          </button>
        </form>
      </Modal>

      <Modal open={!!rescheduleModal} onClose={() => setRescheduleModal(null)} title={lang === "hi" ? `बुकिंग समय बदलें — ${rescheduleModal?.booking_code}` : `Reschedule Booking — ${rescheduleModal?.booking_code}`}>
        <form onSubmit={submitReschedule} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-xs text-forest-900">
            {lang === "hi"
              ? "कार्य शुरू होने से पहले आप कभी भी नई तारीख और समय चुन सकते हैं।"
              : "You can reschedule any queued or assigned booking anytime before the slot work begins."}
          </div>
          <div>
            <label className="dharti-label">{lang === "hi" ? "नई तारीख" : "New Date"}</label>
            <input className="dharti-input" type="date" required value={rescheduleForm.new_date} onChange={(e) => setRescheduleForm({ ...rescheduleForm, new_date: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">{lang === "hi" ? "शुरू समय" : "Start Time"}</label>
              <input className="dharti-input" type="time" required value={rescheduleForm.new_time} onChange={(e) => setRescheduleForm({ ...rescheduleForm, new_time: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">{lang === "hi" ? "समाप्ति समय" : "End Time"}</label>
              <input className="dharti-input" type="time" required value={rescheduleForm.new_end_time} onChange={(e) => setRescheduleForm({ ...rescheduleForm, new_end_time: e.target.value })} />
            </div>
          </div>
          {reschedulePred && (
            <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              reschedulePred.availableNow
                ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                : "bg-amber-50 border-amber-300 text-amber-950"
            }`}>
              <span>
                {reschedulePred.availableNow
                  ? (lang === "hi"
                    ? `✓ उपलब्ध: ${reschedulePred.freeCount}/${reschedulePred.totalCount} मशीनें ${rescheduleForm.new_time}–${rescheduleForm.new_end_time} पर तैयार`
                    : `✓ Available: ${reschedulePred.freeCount}/${reschedulePred.totalCount} machines ready for ${rescheduleForm.new_time}–${rescheduleForm.new_end_time}`)
                  : (lang === "hi"
                    ? `सभी ${reschedulePred.totalCount} मशीनें व्यस्त हैं। अगला उपलब्ध समय: ${reschedulePred.expectedDate} को ~${reschedulePred.expectedAvailableTime}`
                    : `All ${reschedulePred.totalCount} machines busy at this time. Next available: ~${reschedulePred.expectedAvailableTime} on ${reschedulePred.expectedDate}`)}
              </span>
              {!reschedulePred.availableNow && (
                <button
                  type="button"
                  onClick={() => {
                    const durHrs = estimateDurationHours(rescheduleModal?.category_code, Number(rescheduleModal?.area_acres || 1));
                    const nextEnd = addHoursToTime(reschedulePred.expectedAvailableTime, durHrs);
                    setRescheduleForm((p) => ({
                      ...p,
                      new_date: reschedulePred.expectedDate,
                      new_time: reschedulePred.expectedAvailableTime,
                      new_end_time: nextEnd,
                    }));
                  }}
                  className="dharti-btn-primary text-xs py-1 px-2.5 shrink-0"
                >
                  Use {reschedulePred.expectedAvailableTime} ({reschedulePred.expectedDate})
                </button>
              )}
            </div>
          )}
          <div>
            <label className="dharti-label">{lang === "hi" ? "कारण (वैकल्पिक)" : "Reason (Optional)"}</label>
            <input className="dharti-input" value={rescheduleForm.reason} onChange={(e) => setRescheduleForm({ ...rescheduleForm, reason: e.target.value })} placeholder={lang === "hi" ? "जैसे: खेत की तैयारी में देरी" : "e.g. Field preparation delayed"} />
          </div>
          <button
            type="submit"
            disabled={!!reschedulePred && !reschedulePred.availableNow}
            className="dharti-btn-lime w-full py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {reschedulePred && !reschedulePred.availableNow
              ? (lang === "hi" ? "इस समय मशीन उपलब्ध नहीं है" : "Not Available — Pick Suggested Time")
              : (lang === "hi" ? "नई तारीख और समय सहेजें" : "Confirm Reschedule")}
          </button>
        </form>
      </Modal>

      <Modal open={topupModal} onClose={() => setTopupModal(false)} title={lang === "hi" ? "किसान वॉलेट (रिचार्ज व इतिहास)" : "Farmer Wallet — Add Funds & History"}>
        <div className="space-y-4">
          <div className={`p-4 rounded-2xl border flex flex-wrap justify-between items-center gap-2 ${
            hasMinWallet ? "bg-emerald-50 border-emerald-200 text-emerald-950" : "bg-red-50 border-red-200 text-red-950"
          }`}>
            <div>
              <div className="text-[11px] font-bold uppercase opacity-80">{lang === "hi" ? "उपलब्ध वॉलेट बैलेंस" : "Available Wallet Balance"}</div>
              <div className="font-display font-extrabold text-2xl mt-0.5">{formatINR(wallet.balance)}</div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              hasMinWallet ? "bg-white border-emerald-300 text-emerald-800" : "bg-white border-red-300 text-red-700"
            }`}>
              {hasMinWallet
                ? (lang === "hi" ? "✓ सक्रिय (न्यूनतम ₹2,000 पूर्ण)" : "✓ Active (Min ₹2,000 Met)")
                : (lang === "hi" ? "बुकिंग हेतु ₹2,000 आवश्यक" : "Min ₹2,000 Required to Book")}
            </span>
          </div>

          <div className="flex rounded-xl bg-cream-200 p-1">
            <button
              type="button"
              onClick={() => setWalletTab("add")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${walletTab === "add" ? "bg-white text-forest-900 shadow-sm" : "text-charcoal-600"}`}
            >
              + {lang === "hi" ? "राशि जोड़ें (Add Funds)" : "Add Funds"}
            </button>
            <button
              type="button"
              onClick={() => setWalletTab("history")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${walletTab === "history" ? "bg-white text-forest-900 shadow-sm" : "text-charcoal-600"}`}
            >
              {lang === "hi" ? `इतिहास (${walletTxns.length})` : `History (${walletTxns.length})`}
            </button>
          </div>

          {walletTab === "add" ? (
            <form onSubmit={submitTopup} className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {["500", "1000", "2000"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTopupForm((p) => ({ ...p, amount: preset }))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      topupForm.amount === preset ? "bg-forest-800 text-limeaccent-300 border-forest-800" : "bg-cream-50 border-cream-300 text-charcoal-800"
                    }`}
                  >
                    +₹{preset}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="dharti-label">{lang === "hi" ? "राशि (₹)" : "Amount (₹)"}</label>
                  <input className="dharti-input" type="number" min={100} required value={topupForm.amount} onChange={(e) => setTopupForm({ ...topupForm, amount: e.target.value })} />
                </div>
                <div>
                  <label className="dharti-label">{lang === "hi" ? "माध्यम" : "Method"}</label>
                  <select className="dharti-input" value={topupForm.method} onChange={(e) => setTopupForm({ ...topupForm, method: e.target.value, description: `${e.target.value} Wallet Top-up` })}>
                    <option value="RAZORPAY">Razorpay (UPI / Card / NetBanking)</option>
                    <option value="UPI">{lang === "hi" ? "UPI (मैनुअल UTR)" : "UPI (Manual UTR)"}</option>
                    <option value="CASH">{lang === "hi" ? "नकद (Cash)" : "Cash"}</option>
                  </select>
                </div>
              </div>
              {topupForm.method === "UPI" && (
                <div>
                  <label className="dharti-label">UPI Ref / UTR</label>
                  <input className="dharti-input" value={topupForm.upi_ref} onChange={(e) => setTopupForm({ ...topupForm, upi_ref: e.target.value, description: `UPI Top-up (${e.target.value || "Manual"})` })} placeholder="e.g. UTR123456" />
                </div>
              )}
              {topupForm.method === "RAZORPAY" && (
                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
                  {lang === "hi"
                    ? "Razorpay सुरक्षित भुगतान गेटवे (UPI, कार्ड, नेटबैंकिंग)।"
                    : "Secured by Razorpay Checkout (UPI, Cards, NetBanking)."}
                </div>
              )}
              <button type="submit" className="dharti-btn-lime w-full py-3">
                {topupForm.method === "RAZORPAY"
                  ? (lang === "hi" ? `Razorpay से ₹${topupForm.amount} जोड़ें` : `Pay ₹${topupForm.amount} with Razorpay`)
                  : (lang === "hi" ? "वॉलेट में राशि जोड़ें" : "Add Funds to Wallet")}
              </button>
            </form>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs">
              {walletTxns.length === 0 ? (
                <div className="p-4 rounded-xl bg-cream-50 border border-cream-200 text-center text-charcoal-500">
                  {lang === "hi" ? "अभी कोई वॉलेट लेनदेन नहीं है।" : "No wallet transactions yet."}
                </div>
              ) : walletTxns.map((h) => {
                const isCredit = h.txn_type === "CREDIT" || h.txn_type === "TOPUP" || h.txn_type === "REFUND" || h.type === "CREDIT";
                return (
                  <div key={h.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 flex justify-between items-start gap-2">
                    <div>
                      <div className="font-bold text-charcoal-900">{h.title || h.description || h.txn_type}</div>
                      {h.note && <div className="text-[11px] text-charcoal-500 mt-0.5">{h.note}</div>}
                      <div className="text-[10px] text-charcoal-400 mt-0.5">{formatDateTime(h.created_at)}</div>
                    </div>
                    <span className={`font-bold whitespace-nowrap ${isCredit ? "text-emerald-700" : "text-red-700"}`}>
                      {isCredit ? "+" : "-"}{formatINR(h.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <Modal open={!!returnReqModal} onClose={() => setReturnReqModal(null)} title={lang === "hi" ? `दुकान पर उपकरण वापसी — ${returnReqModal?.rental_code}` : `Deliver Tool to Shop — ${returnReqModal?.rental_code}`}>
        <form onSubmit={requestToolReturn} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
            {lang === "hi"
              ? "दुकान पर उपकरण वापस रखने के बाद फोटो अपलोड करें। प्रबंधक फोटो व उपकरण की जांच कर वापसी स्वीकार करेंगे (नुकसान होने पर वॉलेट से उचित जुर्माना कटेगा)।"
              : "Upload a photo after delivering the tool to the shop. The Manager will inspect the condition and accept delivery in (any damage penalty is deducted fairly from your Wallet)."}
          </div>
          <CameraPhotoPicker
            file={returnPhotoFile}
            onChange={setReturnPhotoFile}
            lang={lang}
            label={lang === "hi" ? "वापसी के बाद फोटो (अनिवार्य)" : "Shop Delivery Photo (Required)"}
          />
          <div>
            <label className="dharti-label">{lang === "hi" ? "टिप्पणी (वैकल्पिक)" : "Note (Optional)"}</label>
            <input className="dharti-input" value={returnReqNote} onChange={(e) => setReturnReqNote(e.target.value)} placeholder={lang === "hi" ? "उदा: साफ करके दुकान पर जमा किया" : "e.g. Cleaned and handed over at shop"} />
          </div>
          <button type="submit" className="dharti-btn-primary w-full py-3">{lang === "hi" ? "फोटो भेजें व वापसी दर्ज करें" : "Submit Delivery Photo to Manager"}</button>
        </form>
      </Modal>

      <Modal open={groupModal} onClose={() => setGroupModal(false)} title={lang === "hi" ? "नया सरपंच / ग्राम समूह बनाएं" : "Create Sarpanch / Village Group"}>
        <form onSubmit={submitGroup} className="space-y-3">
          <div>
            <label className="dharti-label">{lang === "hi" ? "समूह का नाम" : "Group Title"}</label>
            <input className="dharti-input" required value={groupForm.title} onChange={(e) => setGroupForm({ ...groupForm, title: e.target.value })} placeholder="e.g. Sanwer Kharif Collective" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">{lang === "hi" ? "गांव" : "Village"}</label>
              <select className="dharti-input" required value={groupForm.village_id} onChange={(e) => setGroupForm({ ...groupForm, village_id: e.target.value })}>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.villages || []).map((v: any) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="dharti-label">{lang === "hi" ? "छूट (%)" : "Discount (%)"}</label>
              <input className="dharti-input" type="number" min="0" max="25" value={groupForm.discount_pct} onChange={(e) => setGroupForm({ ...groupForm, discount_pct: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">{lang === "hi" ? "सरपंच नाम" : "Sarpanch Name"}</label>
              <input className="dharti-input" value={groupForm.sarpanch_name} onChange={(e) => setGroupForm({ ...groupForm, sarpanch_name: e.target.value })} placeholder="Optional" />
            </div>
            <div>
              <label className="dharti-label">{lang === "hi" ? "सरपंच मोबाइल" : "Sarpanch Phone"}</label>
              <input className="dharti-input" value={groupForm.sarpanch_phone} onChange={(e) => setGroupForm({ ...groupForm, sarpanch_phone: e.target.value })} placeholder="Optional" />
            </div>
          </div>
          <div>
            <label className="dharti-label">{lang === "hi" ? "लक्षित तारीख" : "Target Date"}</label>
            <input className="dharti-input" type="date" value={groupForm.target_date} onChange={(e) => setGroupForm({ ...groupForm, target_date: e.target.value })} />
          </div>
          <button type="submit" className="dharti-btn-lime w-full py-2.5">
            {lang === "hi" ? "समूह बनाएं" : "Create Village Group"}
          </button>
        </form>
      </Modal>

      <Modal open={!!previewPhoto} onClose={() => setPreviewPhoto(null)} title={previewPhoto?.caption || (lang === "hi" ? "खेत की फोटो" : "Field Photo Review")}>
        {previewPhoto && (
          <div className="space-y-3">
            <img src={previewPhoto.url} alt={previewPhoto.caption || "Field photo"} className="w-full max-h-[70vh] object-contain rounded-xl border border-cream-200 bg-charcoal-900/5" />
            {previewPhoto.caption && <div className="text-xs text-charcoal-600 font-semibold text-center">{previewPhoto.caption}</div>}
          </div>
        )}
      </Modal>

      <Modal open={!!rzpDemoModal} onClose={() => setRzpDemoModal(null)} title="Razorpay Payment Gateway">
        {rzpDemoModal && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-[#0B2447] text-white space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-base">DHARTI Agri Rentals</span>
                <span className="px-2 py-0.5 rounded bg-[#3395FF] text-white text-[10px] font-bold">RAZORPAY</span>
              </div>
              <div className="text-sky-200">{rzpDemoModal.description}</div>
              <div className="font-display font-extrabold text-2xl pt-1">{formatINR(rzpDemoModal.amount)}</div>
              <div className="text-[11px] font-mono text-sky-300">Order ID: {rzpDemoModal.orderId} · Gateway: Razorpay</div>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-charcoal-700">
              <span className="px-2.5 py-1 rounded-lg bg-cream-100 border border-cream-300">UPI / GPay / PhonePe</span>
              <span className="px-2.5 py-1 rounded-lg bg-cream-100 border border-cream-300">Debit / Credit Card</span>
              <span className="px-2.5 py-1 rounded-lg bg-cream-100 border border-cream-300">NetBanking</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRzpDemoModal(null)}
                className="dharti-btn-secondary flex-1 py-2.5"
              >
                {lang === "hi" ? "रद्द करें" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={rzpLoading}
                onClick={async () => {
                  setRzpLoading(true);
                  try {
                    const fakePayId = `pay_rzp_${Math.random().toString(36).slice(2, 12)}`;
                    const ok = await verifyRazorpayPayment({
                      purpose: rzpDemoModal.purpose,
                      amount: rzpDemoModal.amount,
                      invoice_id: rzpDemoModal.invoiceId,
                      razorpay_order_id: rzpDemoModal.orderId,
                      razorpay_payment_id: fakePayId,
                      mode: "DEMO",
                    });
                    if (ok) setRzpDemoModal(null);
                  } finally {
                    setRzpLoading(false);
                  }
                }}
                className="flex-1 rounded-xl bg-[#3395FF] hover:bg-[#2382ea] text-white font-bold py-2.5 transition disabled:opacity-60"
              >
                {rzpLoading ? "Processing..." : (lang === "hi" ? `Razorpay से ${formatINR(rzpDemoModal.amount)} भुगतान करें` : `Confirm & Pay ${formatINR(rzpDemoModal.amount)}`)}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </PortalShell>
  );
}
