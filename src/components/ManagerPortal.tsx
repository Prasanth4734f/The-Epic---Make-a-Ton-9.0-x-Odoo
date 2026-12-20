"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity, Bell, Boxes, Calendar, CloudRain, CreditCard,
  Hammer, LayoutDashboard, ListOrdered, Map, MessageSquare, Plus, ReceiptText,
  Send, ShieldCheck, Tractor, UserCog, Users, Wrench,
} from "lucide-react";
import { PortalShell, type NavItem } from "./PortalShell";
import { EmptyState, Modal, StatCard, StatusBadge, Toast } from "./ui";
import { EQUIPMENT_IMAGES, POSSIBLE_REPAIR_TYPES, formatDateTime, formatINR } from "@/lib/constants";

interface UserInfo {
  userId: number;
  name: string;
  email: string;
  role: string;
}

const MANAGER_NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "farmers", label: "Farmers & Fields", icon: Users },
  { id: "bookings", label: "Bookings & Queue", icon: ListOrdered },
  { id: "live", label: "Live Operations", icon: Activity },
  { id: "queries", label: "Farmer Queries", icon: MessageSquare },
  { id: "weather", label: "Weather & Rainfall", icon: CloudRain },
  { id: "tools", label: "Equipments & Tools", icon: Hammer },
  { id: "maintenance", label: "Maintenance & Parts", icon: Wrench },
  { id: "mechanic_chat", label: "Mechanic Chat", icon: MessageSquare },
  { id: "billing", label: "Billing & Payments", icon: ReceiptText },
  { id: "wages", label: "Operator Payments", icon: CreditCard },
  { id: "notifications", label: "Notifications", icon: Bell },
];

export function ManagerPortal({ user }: { user: UserInfo }) {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  // Meta & Live data
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [meta, setMeta] = useState<any>({ villages: [], crops: [], categories: [], mechanics: [], settings: {} });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [farmers, setFarmers] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [fields, setFields] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bookings, setBookings] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [queries, setQueries] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [equipment, setEquipment] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [operators, setOperators] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [jobs, setJobs] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [toolsData, setToolsData] = useState<any>({ tools: [], rentals: [], deposits: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [maint, setMaint] = useState<any>({ breakdowns: [], records: [], serviceAlerts: [], mechanics: [], spareParts: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [rain, setRain] = useState<any>({ records: [], thresholdMm: 100, cumulativeMm: 0, thresholdReached: false });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [liveWeather, setLiveWeather] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [invoices, setInvoices] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [payments, setPayments] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [wages, setWages] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [notifications, setNotifications] = useState<any[]>([]);

  // Modals & forms
  const [farmerModal, setFarmerModal] = useState(false);
  const [operatorModal, setOperatorModal] = useState(false);
  const [mechanicModal, setMechanicModal] = useState(false);
  const [operatorForm, setOperatorForm] = useState({ name: "", phone: "", email: "", password: "", hourly_wage_rate: "150", license_no: "" });
  const [mechanicForm, setMechanicForm] = useState({ name: "", phone: "", email: "", password: "", specialty: "Engine & Hydraulics", workshop_location: "Indore Main Workshop" });
  const [fieldModal, setFieldModal] = useState(false);
  const [bookingModal, setBookingModal] = useState(false);
  const [sarpanchModal, setSarpanchModal] = useState(false);
  const [sarpanchForm, setSarpanchForm] = useState({
    title: "Village Sowing Group",
    village_id: "",
    sarpanch_name: "",
    sarpanch_phone: "",
    discount_pct: "10",
    target_date: new Date().toISOString().slice(0, 10),
    category_id: "",
    selectedFieldIds: [] as string[],
    notes: "",
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [resolveModal, setResolveModal] = useState<any>(null);
  const [allocModal, setAllocModal] = useState<number | null>(null);
  const [overrideModal, setOverrideModal] = useState<{ booking_id: number; current: number } | null>(null);
  const [toolCheckoutModal, setToolCheckoutModal] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [reviewJobModal, setReviewJobModal] = useState<any>(null);
  const [addToolModal, setAddToolModal] = useState(false);
  const [addMachineModal, setAddMachineModal] = useState(false);
  const [newMachineForm, setNewMachineForm] = useState({ asset_code: "", category_id: "", name: "", registration_no: "", model: "", service_interval_hours: "250", expected_mileage_lph: "4.5", purchase_cost: "0" });
  const [newToolForm, setNewToolForm] = useState({ tool_code: "", name: "", tool_type: "BATTERY_SPRAYER", daily_rate: "300", deposit_amount: "1000", condition_notes: "Good working condition" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [toolReturnModal, setToolReturnModal] = useState<any>(null);
  const [payModal, setPayModal] = useState<{ invoice_id: number; invoice_no: string; balance: number } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bdAssignModal, setBdAssignModal] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [subAssignModal, setSubAssignModal] = useState<any>(null);
  const [subAssignForm, setSubAssignForm] = useState({
    substitute_operator_id: "",
    hours_worked_outgoing: "0",
    current_meter: "",
    handover_notes: "",
    mark_outgoing_status: "ON_LEAVE" as "ON_LEAVE" | "AVAILABLE",
  });
  const [serviceModal, setServiceModal] = useState(false);
  const [rainForm, setRainForm] = useState({ village_id: "", reading_date: new Date().toISOString().slice(0, 10), rainfall_mm: "", notes: "" });

  const [farmerForm, setFarmerForm] = useState({ name: "", phone: "", village_id: "", address: "", preferred_language: "en", password: "", initial_wallet_deposit: "2000" });
  const [quickTopupAmt, setQuickTopupAmt] = useState("2000");
  const [fieldForm, setFieldForm] = useState({ farmer_id: "", field_name: "", village_id: "", crop_id: "", area_value: "", input_unit: "BIGHA", custom_bigha_factor: "0.625", survey_number: "" });
  const [bookingForm, setBookingForm] = useState({ farmer_id: "", field_id: "", category_id: "", source: "TELEPHONE", preferred_date: new Date().toISOString().slice(0, 10), notes: "", voice_note_ref: "" });
  const [resolveForm, setResolveForm] = useState({ status: "RESOLVED", resolution_notes: "" });
  const [allocForm, setAllocForm] = useState({ equipment_id: "", operator_id: "", scheduled_date: new Date().toISOString().slice(0, 10) });
  const [overrideForm, setOverrideForm] = useState({ new_position: "1", reason: "" });
  const [toolOutForm, setToolOutForm] = useState({ tool_id: "", farmer_id: "", checkout_date: new Date().toISOString().slice(0, 10), expected_return_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), deposit_collected: "1000", notes: "" });
  const [toolRetForm, setToolRetForm] = useState({ actual_return_date: new Date().toISOString().slice(0, 10), condition_status: "GOOD" as "GOOD" | "BAD", damage_deduction: "0", damage_description: "", late_fee_override: "", condition_notes: "", debit_from_wallet: false });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [approveToolModal, setApproveToolModal] = useState<any>(null);
  const [approvePhotoFile, setApprovePhotoFile] = useState<File | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [walletsData, setWalletsData] = useState<{ farmerWallets: any[]; operatorWallets: any[]; companyWallet?: { balance: number } }>({ farmerWallets: [], operatorWallets: [], companyWallet: { balance: 0 } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [opLeaves, setOpLeaves] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [slotExtensions, setSlotExtensions] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [extForwardBookingId, setExtForwardBookingId] = useState<Record<number, string>>({});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [repairHistoryEq, setRepairHistoryEq] = useState<any>(null);
  const [eqCategoryFilter, setEqCategoryFilter] = useState<string>("ALL");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [serviceBlocks, setServiceBlocks] = useState<any[]>([]);
  const [walletModal, setWalletModal] = useState<{ ownerType: "FARMER" | "OPERATOR"; ownerId: number; name: string; balance: number; mode: "DEBIT" | "CREDIT" } | null>(null);
  const [walletForm, setWalletForm] = useState({ amount: "", description: "" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [historyModal, setHistoryModal] = useState<any>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [inlineRisk, setInlineRisk] = useState<any>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "CASH", upi_ref: "", notes: "" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [pendingCashOtps, setPendingCashOtps] = useState<any[]>([]);
  const [cashOtpInputs, setCashOtpInputs] = useState<Record<number, string>>({});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [payOpModal, setPayOpModal] = useState<any>(null);
  const [payOpForm, setPayOpForm] = useState({ amount: "", hours_worked: "" });
  const [bdAssignForm, setBdAssignForm] = useState({ mechanic_id: "", alt_equipment_id: "", status: "ASSIGNED", downtime_hours: "0", repair_cost: "0", part_id: "", part_qty: "1" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [mechChatMessages, setMechChatMessages] = useState<any[]>([]);
  const [mechChatInput, setMechChatInput] = useState("");
  const [serviceForm, setServiceForm] = useState({ equipment_id: "", mechanic_id: "", service_type: "Scheduled Engine Oil & Filter Service", engine_hours_at_service: "0", parts_cost: "0", labor_cost: "0", notes: "" });

  const loadAll = useCallback(async () => {
    const [mRes, fRes, flRes, bRes, qRes, eRes, oRes, jRes, tRes, mtRes, rRes, iRes, wRes, nRes, wlRes, lvRes, exRes, sbRes, otpRes, chRes] = await Promise.all([
      fetch("/api/meta"),
      fetch("/api/farmers"),
      fetch("/api/fields"),
      fetch("/api/bookings"),
      fetch("/api/complaints"),
      fetch("/api/equipment"),
      fetch("/api/operators"),
      fetch("/api/jobs"),
      fetch("/api/tools"),
      fetch("/api/maintenance"),
      fetch("/api/rainfall"),
      fetch("/api/finance/invoices"),
      fetch("/api/finance/wages"),
      fetch("/api/notifications"),
      fetch("/api/wallet"),
      fetch("/api/operators/leaves"),
      fetch("/api/extensions"),
      fetch("/api/mechanic/service-block"),
      fetch("/api/finance/cash-otp"),
      fetch("/api/chat?thread=MANAGER_MECHANIC"),
    ]);
    if (mRes.ok) {
      const m = await mRes.json();
      setMeta(m);
      if (!farmerForm.village_id && m.villages?.[0]) {
        setFarmerForm((p) => ({ ...p, village_id: String(m.villages[0].id) }));
        setFieldForm((p) => ({ ...p, village_id: String(m.villages[0].id), crop_id: String(m.crops?.[0]?.id || "") }));
        setRainForm((p) => ({ ...p, village_id: String(m.villages[0].id) }));
      }
      if (!bookingForm.category_id && m.categories?.[0]) {
        setBookingForm((p) => ({ ...p, category_id: String(m.categories[0].id) }));
      }
      if (!newMachineForm.category_id && m.categories?.[0]) {
        setNewMachineForm((p) => ({ ...p, category_id: String(m.categories[0].id) }));
      }
    }
    if (fRes.ok) setFarmers((await fRes.json()).farmers || []);
    if (flRes.ok) setFields((await flRes.json()).fields || []);
    if (bRes.ok) setBookings((await bRes.json()).bookings || []);
    if (qRes.ok) setQueries((await qRes.json()).complaints || []);
    if (eRes.ok) setEquipment((await eRes.json()).equipment || []);
    if (oRes.ok) setOperators((await oRes.json()).operators || []);
    if (jRes.ok) setJobs((await jRes.json()).jobs || []);
    if (tRes.ok) setToolsData(await tRes.json());
    if (mtRes.ok) setMaint(await mtRes.json());
    if (rRes.ok) setRain(await rRes.json());
    if (iRes.ok) {
      const idata = await iRes.json();
      setInvoices(idata.invoices || []);
      setPayments(idata.payments || []);
    }
    if (wRes.ok) setWages((await wRes.json()).wages || []);
    if (nRes.ok) setNotifications((await nRes.json()).notifications || []);
    if (wlRes.ok) {
      const wld = await wlRes.json();
      setWalletsData({ farmerWallets: wld.farmerWallets || [], operatorWallets: wld.operatorWallets || [], companyWallet: wld.companyWallet || { balance: 0 } });
    }
    if (lvRes.ok) setOpLeaves((await lvRes.json()).leaves || []);
    if (exRes.ok) setSlotExtensions((await exRes.json()).extensions || []);
    if (sbRes.ok) setServiceBlocks((await sbRes.json()).serviceBlocks || []);
    if (otpRes.ok) setPendingCashOtps((await otpRes.json()).pendingCashOtps || []);
    if (chRes.ok) setMechChatMessages((await chRes.json()).messages || []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeTab !== "weather") return;
    fetch("/api/weather?city=Indore")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setLiveWeather(d);
      })
      .catch(() => {});
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "mechanic_chat") return;
    const t = setInterval(() => {
      fetch("/api/chat?thread=MANAGER_MECHANIC")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.messages) setMechChatMessages(d.messages);
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [activeTab]);

  const sendMechChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mechChatInput.trim()) return;
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ thread_type: "MANAGER_MECHANIC", message: mechChatInput.trim() }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setMechChatInput("");
      loadAll();
    } else {
      showToast(d.error || "Failed to send message", "error");
    }
  };

  const showToast = (msg: string, type: "success" | "error" = "success") => setToast({ msg, type });

  const handleQuickFarmerTopup = async (farmerId: number, amt: number) => {
    if (!farmerId || !amt || amt <= 0) {
      showToast("Enter a valid top-up amount", "error");
      return;
    }
    const res = await fetch("/api/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "MANAGER_CREDIT",
        owner_type: "FARMER",
        owner_id: farmerId,
        amount: amt,
        description: "Cash/UPI deposit added by Manager during phone/missed-call booking",
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(`Added ₹${amt} to farmer wallet!`);
      loadAll();
    } else {
      showToast(d.error || "Failed to add wallet funds", "error");
    }
  };

  const submitFarmer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/farmers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(farmerForm) });
    const d = await res.json();
    if (res.ok) {
      setFarmerModal(false);
      setFarmerForm({ ...farmerForm, name: "", phone: "", address: "", password: "", initial_wallet_deposit: "2000" });
      showToast(`Farmer registered: ${d.farmer.farmer_code} · Login: ${farmerForm.phone} (or ${farmerForm.phone}@farmer.dharti.in)${Number(farmerForm.initial_wallet_deposit || 0) > 0 ? ` · Wallet ₹${farmerForm.initial_wallet_deposit}` : ""}`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/operators", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(operatorForm) });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setOperatorModal(false);
      showToast(`Operator created: ${d.operator.operator_code} · Login: ${operatorForm.phone} (or ${d.operator.email})`);
      setOperatorForm({ name: "", phone: "", email: "", password: "", hourly_wage_rate: "150", license_no: "" });
      loadAll();
    } else showToast(d.error || "Failed to create operator", "error");
  };

  const submitMechanic = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/mechanics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mechanicForm) });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setMechanicModal(false);
      showToast(`Mechanic created: ${d.mechanic.name} · Login: ${mechanicForm.phone} (or ${d.mechanic.email})`);
      setMechanicForm({ name: "", phone: "", email: "", password: "", specialty: "Engine & Hydraulics", workshop_location: "Indore Main Workshop" });
      loadAll();
    } else showToast(d.error || "Failed to create mechanic", "error");
  };

  const submitField = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/fields", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fieldForm) });
    const d = await res.json();
    if (res.ok) {
      setFieldModal(false);
      showToast(`Field saved (${d.field.area_acres} acres)`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bookingForm) });
    const d = await res.json();
    if (res.ok) {
      setBookingModal(false);
      showToast(`Booking ${d.booking.bookingCode} created! Queue #${d.booking.queuePos} (Hindi SMS ready)`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitResolveQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveModal) return;
    const res = await fetch("/api/complaints", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: resolveModal.id, status: resolveForm.status, resolution_notes: resolveForm.resolution_notes }),
    });
    const d = await res.json();
    if (res.ok) {
      setResolveModal(null);
      setResolveForm({ status: "RESOLVED", resolution_notes: "" });
      showToast("Query updated & reply sent to Farmer Portal");
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocModal) return;
    const res = await fetch("/api/bookings/allocate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: allocModal, ...allocForm }),
    });
    const d = await res.json();
    if (res.ok) {
      setAllocModal(null);
      showToast(`Allocated! Job ${d.result.jobCode} sent to operator (travel ~${d.result.travelMins} mins)`);
      loadAll();
    } else showToast(d.error || "Allocation conflict", "error");
  };

  const submitOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideModal) return;
    const res = await fetch("/api/bookings/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        booking_id: overrideModal.booking_id,
        action: "CANCEL",
        reason: overrideForm.reason || "Cancelled by Manager",
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setOverrideModal(null);
      setOverrideForm({ new_position: "1", reason: "" });
      showToast("Allocation cancelled");
      loadAll();
    } else showToast(d.error || "Failed to cancel allocation", "error");
  };

  const submitAssignSubstitute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subAssignModal) return;
    const res = await fetch(`/api/jobs/${subAssignModal.id}/substitute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ASSIGN_SUBSTITUTE",
        substitute_operator_id: Number(subAssignForm.substitute_operator_id),
        hours_worked_outgoing: Number(subAssignForm.hours_worked_outgoing || 0),
        current_meter: subAssignForm.current_meter ? Number(subAssignForm.current_meter) : null,
        handover_notes: subAssignForm.handover_notes,
        mark_outgoing_status: subAssignForm.mark_outgoing_status,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(
        `Substitute assigned: ${d.result?.fromOperator} → ${d.result?.toOperator}${d.result?.partialWageAmount > 0 ? ` (₹${d.result.partialWageAmount} partial wage logged)` : ""}`
      );
      setSubAssignModal(null);
      loadAll();
    } else {
      showToast(d.error || "Failed to assign substitute", "error");
    }
  };

  const submitRainfall = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/rainfall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rainForm) });
    const d = await res.json();
    if (res.ok) {
      setRainForm({ ...rainForm, rainfall_mm: "", notes: "" });
      showToast(d.result.thresholdReached ? `Alert! Cumulative rainfall ${d.result.cumulative} mm reached sowing threshold!` : `Rainfall recorded (${d.result.cumulative} mm total)`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitToolCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/tools/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(toolOutForm) });
    const d = await res.json();
    if (res.ok) {
      setToolCheckoutModal(false);
      showToast(`Tool checked out (${d.result.rentalCode})`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitAddMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/equipment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newMachineForm) });
    const d = await res.json();
    if (res.ok) {
      setAddMachineModal(false);
      setNewMachineForm({ ...newMachineForm, asset_code: "", name: "", registration_no: "", model: "", purchase_cost: "0" });
      showToast("New machine added to fleet & available for allocation");
      loadAll();
    } else showToast(d.error || "Failed to add machine", "error");
  };

  const submitAddTool = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newToolForm) });
    const d = await res.json();
    if (res.ok) {
      setAddToolModal(false);
      setNewToolForm({ tool_code: "", name: "", tool_type: "BATTERY_SPRAYER", daily_rate: "300", deposit_amount: "1000", condition_notes: "Good working condition" });
      showToast("New tool added to inventory & visible to farmers");
      loadAll();
    } else showToast(d.error || "Failed to add tool", "error");
  };

  const submitToolReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toolReturnModal) return;
    const res = await fetch("/api/tools/return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rental_id: toolReturnModal.id,
        actual_return_date: toolRetForm.actual_return_date,
        condition_status: toolRetForm.condition_status,
        damage_deduction: toolRetForm.condition_status === "BAD" ? Number(toolRetForm.damage_deduction || 0) : 0,
        damage_description: toolRetForm.damage_description,
        late_fee_override: toolRetForm.late_fee_override !== "" ? Number(toolRetForm.late_fee_override) : undefined,
        condition_notes: toolRetForm.condition_notes,
        debit_from_wallet: toolRetForm.debit_from_wallet,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setToolReturnModal(null);
      setToolRetForm((p) => ({ ...p, debit_from_wallet: false, damage_description: "", damage_deduction: "0" }));
      showToast(`Approved (${d.result.conditionStatus})! ${d.result.daysRented} days · Bill: ${formatINR(d.result.finalBillAmount)} (${d.result.invoiceNo})`);
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitApproveTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveToolModal) return;
    if (!approvePhotoFile) {
      showToast("Please upload the present equipment photo before approving.", "error");
      return;
    }
    const fd = new FormData();
    fd.append("file", approvePhotoFile);
    const upRes = await fetch("/api/upload", { method: "POST", body: fd });
    const upData = await upRes.json();
    if (!upRes.ok || !upData.file_url) {
      showToast("Photo upload failed. Please retry.", "error");
      return;
    }
    const res = await fetch("/api/tools/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rental_id: approveToolModal.id, action: "APPROVE", checkout_photo_url: upData.file_url }),
    });
    const d = await res.json();
    if (res.ok) {
      setApproveToolModal(null);
      setApprovePhotoFile(null);
      showToast(`Approved ${d.result.rentalCode} with present condition photo!`);
      loadAll();
    } else showToast(d.error || "Approval failed", "error");
  };

  const rejectToolRequest = async (rentalId: number) => {
    const res = await fetch("/api/tools/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rental_id: rentalId, action: "REJECT", reason: "Rejected by manager" }),
    });
    if (res.ok) {
      showToast("Tool request rejected and tool set back to AVAILABLE.");
      loadAll();
    } else showToast("Failed to reject request", "error");
  };

  const openFarmerHistory = async (farmerId: number) => {
    setHistoryLoading(true);
    setHistoryModal({ loading: true });
    try {
      const res = await fetch(`/api/farmers/${farmerId}/history`);
      if (res.ok) setHistoryModal(await res.json());
      else {
        setHistoryModal(null);
        showToast("Failed to load farmer history", "error");
      }
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleLeaveDecision = async (leaveId: number, action: "APPROVE" | "REJECT", reassignBookingId?: number | null) => {
    const res = await fetch("/api/operators/leaves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, leave_id: leaveId }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Leave ${action === "APPROVE" ? "approved" : "rejected"}!`);
      await loadAll();
      if (action === "APPROVE" && reassignBookingId) {
        const bk = bookings.find((b) => b.id === reassignBookingId);
        setAllocModal(reassignBookingId);
        setAllocForm({ equipment_id: "", operator_id: "", scheduled_date: bk?.preferred_date || new Date().toISOString().slice(0, 10) });
      }
    } else showToast(d.error || "Leave action failed", "error");
  };

  const handleExtensionAction = async (
    jobId: number,
    extId: number,
    action: "MANAGER_ASK_FARMER" | "MANAGER_NOTIFY_OPERATOR",
    nextBookingId?: number
  ) => {
    const res = await fetch(`/api/jobs/${jobId}/extend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        extension_id: extId,
        next_booking_id: nextBookingId,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(action === "MANAGER_ASK_FARMER" ? "Sent delay request to next-slot farmer!" : "Notification sent to operator!");
      loadAll();
    } else showToast(d.error || "Extension action failed", "error");
  };

  const updateEquipmentStatus = async (eqId: number, status: "AVAILABLE" | "MAINTENANCE" | "BREAKDOWN") => {
    const res = await fetch("/api/equipment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: eqId, status }),
    });
    if (res.ok) {
      showToast(status === "AVAILABLE" ? "Machine approved & set AVAILABLE!" : `Machine blocked as ${status}`);
      loadAll();
    } else showToast("Failed to update machine status", "error");
  };

  const sendServiceAlerts = async () => {
    const res = await fetch("/api/equipment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SEND_SERVICE_ALERTS" }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Service alerts sent to Operators & Manager (${d.alerted} machine(s) due/upcoming)!`);
      loadAll();
    } else showToast("Failed to send service alerts", "error");
  };

  const updateToolStatus = async (toolId: number, status: "AVAILABLE" | "DAMAGED" | "MAINTENANCE") => {
    const res = await fetch("/api/tools", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: toolId, status }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Tool status updated to ${status}`);
      loadAll();
    } else showToast(d.error || "Failed to update tool status", "error");
  };

  const loadInlineRisk = async (farmerId: number) => {
    setInlineRisk(null);
    const res = await fetch(`/api/farmers/${farmerId}/history`);
    if (res.ok) setInlineRisk(await res.json());
  };

  const submitWalletAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletModal) return;
    const res = await fetch("/api/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: walletModal.mode === "DEBIT" ? "MANAGER_DEBIT" : "MANAGER_CREDIT",
        owner_type: walletModal.ownerType,
        owner_id: walletModal.ownerId,
        amount: Number(walletForm.amount),
        description: walletForm.description || `${walletModal.mode === "DEBIT" ? "Debited" : "Credited"} by Manager`,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setWalletModal(null);
      setWalletForm({ amount: "", description: "" });
      showToast(`Wallet updated! New balance: ${formatINR(d.result.balanceAfter)}`);
      loadAll();
    } else showToast(d.error || "Wallet update failed", "error");
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    const res = await fetch("/api/finance/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoice_id: payModal.invoice_id, ...payForm }),
    });
    const d = await res.json();
    if (res.ok) {
      setPayModal(null);
      showToast(`Payment ${d.result.paymentRef} recorded! Balance: ${formatINR(d.result.newBalance)}`);
      loadAll();
    } else showToast(d.error || "Payment failed", "error");
  };

  const submitBdAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bdAssignModal) return;
    const res = await fetch(`/api/maintenance/breakdown/${bdAssignModal.id}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...bdAssignForm,
        part_id: bdAssignForm.part_id || null,
        alt_equipment_id: bdAssignForm.alt_equipment_id || null,
        mechanic_id: bdAssignForm.mechanic_id || null,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setBdAssignModal(null);
      showToast("Breakdown updated & inventory adjusted");
      loadAll();
    } else showToast(d.error || "Failed", "error");
  };

  const submitService = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/maintenance/service", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(serviceForm) });
    if (res.ok) {
      setServiceModal(false);
      showToast("Service completed & engine-hour counter reset");
      loadAll();
    } else showToast("Failed to save service", "error");
  };

  const adjustPart = async (partId: number, txnType: "IN" | "OUT", qty: number) => {
    const res = await fetch("/api/spare-parts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ part_id: partId, txn_type: txnType, quantity: qty, notes: "Manager manual update" }),
    });
    if (res.ok) {
      showToast(`Stock ${txnType} updated`);
      loadAll();
    } else {
      const d = await res.json();
      showToast(d.error || "Failed", "error");
    }
  };

  const submitPayOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOpModal) return;
    const res = await fetch("/api/finance/wages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "PAY_OPERATOR",
        operator_id: payOpModal.id,
        amount: Number(payOpForm.amount),
        hours_worked: payOpForm.hours_worked ? Number(payOpForm.hours_worked) : undefined,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setPayOpModal(null);
      setPayOpForm({ amount: "", hours_worked: "" });
      showToast(`Paid ${formatINR(Number(payOpForm.amount))} to ${payOpModal.name}!`);
      loadAll();
    } else showToast(d.error || "Payment failed", "error");
  };

  const payOperatorWage = async (wageId: number) => {
    const res = await fetch("/api/finance/wages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wage_id: wageId }),
    });
    if (res.ok) {
      showToast("Operator wage marked PAID & operator notified");
      loadAll();
    } else showToast("Failed to mark wage paid", "error");
  };

  const updateJobStatus = async (jobId: number, status: string) => {
    const res = await fetch(`/api/jobs/${jobId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Job status updated to ${status}`);
      loadAll();
    } else {
      showToast(d.error || "Status update failed", "error");
    }
  };

  const q = search.trim().toLowerCase();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matchQ = (...vals: any[]) =>
    !q || vals.some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));

  const pendingBookings = bookings.filter((b) => b.status === "QUEUED" || b.status === "WAITING");
  const fPendingBookings = pendingBookings.filter((b) =>
    matchQ(b.booking_code, b.farmer_name, b.village_name, b.category_name, b.source, b.preferred_date, b.notes)
  );
  const fFarmers = farmers.filter((f) => matchQ(f.farmer_code, f.name, f.village_name, f.phone));
  const fBookings = bookings.filter((b) =>
    matchQ(b.booking_code, b.farmer_name, b.village_name, b.category_name, b.source, b.preferred_date, b.allocated_asset_code, b.allocated_operator_name, b.status)
  );
  const fQueries = queries.filter((qr) => matchQ(qr.farmer_name, qr.village_name, qr.subject, qr.message, qr.status));
  const fJobs = jobs.filter((j) =>
    matchQ(j.job_code, j.booking_code, j.farmer_name, j.village_name, j.asset_code, j.operator_name, j.category_name, j.status)
  );
  const fEquipment = equipment.filter((e) =>
    matchQ(e.asset_code, e.name, e.category_name, e.model, e.registration_no, e.status)
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fRentals = (toolsData.rentals || []).filter((r: any) =>
    matchQ(r.rental_code, r.tool_name, r.tool_code, r.farmer_name, r.village_name, r.status)
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fBreakdowns = (maint.breakdowns || []).filter((b: any) =>
    matchQ(b.breakdown_code, b.asset_code, b.description, b.mechanic_name, b.status)
  );
  const fInvoices = invoices.filter((i) =>
    matchQ(i.invoice_no, i.farmer_name, i.village_name, i.asset_code, i.job_code, i.status)
  );
  const fPayments = payments.filter((p) =>
    matchQ(p.payment_ref, p.invoice_no, p.farmer_name, p.method)
  );
  const fOperators = operators.filter((op) =>
    matchQ(op.operator_code, op.name, op.phone, op.status)
  );
  const fWages = wages.filter((w) =>
    matchQ(w.operator_name, w.job_code, w.work_date, w.paid_status)
  );
  const fNotifications = notifications.filter((n) =>
    matchQ(n.title, n.message, n.type)
  );
  const openBreakdowns = (maint.breakdowns || []).filter((b: { status: string }) => b.status !== "RESOLVED");
  const fieldsForSelectedFarmer = fields.filter((fl) => String(fl.farmer_id) === bookingForm.farmer_id);

  // Live deposit refund preview
  const retPreviewRefund = toolReturnModal
    ? Math.max(0, Number(toolReturnModal.deposit_collected) - Number(toolRetForm.damage_deduction || 0) - Number(toolRetForm.late_fee_override || 0))
    : 0;

  return (
    <PortalShell
      roleTitle="Rental Manager"
      roleSubtitle="Operations Control Centre"
      userName={user.name}
      userEmail={user.email}
      navItems={MANAGER_NAV.map((n) => ({
        ...n,
        badge: n.id === "queries"
          ? queries.filter((q) => q.status !== "RESOLVED").length
          : n.id === "bookings"
            ? pendingBookings.length
            : n.id === "live"
              ? opLeaves.filter((l) => l.status === "PENDING").length
              : undefined,
      }))}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* DASHBOARD */}
      {activeTab === "dashboard" && (
        <div className="space-y-5">
          {rain.thresholdReached && (
            <div className="p-4 rounded-2xl bg-amber-100 border border-amber-300 text-amber-950 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold">
                <CloudRain className="w-5 h-5 text-amber-700 shrink-0" />
                Soybean Sowing Rainfall Threshold Reached! ({rain.cumulativeMm} mm / {rain.thresholdMm} mm). Expect high Seed Drill & Tractor demand.
              </div>
              <button onClick={() => setActiveTab("weather")} className="text-xs font-bold underline shrink-0">View Weather</button>
            </div>
          )}

          {jobs.filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status)).length > 0 && (
            <div className="dharti-card p-4 space-y-2 border-2 border-amber-400 bg-amber-50/90">
              <div className="font-display font-bold text-sm text-amber-950">
                Urgent: Mid-Field Substitute Operator Needed ({jobs.filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status)).length})
              </div>
              {jobs
                .filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status))
                .map((sj) => {
                  const reqTxt = String(sj.notes || "").match(/\[SUBSTITUTE_REQUESTED:\s*([^\]]+)\]/)?.[1] || "";
                  const hrsMatch = reqTxt.match(/hrs=([0-9.]+)/);
                  const meterMatch = reqTxt.match(/meter=([0-9.]+)/);
                  return (
                    <div key={sj.id} className="p-3 rounded-xl bg-white border border-amber-300 flex flex-wrap justify-between items-center gap-2 text-xs">
                      <div>
                        <b className="font-mono text-forest-900">{sj.job_code}</b> · {sj.asset_code} · Currently: <b>{sj.operator_name}</b> · {sj.village_name} ({sj.field_name})
                        <div className="text-amber-900 mt-0.5">{reqTxt}</div>
                      </div>
                      <button
                        onClick={() => {
                          setSubAssignForm({
                            substitute_operator_id: "",
                            hours_worked_outgoing: hrsMatch?.[1] || String(sj.actual_hours || 0),
                            current_meter: meterMatch?.[1] || String(sj.end_hour_meter ?? sj.start_hour_meter ?? ""),
                            handover_notes: "",
                            mark_outgoing_status: "ON_LEAVE",
                          });
                          setSubAssignModal(sj);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition"
                      >
                        ⇄ Assign Substitute
                      </button>
                    </div>
                  );
                })}
            </div>
          )}

          {opLeaves.filter((l) => l.status === "PENDING").length > 0 && (
            <div className="dharti-card p-4 space-y-2 border-2 border-red-300 bg-red-50/70">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div className="font-display font-bold text-sm text-red-900">
                  Urgent: Operator Leave Requests ({opLeaves.filter((l) => l.status === "PENDING").length}) — Available Substitute Operators: {operators.filter((o) => o.status === "AVAILABLE").length}
                </div>
              </div>
              {opLeaves.filter((l) => l.status === "PENDING").map((lv) => (
                <div key={lv.id} className="p-3 rounded-xl bg-white border border-red-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <span className="font-bold text-charcoal-900">{lv.operator_name}</span> ({lv.operator_code}) ·{" "}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${lv.leave_type === "SUDDEN" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>
                      {lv.leave_type} LEAVE
                    </span>{" "}
                    · Date: <b>{lv.leave_date}</b> · Requested: <b>{formatDateTime(lv.created_at)}</b>
                    {lv.job_code && <span className="ml-1 font-mono text-red-700 font-bold">({lv.job_code})</span>}
                    <div className="text-charcoal-600 mt-0.5">Reason: {lv.reason}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleLeaveDecision(lv.id, "APPROVE", lv.booking_id)}
                      className="dharti-btn-primary text-xs py-1.5 px-3"
                    >
                      {lv.booking_id ? "Approve & Assign Substitute" : "Approve Leave"}
                    </button>
                    <button
                      onClick={() => handleLeaveDecision(lv.id, "REJECT")}
                      className="rounded-xl border border-red-300 text-red-700 font-bold text-xs py-1.5 px-3"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Pending Queue" value={pendingBookings.length} sublabel="Ready to allocate" icon={ListOrdered} accent="earth" />
            <StatCard label="Active Field Jobs" value={jobs.filter((j) => !["VERIFIED", "CANCELLED"].includes(j.status)).length} sublabel="Live execution" icon={Activity} accent="lime" />
            <StatCard label="Machines Available" value={equipment.filter((e) => e.status === "AVAILABLE").length} sublabel={`Of ${equipment.length} fleet assets`} icon={Tractor} accent="forest" />
            <StatCard label="Open Breakdowns" value={openBreakdowns.length} sublabel="Needs mechanic attention" icon={Wrench} accent={openBreakdowns.length ? "red" : "forest"} />
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => setFarmerModal(true)} className="dharti-btn-secondary text-xs"><Plus className="w-3.5 h-3.5" /> Register Farmer</button>
            <button onClick={() => setOperatorModal(true)} className="dharti-btn-secondary text-xs"><UserCog className="w-3.5 h-3.5" /> Register Operator</button>
            <button onClick={() => setMechanicModal(true)} className="dharti-btn-secondary text-xs"><Wrench className="w-3.5 h-3.5" /> Register Mechanic</button>
            <button onClick={() => setFieldModal(true)} className="dharti-btn-secondary text-xs"><Plus className="w-3.5 h-3.5" /> Add Field (Bigha→Acre)</button>
            <button onClick={() => { setSarpanchForm((p) => ({ ...p, village_id: p.village_id || String(meta.villages?.[0]?.id || ""), category_id: p.category_id || String(meta.categories?.[0]?.id || "") })); setSarpanchModal(true); }} className="dharti-btn-secondary text-xs"><Users className="w-3.5 h-3.5" /> + Sarpanch Group Booking</button>
            <button onClick={() => setAddMachineModal(true)} className="dharti-btn-primary text-xs"><Plus className="w-3.5 h-3.5" /> Add Machine</button>
            <button onClick={() => setAddToolModal(true)} className="dharti-btn-secondary text-xs"><Plus className="w-3.5 h-3.5" /> Add Tool</button>
            <button onClick={() => setToolCheckoutModal(true)} className="dharti-btn-secondary text-xs"><Hammer className="w-3.5 h-3.5" /> Checkout Small Tool</button>
          </div>

          <div className="dharti-card p-5">
            <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Pending Fair Queue ({fPendingBookings.length})</h3>
            {fPendingBookings.length === 0 ? (
              <EmptyState title="Queue is empty" description="Bookings submitted from the Farmer Portal appear here in fair queue order." />
            ) : (
              <div className="space-y-2">
                {fPendingBookings.map((b) => (
                  <div key={b.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-forest-900">#{b.queue_position} · {b.booking_code}</span> — {b.farmer_name} ({b.village_name})
                      <div className="text-charcoal-500 mt-0.5">{b.category_name} · {b.area_acres} acres · {b.preferred_date} · Source: {b.source}</div>
                      {b.notes && !String(b.notes).includes("[REJECTED") && (
                        <div className="mt-1 inline-block px-2 py-0.5 rounded bg-forest-50 border border-forest-100 text-forest-800 text-[11px] font-semibold">
                          {b.notes}
                        </div>
                      )}
                      {String(b.notes || "").includes("[REJECTED") && (
                        <div className="mt-1 inline-block px-2 py-0.5 rounded bg-red-100 border border-red-200 text-red-800 text-[11px] font-semibold">
                          {b.notes}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => openFarmerHistory(b.farmer_id)} className="dharti-btn-secondary text-xs py-1.5 px-3">History</button>
                      <button onClick={() => setOverrideModal({ booking_id: b.id, current: b.queue_position })} className="dharti-btn-secondary text-xs py-1.5 px-3 text-red-700 border-red-200 hover:bg-red-50">Cancel - Allocation</button>
                      <button onClick={() => { setAllocModal(b.id); setAllocForm({ ...allocForm, equipment_id: "", scheduled_date: b.preferred_date }); loadInlineRisk(b.farmer_id); }} className="dharti-btn-primary text-xs py-1.5 px-3">Allocate</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FARMERS & FIELDS */}
      {activeTab === "farmers" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setFarmerModal(true)} className="dharti-btn-primary text-xs"><Plus className="w-3.5 h-3.5" /> Register Farmer</button>
            <button onClick={() => setFieldModal(true)} className="dharti-btn-lime text-xs"><Plus className="w-3.5 h-3.5" /> Register Field (Bigha/Acre)</button>
          </div>
          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Farmers ({fFarmers.length})</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                  <tr>
                    <th className="text-left px-4 py-3">ID</th><th className="text-left px-4 py-3">Name</th>
                    <th className="text-left px-4 py-3">Village</th><th className="text-left px-4 py-3">Phone</th>
                    <th className="text-right px-4 py-3">Acres</th><th className="text-right px-4 py-3">Dues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {fFarmers.map((f) => (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{f.farmer_code}</td>
                      <td className="px-4 py-2.5 font-semibold">{f.name}</td>
                      <td className="px-4 py-2.5">{f.village_name}</td>
                      <td className="px-4 py-2.5">{f.phone}</td>
                      <td className="px-4 py-2.5 text-right">{Number(f.total_acres || 0).toFixed(2)}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-earth-600">{formatINR(f.outstanding_dues)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button onClick={() => openFarmerHistory(f.id)} className="text-forest-700 font-bold hover:underline">History</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* BOOKINGS / QUEUE / CALENDAR / ALLOCATION / ROUTES */}
      {["bookings", "calendar", "queue", "machine_alloc", "op_alloc", "routes"].includes(activeTab) && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setSarpanchForm((p) => ({ ...p, village_id: p.village_id || String(meta.villages?.[0]?.id || ""), category_id: p.category_id || String(meta.categories?.[0]?.id || "") })); setSarpanchModal(true); }} className="dharti-btn-secondary text-xs"><Users className="w-3.5 h-3.5" /> + Sarpanch Group (Multi-Family)</button>
          </div>
          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
              {activeTab === "routes" ? "Village Travel Time & Route Dispatch" : `Bookings & Fair Queue (${fBookings.length})`}
            </div>
            {fBookings.length === 0 ? (
              <div className="p-6"><EmptyState title="No bookings yet" description="Create a booking request to populate the fair queue and allocate machines." /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                    <tr>
                      <th className="text-left px-4 py-3">Queue</th>
                      <th className="text-left px-4 py-3">Code</th>
                      <th className="text-left px-4 py-3">Farmer · Village</th>
                      <th className="text-left px-4 py-3">Machine</th>
                      <th className="text-left px-4 py-3">Date / Est Travel</th>
                      <th className="text-left px-4 py-3">Assigned</th>
                      <th className="text-left px-4 py-3">Status</th>
                      <th className="text-right px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {fBookings.map((b) => (
                      <tr key={b.id} className="hover:bg-cream-50">
                        <td className="px-4 py-2.5 font-bold">#{b.queue_position} {b.is_overridden === 1 && <span className="text-[10px] text-amber-700">(was #{b.original_position})</span>}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{b.booking_code}</td>
                        <td className="px-4 py-2.5">{b.farmer_name} · {b.village_name} ({b.distance_km} km)</td>
                        <td className="px-4 py-2.5">{b.category_name}</td>
                        <td className="px-4 py-2.5">{b.preferred_date} · ~{b.travel_time_mins || Math.max(15, Math.round(b.distance_km * 3))}m</td>
                        <td className="px-4 py-2.5">{b.allocated_asset_code ? `${b.allocated_asset_code} / ${b.allocated_operator_name}` : "—"}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={b.status} /></td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {!["COMPLETED", "VERIFIED", "CANCELLED"].includes(b.status) && (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setOverrideModal({ booking_id: b.id, current: b.queue_position })}
                                className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 text-[11px] font-bold hover:bg-red-100 transition"
                              >
                                Cancel - Allocation
                              </button>
                              <button
                                onClick={() => { setAllocModal(b.id); setAllocForm({ ...allocForm, equipment_id: "", scheduled_date: b.preferred_date }); }}
                                className="px-2.5 py-1 rounded-lg bg-forest-800 text-limeaccent-300 text-[11px] font-bold hover:bg-forest-900 transition"
                              >
                                {b.status === "ALLOCATED" || b.status === "IN_PROGRESS" ? "Reallocate" : "Allocate"}
                              </button>
                            </div>
                          )}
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

      {/* FARMER QUERIES */}
      {activeTab === "queries" && (
        <div className="space-y-4">
          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
              Farmer Queries ({queries.length}) — Open: {queries.filter((q) => q.status !== "RESOLVED").length}
            </div>
            {queries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No farmer queries yet"
                  description="When farmers submit a question or support request from their portal, it appears here for you to reply and resolve."
                />
              </div>
            ) : (
              <div className="divide-y divide-cream-200">
                {fQueries.map((q) => (
                  <div key={q.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs hover:bg-cream-50">
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-forest-800">{q.farmer_code}</span>
                        <span className="font-bold text-charcoal-900">{q.farmer_name}</span>
                        <span className="text-charcoal-500">· {q.village_name} · {q.farmer_phone}</span>
                        <StatusBadge status={q.status} />
                      </div>
                      <div className="font-bold text-sm text-forest-900 pt-0.5">{q.subject}</div>
                      <div className="text-charcoal-600">{q.description}</div>
                      {q.resolution_notes && (
                        <div className="mt-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950">
                          <b>Your Reply:</b> {q.resolution_notes}
                        </div>
                      )}
                      <div className="text-[10px] text-charcoal-500 pt-0.5">{formatDateTime(q.created_at)}</div>
                    </div>
                    <button
                      onClick={() => {
                        setResolveModal(q);
                        setResolveForm({ status: "RESOLVED", resolution_notes: q.resolution_notes || "" });
                      }}
                      className={q.status === "RESOLVED" ? "dharti-btn-secondary text-xs py-1.5 px-3 shrink-0" : "dharti-btn-lime text-xs py-1.5 px-3 shrink-0"}
                    >
                      {q.status === "RESOLVED" ? "Update Reply" : "Reply & Resolve"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* WEATHER & RAINFALL */}
      {activeTab === "weather" && (
        <div className="space-y-4">
          {/* Live Weather & 5-Day Forecast Card */}
          <div className="dharti-card p-5 bg-gradient-to-br from-forest-900 to-forest-800 text-white">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2 text-limeaccent-300 text-xs font-bold uppercase tracking-wider">
                  <CloudRain className="w-4 h-4" />
                  Live Weather · {liveWeather?.location || "Indore, MP"}
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold normal-case text-forest-100">
                    {liveWeather?.source === "openweathermap" ? "OpenWeatherMap API" : liveWeather?.source === "open-meteo" ? "Open-Meteo (Add OPENWEATHER_API_KEY for OWM)" : "Connecting..."}
                  </span>
                </div>
                {liveWeather?.current ? (
                  <div className="mt-2 flex flex-wrap items-baseline gap-4">
                    <span className="font-display text-4xl font-extrabold">{liveWeather.current.temp}°C</span>
                    <span className="text-sm text-forest-100 capitalize">{liveWeather.current.condition}</span>
                    <span className="text-xs text-forest-200">
                      Humidity: <b>{liveWeather.current.humidity}%</b> · Wind: <b>{liveWeather.current.windKmh} km/h</b> · Rain: <b>{liveWeather.current.rainMm} mm</b>
                    </span>
                  </div>
                ) : (
                  <div className="mt-2 text-xs text-forest-200">Fetching live weather forecast...</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  fetch("/api/weather?city=Indore")
                    .then((r) => (r.ok ? r.json() : null))
                    .then((d) => {
                      if (d) {
                        setLiveWeather(d);
                        showToast("Live weather refreshed");
                      }
                    })
                    .catch(() => showToast("Failed to refresh weather", "error"));
                }}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
              >
                Refresh Forecast
              </button>
            </div>
            {(liveWeather?.forecast || []).length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {liveWeather.forecast.map((d: any) => (
                  <div key={d.date} className="rounded-xl bg-white/10 border border-white/15 p-2.5">
                    <div className="font-bold text-limeaccent-300">{d.date}</div>
                    <div className="text-forest-100 text-[11px] truncate">{d.condition}</div>
                    <div className="mt-1 font-display font-bold">{d.tempMin}° / {d.tempMax}°C</div>
                    <div className={`text-[11px] font-semibold ${d.rainMm > 0 ? "text-amber-300" : "text-forest-200"}`}>
                      Rain: {d.rainMm} mm
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={submitRainfall} className="dharti-card p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-forest-900 flex items-center gap-2">
              <CloudRain className="w-4 h-4 text-forest-700" /> Record Rainfall
            </h3>
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 text-xs space-y-2">
              <div className="flex justify-between">
                <span>Cumulative Season: <b>{rain.cumulativeMm} mm</b></span>
                <span>Threshold: <b>{rain.thresholdMm} mm</b></span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-cream-300 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${rain.thresholdReached ? "bg-amber-500" : "bg-forest-600"}`}
                  style={{ width: `${Math.min(100, Math.round((Number(rain.cumulativeMm || 0) / Math.max(1, Number(rain.thresholdMm || 100))) * 100))}%` }}
                />
              </div>
              <div className="text-[11px] text-charcoal-600">Soybean sowing recommendation triggers at 100 mm cumulative rainfall.</div>
            </div>
            <div>
              <label className="dharti-label">Village</label>
              <select className="dharti-input" value={rainForm.village_id} onChange={(e) => setRainForm({ ...rainForm, village_id: e.target.value })}>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.villages || []).map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div>
              <label className="dharti-label">Date</label>
              <input className="dharti-input" type="date" required value={rainForm.reading_date} onChange={(e) => setRainForm({ ...rainForm, reading_date: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Rainfall (mm)</label>
              <input className="dharti-input" type="number" step="0.1" required value={rainForm.rainfall_mm} onChange={(e) => setRainForm({ ...rainForm, rainfall_mm: e.target.value })} placeholder="e.g. 45" />
            </div>
            <button type="submit" className="dharti-btn-primary w-full">Save Reading</button>
          </form>

          <div className="dharti-card p-5 lg:col-span-2">
            <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Rainfall History</h3>
            {rain.records.length === 0 ? <EmptyState title="No readings recorded" description="Record rainfall measurements to monitor the 100 mm Soybean sowing trigger." /> : (
              <div className="space-y-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {rain.records.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-bold">{r.reading_date} — {r.village_name || "Indore Region"}</div>
                      <div className="text-charcoal-500">Reading: {r.rainfall_mm} mm · Cumulative: {r.cumulative_season_mm} mm</div>
                    </div>
                    {r.threshold_reached ? <StatusBadge status="CRITICAL" /> : <StatusBadge status="AVAILABLE" />}
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* LIVE OPERATIONS */}
      {activeTab === "live" && (
        <div className="space-y-4">
          {jobs.filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status)).length > 0 && (
            <div className="dharti-card p-4 space-y-2 border-2 border-amber-400 bg-amber-50/90">
              <div className="font-display font-bold text-sm text-amber-950">
                Urgent: Mid-Field Substitute Operator Needed ({jobs.filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status)).length})
              </div>
              {jobs
                .filter((j) => String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status))
                .map((sj) => {
                  const reqTxt = String(sj.notes || "").match(/\[SUBSTITUTE_REQUESTED:\s*([^\]]+)\]/)?.[1] || "";
                  const hrsMatch = reqTxt.match(/hrs=([0-9.]+)/);
                  const meterMatch = reqTxt.match(/meter=([0-9.]+)/);
                  return (
                    <div key={sj.id} className="p-3 rounded-xl bg-white border border-amber-300 flex flex-wrap justify-between items-center gap-2 text-xs">
                      <div>
                        <b className="font-mono text-forest-900">{sj.job_code}</b> · {sj.asset_code} · Currently: <b>{sj.operator_name}</b> · {sj.village_name} ({sj.field_name})
                        <div className="text-amber-900 mt-0.5">{reqTxt}</div>
                      </div>
                      <button
                        onClick={() => {
                          setSubAssignForm({
                            substitute_operator_id: "",
                            hours_worked_outgoing: hrsMatch?.[1] || String(sj.actual_hours || 0),
                            current_meter: meterMatch?.[1] || String(sj.end_hour_meter ?? sj.start_hour_meter ?? ""),
                            handover_notes: "",
                            mark_outgoing_status: "ON_LEAVE",
                          });
                          setSubAssignModal(sj);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition"
                      >
                        ⇄ Assign Substitute
                      </button>
                    </div>
                  );
                })}
            </div>
          )}

          {opLeaves.filter((l) => l.status === "PENDING").length > 0 && (
            <div className="dharti-card p-5 space-y-2.5 border-red-200 bg-red-50/40">
              <div className="font-display font-bold text-sm text-red-900">
                Operator Leave Requests ({opLeaves.filter((l) => l.status === "PENDING").length})
              </div>
              {opLeaves.filter((l) => l.status === "PENDING").map((lv) => (
                <div key={lv.id} className="p-3 rounded-xl bg-white border border-red-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <span className="font-bold text-charcoal-900">{lv.operator_name}</span> ({lv.operator_code}) ·{" "}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${lv.leave_type === "SUDDEN" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>
                      {lv.leave_type} LEAVE
                    </span>{" "}
                    · Date: <b>{lv.leave_date}</b>
                    {lv.job_code && <span className="ml-1 font-mono text-red-700 font-bold">({lv.job_code})</span>}
                    <div className="text-charcoal-600 mt-0.5">Reason: {lv.reason}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleLeaveDecision(lv.id, "APPROVE", lv.booking_id)}
                      className="dharti-btn-primary text-xs py-1.5 px-3"
                    >
                      {lv.booking_id ? "Approve & Assign Substitute" : "Approve Leave"}
                    </button>
                    <button
                      onClick={() => handleLeaveDecision(lv.id, "REJECT")}
                      className="rounded-xl border border-red-300 text-red-700 font-bold text-xs py-1.5 px-3"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {slotExtensions.filter((ex) => ex.status !== "NOTIFIED_OPERATOR").length > 0 && (
            <div className="dharti-card p-5 space-y-2.5 border-amber-200 bg-amber-50/40">
              <div className="font-display font-bold text-sm text-amber-950">
                Slot Extension Requests ({slotExtensions.filter((ex) => ex.status !== "NOTIFIED_OPERATOR").length})
              </div>
              {slotExtensions.filter((ex) => ex.status !== "NOTIFIED_OPERATOR").map((ex) => (
                <div key={ex.id} className="p-3 rounded-xl bg-white border border-amber-200 flex flex-wrap justify-between items-center gap-3 text-xs">
                  <div className="space-y-0.5 flex-1">
                    <div>
                      <span className="font-mono font-bold text-forest-800">{ex.job_code}</span> ({ex.asset_code}) · Operator: <b>{ex.operator_name}</b> · +{ex.extra_minutes} mins
                    </div>
                    <div className="text-charcoal-600">{ex.operator_message}</div>
                    {ex.farmer_response_note && (
                      <div className={`font-semibold ${ex.status === "FARMER_REJECTED" ? "text-red-700" : "text-emerald-700"}`}>
                        Next-Slot Farmer ({ex.next_farmer_name}): {ex.farmer_response_note}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={ex.status} />
                    {ex.status === "OP_REQUESTED" && (
                      <>
                        <select
                          className="dharti-input py-1.5 text-xs w-48"
                          value={extForwardBookingId[ex.id] || String(ex.next_booking_id || "")}
                          onChange={(e) => setExtForwardBookingId({ ...extForwardBookingId, [ex.id]: e.target.value })}
                        >
                          <option value="">Select next-slot booking</option>
                          {bookings.filter((b) => b.status !== "CANCELLED" && b.status !== "COMPLETED").map((b) => (
                            <option key={b.id} value={b.id}>{b.booking_code} — {b.farmer_name} ({b.preferred_date})</option>
                          ))}
                        </select>
                        <button
                          onClick={() => handleExtensionAction(ex.job_id, ex.id, "MANAGER_ASK_FARMER", Number(extForwardBookingId[ex.id] || ex.next_booking_id || 0))}
                          className="dharti-btn-primary text-xs py-1.5 px-3"
                        >
                          Ask Next-Slot Farmer
                        </button>
                      </>
                    )}
                    {ex.status === "FARMER_ACCEPTED" && (
                      <button
                        onClick={() => handleExtensionAction(ex.job_id, ex.id, "MANAGER_NOTIFY_OPERATOR")}
                        className="dharti-btn-lime text-xs py-1.5 px-3"
                      >
                        Send Okay to Operator
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

        <div className="dharti-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Live Field Operations ({fJobs.length})</div>
          {fJobs.length === 0 ? <div className="p-6"><EmptyState title="No live jobs" description="Allocate bookings to dispatch operators." /></div> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                  <tr>
                    <th className="text-left px-4 py-3">Job</th><th className="text-left px-4 py-3">Farmer</th>
                    <th className="text-left px-4 py-3">Machine / Op</th><th className="text-right px-4 py-3">Hrs</th>
                    <th className="text-right px-4 py-3">Stuck</th><th className="text-right px-4 py-3">Diesel</th>
                    <th className="text-left px-4 py-3">Status</th><th className="text-left px-4 py-3">Update Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {fJobs.map((j) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{j.job_code}</td>
                      <td className="px-4 py-2.5">{j.farmer_name} ({j.village_name})</td>
                      <td className="px-4 py-2.5">{j.asset_code} · {j.operator_name}</td>
                      <td className="px-4 py-2.5 text-right">{j.actual_hours}</td>
                      <td className="px-4 py-2.5 text-right text-red-600">{j.stuck_hours}</td>
                      <td className="px-4 py-2.5 text-right">{j.diesel_liters}L</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={j.status} />
                          {String(j.notes || "").includes("[SUBSTITUTE_REQUESTED:") && !["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status) && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-300 whitespace-nowrap">
                              SUBSTITUTE NEEDED
                            </span>
                          )}
                          {String(j.notes || "").includes("[HANDOVER:") && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-900 border border-sky-300 whitespace-nowrap">
                              HANDOVER
                            </span>
                          )}
                          {j.status !== "COMPLETED" && j.status !== "VERIFIED" && String(j.notes || "").includes("[COMPLETION_REQUESTED:") && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                              COMPLETION REQUESTED
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!["COMPLETED", "VERIFIED", "CANCELLED"].includes(j.status) && (
                            <button
                              type="button"
                              onClick={() => {
                                const reqTxt = String(j.notes || "").match(/\[SUBSTITUTE_REQUESTED:\s*([^\]]+)\]/)?.[1] || "";
                                const hrsMatch = reqTxt.match(/hrs=([0-9.]+)/);
                                const meterMatch = reqTxt.match(/meter=([0-9.]+)/);
                                setSubAssignForm({
                                  substitute_operator_id: "",
                                  hours_worked_outgoing: hrsMatch?.[1] || String(j.actual_hours || 0),
                                  current_meter: meterMatch?.[1] || String(j.end_hour_meter ?? j.start_hour_meter ?? ""),
                                  handover_notes: "",
                                  mark_outgoing_status: "ON_LEAVE",
                                });
                                setSubAssignModal(j);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold whitespace-nowrap"
                            >
                              ⇄ Substitute
                            </button>
                          )}
                          <button
                            onClick={() => setReviewJobModal(j)}
                            className="px-2.5 py-1 rounded-lg bg-forest-800 text-limeaccent-300 text-[11px] font-bold whitespace-nowrap hover:bg-forest-700"
                          >
                            Review Details
                          </button>
                          {j.status !== "VERIFIED" && j.status !== "CANCELLED" ? (
                            <select
                              value={j.status}
                              onChange={(e) => updateJobStatus(j.id, e.target.value)}
                              className="rounded-lg border border-cream-300 bg-cream-50 px-2 py-1 text-[11px] font-semibold focus:border-forest-600"
                            >
                              {["ASSIGNED", "ACCEPTED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED", "COMPLETED"].map((st) => {
                                const opSubmitted = String(j.notes || "").includes("[COMPLETION_REQUESTED:") || j.end_hour_meter != null;
                                const disableCompleted = st === "COMPLETED" && !opSubmitted && j.status !== "COMPLETED";
                                return (
                                  <option key={st} value={st} disabled={disableCompleted}>
                                    {st.replace(/_/g, " ")}{disableCompleted ? " (Waiting for Operator)" : ""}
                                  </option>
                                );
                              })}
                            </select>
                          ) : <span className="text-charcoal-400">Locked</span>}
                        </div>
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

      {/* TOOL RENTALS & DEPOSITS */}
      {(activeTab === "tools" || activeTab === "deposits") && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="font-display font-bold text-base text-forest-900">Equipments Gallery ({equipment.filter((eq) => eqCategoryFilter === "ALL" || eq.category_code === eqCategoryFilter).length})</h3>
            <div className="flex flex-wrap gap-2">
              <button onClick={sendServiceAlerts} className="dharti-btn-secondary text-xs">Send Service Alerts</button>
              <button onClick={() => setAddMachineModal(true)} className="dharti-btn-primary text-xs"><Plus className="w-3.5 h-3.5" /> Add New Machine</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["ALL", "TRACTOR", "SEED_DRILL", "HARVESTER", "STRAW_REAPER"].map((cat) => (
              <button
                key={cat}
                onClick={() => setEqCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  eqCategoryFilter === cat ? "bg-forest-800 text-limeaccent-300 border-forest-800" : "bg-white text-charcoal-700 border-cream-300 hover:bg-cream-200"
                }`}
              >
                {cat === "ALL" ? "All Equipments" : cat.replace(/_/g, " ")}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {fEquipment.filter((eq) => eqCategoryFilter === "ALL" || eq.category_code === eqCategoryFilter).map((eq) => (
              <div key={eq.id} className="dharti-card overflow-hidden text-xs">
                <button type="button" onClick={() => setRepairHistoryEq(eq)} className="w-full text-left group">
                  <div className="relative h-28 w-full overflow-hidden bg-forest-900">
                    <img src={EQUIPMENT_IMAGES[eq.category_code] || "/images/tractor.jpg"} alt={eq.name} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                    <div className="absolute top-2 right-2"><StatusBadge status={eq.status} /></div>
                    <div className="absolute bottom-1.5 left-2.5 px-2 py-0.5 rounded bg-forest-950/80 text-limeaccent-300 font-mono text-[10px] font-bold">{eq.asset_code}</div>
                  </div>
                </button>
                <div className="p-3 space-y-2">
                  <div>
                    <div className="font-semibold truncate text-charcoal-900">{eq.name}</div>
                    <div className="text-[10px] text-charcoal-500 flex justify-between mt-0.5">
                      <span>{eq.category_name} · {eq.engine_hours} hrs</span>
                      <span className={`font-bold ${eq.service_status === "OVERDUE" ? "text-red-700" : eq.service_status === "UPCOMING" ? "text-amber-700" : "text-emerald-700"}`}>
                        Svc: {eq.service_status}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-cream-200 text-[11px]">
                    <div><span className="text-[10px] text-charcoal-500 block">Earnings</span><b className="text-forest-800">{formatINR(eq.total_revenue)}</b></div>
                    <div><span className="text-[10px] text-charcoal-500 block">Net Profit</span><b className={Number(eq.profit_with_operator || 0) >= 0 ? "text-emerald-700" : "text-red-700"}>{formatINR(eq.profit_with_operator)}</b></div>
                  </div>
                  {eq.status !== "RENTED" && (
                    <select
                      value={eq.status}
                      onChange={(e) => updateEquipmentStatus(eq.id, e.target.value as "AVAILABLE" | "MAINTENANCE" | "BREAKDOWN")}
                      className="w-full rounded-lg border border-cream-300 bg-cream-50 px-2 py-1 text-[11px] font-semibold"
                    >
                      <option value="AVAILABLE">AVAILABLE (Approved)</option>
                      <option value="MAINTENANCE">MAINTENANCE (Blocked)</option>
                      <option value="BREAKDOWN">BREAKDOWN (Blocked)</option>
                    </select>
                  )}
                  <button
                    onClick={() => setRepairHistoryEq(eq)}
                    className="w-full rounded-lg border border-forest-200 bg-forest-50 hover:bg-forest-100 text-forest-900 font-bold py-1.5 text-[11px] transition"
                  >
                    History, P&amp;L &amp; Service ({eq.total_jobs || 0} jobs)
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-cream-300">
            <h3 className="font-display font-bold text-base text-forest-900">Small-Tool Rentals & Inspection (₹300/day, ₹1,000 Deposit)</h3>
            <div className="flex gap-2">
              <button onClick={() => setAddToolModal(true)} className="dharti-btn-lime text-xs"><Plus className="w-3.5 h-3.5" /> Add New Tool</button>
              <button onClick={() => setToolCheckoutModal(true)} className="dharti-btn-primary text-xs"><Plus className="w-3.5 h-3.5" /> Checkout Tool</button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {(toolsData.tools || []).map((t: any) => (
              <div key={t.id} className="dharti-card overflow-hidden text-xs">
                <img src={EQUIPMENT_IMAGES[t.tool_type] || "/images/small-tools.jpg"} alt={t.name} className="w-full h-24 object-cover" />
                <div className="p-3">
                  <div className="font-mono font-bold text-forest-800">{t.tool_code}</div>
                  <div className="font-semibold mt-0.5 truncate">{t.name}</div>
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <StatusBadge status={t.status} />
                  </div>
                  {t.status !== "RENTED" && (
                    <select
                      value={t.status}
                      onChange={(e) => updateToolStatus(t.id, e.target.value as "AVAILABLE" | "DAMAGED" | "MAINTENANCE")}
                      className="mt-2 w-full rounded-lg border border-cream-300 bg-cream-50 px-2 py-1 text-[11px] font-semibold"
                    >
                      <option value="AVAILABLE">AVAILABLE (Ready)</option>
                      <option value="DAMAGED">DAMAGED (Blocked)</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                    </select>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Active & Returned Tool Rentals ({toolsData.rentals?.length ?? 0})</div>
            {(toolsData.rentals?.length ?? 0) === 0 ? (
              <div className="p-6"><EmptyState title="No tool rentals yet" description="Checkout a battery sprayer or water pump to start tracking ₹1,000 refundable deposits." /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                    <tr>
                      <th className="text-left px-4 py-3">Code</th><th className="text-left px-4 py-3">Tool</th>
                      <th className="text-left px-4 py-3">Farmer</th><th className="text-left px-4 py-3">Dates</th>
                      <th className="text-right px-4 py-3">Deposit</th><th className="text-right px-4 py-3">Deducted</th>
                      <th className="text-right px-4 py-3">Refund</th><th className="text-left px-4 py-3">Status</th>
                      <th className="text-right px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {fRentals.map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-mono font-bold">{r.rental_code}</td>
                        <td className="px-4 py-2.5">{r.tool_name}</td>
                        <td className="px-4 py-2.5">{r.farmer_name}</td>
                        <td className="px-4 py-2.5">{r.checkout_date} → {r.expected_return_date}</td>
                        <td className="px-4 py-2.5 text-right">{formatINR(r.deposit_collected)}</td>
                        <td className="px-4 py-2.5 text-right text-red-600">{formatINR((r.damage_deduction || 0) + (r.late_fee || 0))}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatINR(r.refund_amount)}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={r.status} />
                            {r.status === "RENTED" && String(r.notes || "").includes("[PENDING_APPROVAL:") && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-900 border border-red-300 whitespace-nowrap">
                                APPROVAL NEEDED
                              </span>
                            )}
                            {r.status === "RENTED" && String(r.notes || "").includes("[RETURN_REQUESTED:") && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                RETURN REQUESTED
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button onClick={() => openFarmerHistory(r.farmer_id)} className="text-charcoal-600 font-bold hover:underline">
                              History
                            </button>
                            {r.status === "RENTED" && String(r.notes || "").includes("[PENDING_APPROVAL:") ? (
                              <>
                                <button onClick={() => { setApproveToolModal(r); setApprovePhotoFile(null); loadInlineRisk(r.farmer_id); }} className="text-emerald-700 font-bold hover:underline">
                                  Approve &amp; Upload Photo
                                </button>
                                <button onClick={() => rejectToolRequest(r.id)} className="text-red-600 font-bold hover:underline">
                                  Reject
                                </button>
                              </>
                            ) : r.status === "RENTED" ? (
                              <button onClick={() => setToolReturnModal(r)} className="text-forest-700 font-bold hover:underline">
                                {String(r.notes || "").includes("[RETURN_REQUESTED:") ? "Inspect & Approve" : "Process Return"}
                              </button>
                            ) : null}
                          </div>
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

      {/* MAINTENANCE & SPARE PARTS */}
      {activeTab === "maintenance" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setServiceModal(true)} className="dharti-btn-primary text-xs"><Plus className="w-3.5 h-3.5" /> Record Machine Service / Repair</button>
            <button onClick={sendServiceAlerts} className="dharti-btn-secondary text-xs">Send Service Alerts to Operators &amp; Manager</button>
          </div>
          {equipment.filter((e) => e.service_status !== "OK").length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
              <div className="font-bold text-sm">Service Due / Upcoming Alerts ({equipment.filter((e) => e.service_status !== "OK").length})</div>
              <div className="flex flex-wrap gap-2">
                {equipment.filter((e) => e.service_status !== "OK").map((e) => (
                  <button
                    key={e.id}
                    onClick={() => setRepairHistoryEq(e)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold hover:bg-amber-100"
                  >
                    {e.asset_code} ({e.service_status}: {Number(e.hours_since_service || 0).toFixed(0)}/{e.service_interval_hours} hrs)
                  </button>
                ))}
              </div>
            </div>
          )}
          {serviceBlocks.length > 0 && (
            <div className="dharti-card p-5 space-y-2">
              <h3 className="font-display font-bold text-sm text-forest-900">Mechanic Service Blocks &amp; Check-Ins ({serviceBlocks.length})</h3>
              {serviceBlocks.map((sb) => (
                <div key={sb.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <b>{sb.asset_code}</b> — {sb.service_type} · Date: <b>{sb.service_date}</b> · Mechanic: {sb.mechanic_name || "Mechanic"}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={sb.status} />
                    <StatusBadge status={sb.equipment_status} />
                    {sb.equipment_status === "MAINTENANCE" && (
                      <button onClick={() => updateEquipmentStatus(sb.equipment_id, "AVAILABLE")} className="rounded-lg bg-emerald-700 text-white font-bold text-[11px] py-1 px-2.5">
                        Release to AVAILABLE
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="dharti-card p-5">
            <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Operator Equipment Reports &amp; Breakdowns ({maint.breakdowns?.length ?? 0})</h3>
            {(maint.breakdowns?.length ?? 0) === 0 ? (
              <div className="text-xs text-charcoal-500">No breakdowns reported. Operators can report equipment issues from their mobile portal.</div>
            ) : (
              <div className="space-y-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {fBreakdowns.map((b: any) => (
                  <div key={b.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 flex flex-wrap justify-between items-center gap-3 text-xs">
                    <div>
                      <div className="font-bold text-forest-900">{b.breakdown_code} · {b.asset_code} — {b.description}</div>
                      <div className="text-charcoal-500">Mechanic: {b.mechanic_name || "Unassigned"} · Alt Machine: {b.alt_asset_code || "None"} · Cost: {formatINR(b.repair_cost)}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={b.status} />
                      <button onClick={() => updateEquipmentStatus(b.equipment_id, "MAINTENANCE")} className="rounded-lg bg-amber-600 text-white font-bold text-[11px] py-1 px-2.5">
                        Block Maintenance
                      </button>
                      <button onClick={() => updateEquipmentStatus(b.equipment_id, "AVAILABLE")} className="rounded-lg bg-emerald-700 text-white font-bold text-[11px] py-1 px-2.5">
                        Approve Available
                      </button>
                      <button onClick={() => { setBdAssignModal(b); setBdAssignForm({ mechanic_id: String(b.mechanic_id || ""), alt_equipment_id: "", status: b.status === "OPEN" ? "ASSIGNED" : "RESOLVED", downtime_hours: String(b.downtime_hours || 2), repair_cost: String(b.repair_cost || 0), part_id: "", part_qty: "1" }); }} className="dharti-btn-secondary text-xs py-1 px-2.5">
                        Manage
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">Spare Parts Inventory</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                  <tr>
                    <th className="text-left px-4 py-3">Code</th><th className="text-left px-4 py-3">Part</th>
                    <th className="text-right px-4 py-3">Stock</th><th className="text-right px-4 py-3">Min</th>
                    <th className="text-right px-4 py-3">Unit Cost</th><th className="text-right px-4 py-3">Quick Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {(maint.spareParts || []).map((p: any) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono font-bold">{p.part_code}</td>
                      <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                      <td className="px-4 py-2.5 text-right font-bold">{p.stock_qty} {p.unit}</td>
                      <td className="px-4 py-2.5 text-right">{p.min_stock_qty}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(p.unit_cost)}</td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        <button onClick={() => adjustPart(p.id, "IN", 5)} className="text-emerald-700 font-bold hover:underline">+5 IN</button>
                        <button onClick={() => adjustPart(p.id, "OUT", 1)} className="text-red-700 font-bold hover:underline">-1 OUT</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* BILLING & PAYMENTS */}
      {(activeTab === "billing" || activeTab === "payments") && (() => {
        const unpaid = fInvoices.filter((i) => i.status === "UNPAID" || i.status === "PARTIAL");
        const paid = fInvoices.filter((i) => i.status === "PAID");
        const byFarmerMap: Record<string, { name: string; code: string; paidCount: number; paidAmt: number; unpaidCount: number; dueAmt: number }> = {};
        for (const inv of invoices) {
          const key = String(inv.farmer_id);
          const cur = byFarmerMap[key] || { name: inv.farmer_name, code: inv.farmer_code, paidCount: 0, paidAmt: 0, unpaidCount: 0, dueAmt: 0 };
          cur.paidAmt += Number(inv.paid_amount || 0);
          cur.dueAmt += Number(inv.balance_amount || 0);
          if (inv.status === "PAID") cur.paidCount += 1;
          else cur.unpaidCount += 1;
          byFarmerMap[key] = cur;
        }
        const byFarmer = Object.values(byFarmerMap);
        return (
          <div className="space-y-4">
            {pendingCashOtps.length > 0 && (
              <div className="dharti-card p-4 bg-emerald-50 border-emerald-300 space-y-2.5">
                <div className="font-display font-bold text-sm text-emerald-950">
                  Pending Cash Collections — Farmer OTP Verification ({pendingCashOtps.length})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {pendingCashOtps.map((o) => (
                    <div key={o.id} className="p-3 rounded-xl bg-white border border-emerald-200 space-y-2 text-xs">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="font-bold text-forest-900">{o.farmer_name} <span className="font-mono text-[10px] text-charcoal-500">({o.recipient_role})</span></div>
                          <div className="font-mono text-[11px] text-charcoal-500">{o.invoice_no} {o.operator_name ? `· Op: ${o.operator_name}` : ""}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 font-bold">{formatINR(o.amount)}</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          className="dharti-input font-mono tracking-widest text-center py-1.5"
                          placeholder="6-digit OTP"
                          maxLength={6}
                          value={cashOtpInputs[o.id] || ""}
                          onChange={(e) => setCashOtpInputs((p) => ({ ...p, [o.id]: e.target.value.replace(/\D/g, "") }))}
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const code = (cashOtpInputs[o.id] || "").trim();
                            if (code.length < 4) {
                              setToast({ msg: "Enter the 6-digit OTP from Farmer", type: "error" });
                              return;
                            }
                            const res = await fetch("/api/finance/cash-otp", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ action: "VERIFY", otp_id: o.id, otp_code: code }),
                            });
                            const d = await res.json();
                            if (res.ok) {
                              setToast({ msg: `Cash payment verified! Ref: ${d.result.paymentRef}`, type: "success" });
                              setCashOtpInputs((p) => ({ ...p, [o.id]: "" }));
                              loadAll();
                            } else {
                              setToast({ msg: d.error || "Invalid OTP", type: "error" });
                            }
                          }}
                          className="dharti-btn-lime text-xs px-3 py-1.5 shrink-0"
                        >
                          Verify OTP &amp; Confirm Cash
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Farmer & Operator Wallets (Manager Credit/Debit) */}
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900 flex flex-wrap justify-between items-center gap-2">
                <span>Farmer &amp; Operator Wallets (Min ₹3,000 required for Farmer bookings)</span>
                <span className="px-3 py-1 rounded-xl bg-forest-900 text-limeaccent-300 text-xs font-bold">
                  Company / Manager Wallet: {formatINR(walletsData.companyWallet?.balance || 0)}
                </span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-cream-200">
                <div className="p-4 space-y-2">
                  <div className="text-xs font-bold text-forest-900">Farmer Wallets</div>
                  {walletsData.farmerWallets.map((fw) => (
                    <div key={fw.id} className="p-2.5 rounded-xl bg-cream-50 border border-cream-200 flex justify-between items-center text-xs gap-2">
                      <div>
                        <span className="font-bold">{fw.name}</span> <span className="text-[10px] text-charcoal-500 font-mono">({fw.farmer_code})</span>
                        <div className={`font-bold ${fw.balance >= 3000 ? "text-emerald-700" : "text-red-700"}`}>
                          {formatINR(fw.balance)} {fw.balance < 3000 ? "(Below ₹3k)" : ""}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button onClick={() => { setWalletModal({ ownerType: "FARMER", ownerId: fw.id, name: fw.name, balance: fw.balance, mode: "CREDIT" }); setWalletForm({ amount: "", description: "Cash/UPI deposit" }); }} className="px-2 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[10px]">+ Credit</button>
                        <button onClick={() => { setWalletModal({ ownerType: "FARMER", ownerId: fw.id, name: fw.name, balance: fw.balance, mode: "DEBIT" }); setWalletForm({ amount: "", description: "Wallet debit by Manager" }); }} className="px-2 py-1 rounded-lg bg-red-600 text-white font-bold text-[10px]">- Debit</button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="p-4 space-y-2">
                  <div className="text-xs font-bold text-forest-900">Operator Salary Wallets</div>
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {walletsData.operatorWallets.map((ow) => (
                      <div key={ow.id} className="p-2 rounded-xl bg-cream-50 border border-cream-200 flex justify-between items-center text-xs">
                        <div>
                          <span className="font-semibold">{ow.name}</span> <span className="text-[10px] text-charcoal-500 font-mono">({ow.operator_code})</span>
                        </div>
                        <span className="font-bold text-forest-800">{formatINR(ow.balance)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Farmer-wise Paid vs Not Paid Summary */}
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
                Farmer-wise Bills Summary (Paid vs Not Paid)
              </div>
              {byFarmer.length === 0 ? (
                <div className="p-6"><EmptyState title="No invoices yet" description="Bills are automatically created as soon as a booking is allocated to a machine and operator." /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                      <tr>
                        <th className="text-left px-4 py-3">Farmer</th>
                        <th className="text-right px-4 py-3">Paid Bills</th>
                        <th className="text-right px-4 py-3">Paid Amount</th>
                        <th className="text-right px-4 py-3">Not Paid Bills</th>
                        <th className="text-right px-4 py-3">Pending Dues</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {byFarmer.map((row) => (
                        <tr key={row.code}>
                          <td className="px-4 py-2.5 font-semibold">{row.name} <span className="font-mono text-charcoal-500 text-[10px]">({row.code})</span></td>
                          <td className="px-4 py-2.5 text-right text-emerald-700 font-bold">{row.paidCount}</td>
                          <td className="px-4 py-2.5 text-right text-emerald-700 font-bold">{formatINR(row.paidAmt)}</td>
                          <td className="px-4 py-2.5 text-right text-amber-800 font-bold">{row.unpaidCount}</td>
                          <td className="px-4 py-2.5 text-right text-red-700 font-bold">{formatINR(row.dueAmt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Not Paid / Pending Dues Table */}
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-amber-200 bg-amber-50/70 font-display font-bold text-sm text-amber-950 flex flex-wrap justify-between items-center gap-2">
                <span>Not Paid / Partial Dues ({unpaid.length}) — GST ₹0 Exempt</span>
                {unpaid.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch("/api/finance/remind", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
                      const d = await res.json();
                      if (res.ok) setToast({ msg: `Sent ${d.result.sent} Hindi/English payment reminder(s) to farmers.`, type: "success" });
                      else setToast({ msg: d.error || "Failed to send reminders", type: "error" });
                    }}
                    className="px-3 py-1 rounded-lg bg-amber-900 text-white text-xs font-bold hover:bg-amber-950"
                  >
                    <Bell className="w-3.5 h-3.5 inline mr-1" /> Send Payment Reminders
                  </button>
                )}
              </div>
              {unpaid.length === 0 ? (
                <div className="p-5 text-xs text-charcoal-500">All bills are settled. No pending dues.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                      <tr>
                        <th className="text-left px-4 py-3">Invoice</th><th className="text-left px-4 py-3">Farmer</th>
                        <th className="text-right px-4 py-3">Total</th><th className="text-right px-4 py-3">Paid</th>
                        <th className="text-right px-4 py-3">Due</th><th className="text-left px-4 py-3">Status</th>
                        <th className="text-right px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {unpaid.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{inv.invoice_no}</td>
                          <td className="px-4 py-2.5 font-semibold">{inv.farmer_name}</td>
                          <td className="px-4 py-2.5 text-right font-bold">{formatINR(inv.total_amount)}</td>
                          <td className="px-4 py-2.5 text-right text-emerald-700">{formatINR(inv.paid_amount)}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-red-700">{formatINR(inv.balance_amount)}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={inv.status} /></td>
                          <td className="px-4 py-2.5 text-right">
                            <button onClick={() => { setPayModal({ invoice_id: inv.id, invoice_no: inv.invoice_no, balance: inv.balance_amount }); setPayForm({ ...payForm, amount: String(inv.balance_amount) }); }} className="text-forest-700 font-bold hover:underline">
                              Record Payment
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Paid Bills Table */}
            <div className="dharti-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-emerald-200 bg-emerald-50/70 font-display font-bold text-sm text-emerald-950">
                Paid Bills ({paid.length})
              </div>
              {paid.length === 0 ? (
                <div className="p-5 text-xs text-charcoal-500">No fully paid bills yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                      <tr>
                        <th className="text-left px-4 py-3">Invoice</th><th className="text-left px-4 py-3">Farmer</th>
                        <th className="text-right px-4 py-3">Total Paid</th><th className="text-left px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {paid.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-forest-800">{inv.invoice_no}</td>
                          <td className="px-4 py-2.5 font-semibold">{inv.farmer_name}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-emerald-700">{formatINR(inv.paid_amount)}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={inv.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {payments.length > 0 && (
              <div className="dharti-card p-5">
                <h3 className="font-display font-bold text-sm text-forest-900 mb-3">Payment Transactions</h3>
                <div className="space-y-2 text-xs">
                  {fPayments.map((p) => (
                    <div key={p.id} className="flex justify-between p-2.5 rounded-xl bg-cream-50 border border-cream-200">
                      <span><b>{p.payment_ref}</b> · {p.farmer_name} ({p.invoice_no}) · {p.method}</span>
                      <span className="font-bold text-emerald-700">{formatINR(p.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* OPERATOR WAGES */}
      {activeTab === "wages" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Total Operator Wages" value={formatINR(wages.reduce((s, w) => s + Number(w.gross_wage || 0), 0))} sublabel={`${wages.length} entries`} icon={CreditCard} accent="forest" />
            <StatCard label="Paid Wages" value={formatINR(wages.filter((w) => w.paid_status === "PAID").reduce((s, w) => s + Number(w.gross_wage || 0), 0))} sublabel={`${wages.filter((w) => w.paid_status === "PAID").length} paid`} icon={ShieldCheck} accent="lime" />
            <StatCard label="Pending Payouts" value={formatINR(wages.filter((w) => w.paid_status === "PENDING").reduce((s, w) => s + Number(w.gross_wage || 0), 0))} sublabel={`${wages.filter((w) => w.paid_status === "PENDING").length} pending`} icon={ReceiptText} accent="earth" />
          </div>

          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
              All Operators — Hours Worked & Pay Balance
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                  <tr>
                    <th className="text-left px-4 py-3">Operator</th>
                    <th className="text-left px-4 py-3">Phone</th>
                    <th className="text-right px-4 py-3">Rate</th>
                    <th className="text-right px-4 py-3">Jobs</th>
                    <th className="text-right px-4 py-3">Hours</th>
                    <th className="text-left px-4 py-3">Slot &amp; Activity Logs</th>
                    <th className="text-right px-4 py-3">Total Earned</th>
                    <th className="text-right px-4 py-3">Pending</th>
                    <th className="text-right px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {fOperators.map((op) => {
                    const lastLog = (op.activity_logs || [])[0];
                    const lastSlot = (op.recent_slots || [])[0];
                    return (
                      <tr key={op.id}>
                        <td className="px-4 py-2.5 font-semibold">{op.name} <span className="font-mono text-[10px] text-charcoal-500">({op.operator_code})</span></td>
                        <td className="px-4 py-2.5">{op.phone}</td>
                        <td className="px-4 py-2.5 text-right">{formatINR(op.hourly_wage_rate)}/hr</td>
                        <td className="px-4 py-2.5 text-right">{op.total_jobs}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{Number(op.total_hours || 0).toFixed(1)}</td>
                        <td className="px-4 py-2.5 text-[11px] max-w-[230px]">
                          {lastSlot ? (
                            <div className="font-semibold text-forest-900 truncate">{lastSlot.job_code} · {lastSlot.asset_code} ({lastSlot.actual_hours}h)</div>
                          ) : <span className="text-charcoal-400">No slots yet</span>}
                          {lastLog && (
                            <div className="text-[10px] text-charcoal-600 truncate">
                              <b>{lastLog.event_type}</b>: {lastLog.event_time}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold">{formatINR(op.total_wages)}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-earth-600">{formatINR(op.pending_wages)}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            onClick={() => {
                              setPayOpModal(op);
                              setPayOpForm({ amount: String(op.pending_wages > 0 ? op.pending_wages : op.hourly_wage_rate * 2), hours_worked: "" });
                            }}
                            className="dharti-btn-primary text-xs py-1 px-2.5"
                          >
                            Give Payment
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dharti-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-cream-200 font-display font-bold text-sm text-forest-900">
              Operator Earnings & Payouts ({wages.length})
            </div>
            {wages.length === 0 ? (
              <div className="p-6">
                <EmptyState title="No operator wages yet" description="Wages are automatically generated when you approve & mark a job COMPLETED in Live Operations." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-cream-100 text-[11px] uppercase text-charcoal-600">
                    <tr>
                      <th className="text-left px-4 py-3">Operator</th>
                      <th className="text-left px-4 py-3">Job</th>
                      <th className="text-left px-4 py-3">Date</th>
                      <th className="text-right px-4 py-3">Hours</th>
                      <th className="text-right px-4 py-3">Rate</th>
                      <th className="text-right px-4 py-3">Gross Wage</th>
                      <th className="text-left px-4 py-3">Status</th>
                      <th className="text-right px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {fWages.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-2.5 font-semibold">{w.operator_name} <span className="font-mono text-[10px] text-charcoal-500">({w.operator_code})</span></td>
                        <td className="px-4 py-2.5 font-mono">{w.job_code || "—"}</td>
                        <td className="px-4 py-2.5">{w.work_date}</td>
                        <td className="px-4 py-2.5 text-right">{w.hours_worked}</td>
                        <td className="px-4 py-2.5 text-right">{formatINR(w.hourly_rate)}/hr</td>
                        <td className="px-4 py-2.5 text-right font-bold">{formatINR(w.gross_wage)}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={w.paid_status} /></td>
                        <td className="px-4 py-2.5 text-right">
                          {w.paid_status === "PENDING" ? (
                            <button onClick={() => payOperatorWage(w.id)} className="dharti-btn-lime text-xs py-1 px-2.5">
                              Mark Paid
                            </button>
                          ) : <span className="text-emerald-700 font-semibold">Paid</span>}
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

      {/* MECHANIC CHAT */}
      {activeTab === "mechanic_chat" && (
        <div className="dharti-card flex flex-col h-[540px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-cream-200 bg-forest-50 flex justify-between items-center">
            <div>
              <h3 className="font-display font-bold text-sm text-forest-900">Manager ↔ Mechanic Chat</h3>
              <p className="text-[11px] text-charcoal-500">Live thread for repair costs, spare parts stock, service blocks &amp; release approvals. Auto-syncs every 5s.</p>
            </div>
            <button type="button" onClick={loadAll} className="dharti-btn-secondary text-xs py-1 px-2.5">Refresh</button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-cream-50/40">
            {mechChatMessages.length === 0 ? (
              <EmptyState title="No messages yet" description="Send a message to the Mechanic team about any breakdown, repair cost, or service schedule." />
            ) : (
              mechChatMessages.map((m) => {
                const mine = m.sender_id === user.userId || m.sender_role === "MANAGER" || m.sender_role === "OWNER";
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs shadow-sm border ${
                      mine
                        ? "bg-forest-800 text-white border-forest-800"
                        : "bg-white text-charcoal-900 border-cream-200"
                    }`}>
                      <div className={`text-[10px] font-bold mb-0.5 ${mine ? "text-limeaccent-300" : "text-forest-800"}`}>
                        {m.sender_name} · {m.sender_role}
                      </div>
                      <div className="whitespace-pre-wrap">{m.message}</div>
                      <div className={`text-[9px] mt-1 ${mine ? "text-forest-200" : "text-charcoal-400"}`}>
                        {formatDateTime(m.created_at)}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <form onSubmit={sendMechChat} className="p-3 border-t border-cream-200 bg-white flex gap-2">
            <input
              className="dharti-input flex-1 text-xs"
              placeholder="Ask Mechanic about repair status, parts needed, or ETA..."
              value={mechChatInput}
              onChange={(e) => setMechChatInput(e.target.value)}
            />
            <button type="submit" className="dharti-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      )}

      {/* NOTIFICATIONS */}
      {activeTab === "notifications" && (
        <div className="dharti-card p-5 space-y-2">
          {fNotifications.length === 0 ? <EmptyState title="No notifications" description="Alerts appear here." /> : fNotifications.map((n) => (
            <div key={n.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200 text-xs">
              <div className="flex justify-between"><b>{n.title}</b><span className="text-[10px] text-charcoal-500">{formatDateTime(n.created_at)}</span></div>
              <div className="text-charcoal-600 mt-1">{n.message}</div>
            </div>
          ))}
        </div>
      )}

      {/* MODALS */}
      <Modal open={farmerModal} onClose={() => setFarmerModal(false)} title="Register New Farmer">
        <form onSubmit={submitFarmer} className="space-y-3">
          <div><label className="dharti-label">Name</label><input className="dharti-input" required value={farmerForm.name} onChange={(e) => setFarmerForm({ ...farmerForm, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Phone</label><input className="dharti-input" required value={farmerForm.phone} onChange={(e) => setFarmerForm({ ...farmerForm, phone: e.target.value })} /></div>
            <div><label className="dharti-label">Village</label><select className="dharti-input" value={farmerForm.village_id} onChange={(e) => setFarmerForm({ ...farmerForm, village_id: e.target.value })}>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(meta.villages || []).map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select></div>
          </div>
          <div>
            <label className="dharti-label">Account PIN / Password (Required)</label>
            <input
              className="dharti-input"
              type="text"
              required
              minLength={4}
              value={farmerForm.password}
              onChange={(e) => setFarmerForm({ ...farmerForm, password: e.target.value })}
              placeholder="Set PIN or password (min 4 characters)"
            />
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-bold text-emerald-950">Initial Wallet Deposit (₹)</label>
              <div className="flex gap-1">
                {["0", "2000", "3000", "5000"].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setFarmerForm({ ...farmerForm, initial_wallet_deposit: v })}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      farmerForm.initial_wallet_deposit === v
                        ? "bg-emerald-700 text-white border-emerald-700"
                        : "bg-white text-emerald-800 border-emerald-300"
                    }`}
                  >
                    ₹{v}
                  </button>
                ))}
              </div>
            </div>
            <input
              className="dharti-input bg-white"
              type="number"
              min="0"
              step="100"
              value={farmerForm.initial_wallet_deposit}
              onChange={(e) => setFarmerForm({ ...farmerForm, initial_wallet_deposit: e.target.value })}
              placeholder="e.g. 2000 (Min ₹2,000 required to book)"
            />
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Farmer</button>
        </form>
      </Modal>

      <Modal open={operatorModal} onClose={() => setOperatorModal(false)} title="Register New Operator">
        <form onSubmit={submitOperator} className="space-y-3">
          <div><label className="dharti-label">Full Name</label><input className="dharti-input" required value={operatorForm.name} onChange={(e) => setOperatorForm({ ...operatorForm, name: e.target.value })} placeholder="e.g. Suresh Verma" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Mobile (Login ID)</label><input className="dharti-input" required value={operatorForm.phone} onChange={(e) => setOperatorForm({ ...operatorForm, phone: e.target.value })} placeholder="9826XXXXXX" /></div>
            <div><label className="dharti-label">Email (Optional)</label><input className="dharti-input" type="email" value={operatorForm.email} onChange={(e) => setOperatorForm({ ...operatorForm, email: e.target.value })} placeholder="Auto-generated if empty" /></div>
          </div>
          <div>
            <label className="dharti-label">Account PIN / Password (Required)</label>
            <input className="dharti-input" type="text" required minLength={4} value={operatorForm.password} onChange={(e) => setOperatorForm({ ...operatorForm, password: e.target.value })} placeholder="Set PIN or password (min 4 chars)" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Hourly Wage Rate (₹/hr)</label><input className="dharti-input" type="number" min="0" value={operatorForm.hourly_wage_rate} onChange={(e) => setOperatorForm({ ...operatorForm, hourly_wage_rate: e.target.value })} /></div>
            <div><label className="dharti-label">License No (Optional)</label><input className="dharti-input" value={operatorForm.license_no} onChange={(e) => setOperatorForm({ ...operatorForm, license_no: e.target.value })} placeholder="MP09-XXXX" /></div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Operator</button>
        </form>
      </Modal>

      <Modal open={mechanicModal} onClose={() => setMechanicModal(false)} title="Register New Mechanic">
        <form onSubmit={submitMechanic} className="space-y-3">
          <div><label className="dharti-label">Full Name</label><input className="dharti-input" required value={mechanicForm.name} onChange={(e) => setMechanicForm({ ...mechanicForm, name: e.target.value })} placeholder="e.g. Rajesh Mistri" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Mobile (Login ID)</label><input className="dharti-input" required value={mechanicForm.phone} onChange={(e) => setMechanicForm({ ...mechanicForm, phone: e.target.value })} placeholder="9826XXXXXX" /></div>
            <div><label className="dharti-label">Email (Optional)</label><input className="dharti-input" type="email" value={mechanicForm.email} onChange={(e) => setMechanicForm({ ...mechanicForm, email: e.target.value })} placeholder="Auto-generated if empty" /></div>
          </div>
          <div>
            <label className="dharti-label">Account PIN / Password (Required)</label>
            <input className="dharti-input" type="text" required minLength={4} value={mechanicForm.password} onChange={(e) => setMechanicForm({ ...mechanicForm, password: e.target.value })} placeholder="Set PIN or password (min 4 chars)" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Specialty</label><input className="dharti-input" value={mechanicForm.specialty} onChange={(e) => setMechanicForm({ ...mechanicForm, specialty: e.target.value })} /></div>
            <div><label className="dharti-label">Workshop Location</label><input className="dharti-input" value={mechanicForm.workshop_location} onChange={(e) => setMechanicForm({ ...mechanicForm, workshop_location: e.target.value })} /></div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Mechanic</button>
        </form>
      </Modal>

      <Modal open={fieldModal} onClose={() => setFieldModal(false)} title="Register Field (with Bigha→Acre Conversion)">
        <form onSubmit={submitField} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Farmer</label><select className="dharti-input" required value={fieldForm.farmer_id} onChange={(e) => setFieldForm({ ...fieldForm, farmer_id: e.target.value })}>
              <option value="">Select</option>
              {farmers.map((f) => <option key={f.id} value={f.id}>{f.farmer_code} — {f.name}</option>)}
            </select></div>
            <div><label className="dharti-label">Field Name</label><input className="dharti-input" required value={fieldForm.field_name} onChange={(e) => setFieldForm({ ...fieldForm, field_name: e.target.value })} placeholder="North Plot" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="dharti-label">Area Value</label><input className="dharti-input" type="number" step="0.01" required value={fieldForm.area_value} onChange={(e) => setFieldForm({ ...fieldForm, area_value: e.target.value })} /></div>
            <div><label className="dharti-label">Unit</label><select className="dharti-input" value={fieldForm.input_unit} onChange={(e) => setFieldForm({ ...fieldForm, input_unit: e.target.value })}><option value="BIGHA">Bigha</option><option value="ACRE">Acre</option></select></div>
            <div><label className="dharti-label">Factor</label><input className="dharti-input" type="number" step="0.001" value={fieldForm.custom_bigha_factor} onChange={(e) => setFieldForm({ ...fieldForm, custom_bigha_factor: e.target.value })} /></div>
          </div>
          <div className="p-2.5 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs font-semibold text-forest-900">
            Stored in Acres: {fieldForm.area_value ? (Number(fieldForm.area_value) * (fieldForm.input_unit === "BIGHA" ? Number(fieldForm.custom_bigha_factor || 0.625) : 1)).toFixed(3) : "0"} acres
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Field</button>
        </form>
      </Modal>

      <Modal open={sarpanchModal} onClose={() => setSarpanchModal(false)} title="Sarpanch Group Booking (Batch Multi-Family)">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (sarpanchForm.selectedFieldIds.length === 0) {
              setToast({ msg: "Select at least one family field in the village", type: "error" });
              return;
            }
            const gRes = await fetch("/api/bookings/groups", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title: sarpanchForm.title,
                village_id: Number(sarpanchForm.village_id),
                sarpanch_name: sarpanchForm.sarpanch_name,
                sarpanch_phone: sarpanchForm.sarpanch_phone,
                discount_pct: Number(sarpanchForm.discount_pct || 5),
                target_date: sarpanchForm.target_date,
              }),
            });
            const gd = await gRes.json();
            if (!gRes.ok) {
              setToast({ msg: gd.error || "Failed to create group", type: "error" });
              return;
            }
            // Group selected fields by farmer_id so each farmer gets one multi-field GROUP_SARPANCH booking
            const byFarmer: Record<number, number[]> = {};
            for (const fidStr of sarpanchForm.selectedFieldIds) {
              const fl = fields.find((x) => String(x.id) === fidStr);
              if (!fl) continue;
              const arr = byFarmer[fl.farmer_id] || [];
              arr.push(fl.id);
              byFarmer[fl.farmer_id] = arr;
            }
            let createdCount = 0;
            for (const [farmerIdStr, fIds] of Object.entries(byFarmer)) {
              const farmerId = Number(farmerIdStr);
              const bRes = await fetch("/api/bookings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  farmer_id: farmerId,
                  field_id: fIds[0],
                  field_ids: fIds,
                  category_id: Number(sarpanchForm.category_id),
                  group_id: gd.id,
                  source: "GROUP_SARPANCH",
                  preferred_date: sarpanchForm.target_date,
                  preferred_time: "07:00",
                  preferred_end_time: "11:00",
                  notes: `Sarpanch Group ${gd.group_code} (${sarpanchForm.discount_pct}% group rate). ${sarpanchForm.notes}`.trim(),
                }),
              });
              if (bRes.ok) createdCount += 1;
            }
            setSarpanchModal(false);
            setSarpanchForm((p) => ({ ...p, selectedFieldIds: [] }));
            setToast({ msg: `Created ${gd.group_code} with ${createdCount} family booking(s) at ${sarpanchForm.discount_pct}% group rate!`, type: "success" });
            loadAll();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Group Title</label><input className="dharti-input" required value={sarpanchForm.title} onChange={(e) => setSarpanchForm({ ...sarpanchForm, title: e.target.value })} /></div>
            <div>
              <label className="dharti-label">Village</label>
              <select className="dharti-input" required value={sarpanchForm.village_id} onChange={(e) => setSarpanchForm({ ...sarpanchForm, village_id: e.target.value, selectedFieldIds: [] })}>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(meta.villages || []).map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><label className="dharti-label">Sarpanch Name</label><input className="dharti-input" value={sarpanchForm.sarpanch_name} onChange={(e) => setSarpanchForm({ ...sarpanchForm, sarpanch_name: e.target.value })} placeholder="Shri ..." /></div>
            <div><label className="dharti-label">Group Discount %</label><input className="dharti-input" type="number" min="0" max="25" required value={sarpanchForm.discount_pct} onChange={(e) => setSarpanchForm({ ...sarpanchForm, discount_pct: e.target.value })} /></div>
            <div><label className="dharti-label">Target Date</label><input className="dharti-input" type="date" required value={sarpanchForm.target_date} onChange={(e) => setSarpanchForm({ ...sarpanchForm, target_date: e.target.value })} /></div>
          </div>
          <div>
            <label className="dharti-label">Equipment Category</label>
            <select className="dharti-input" required value={sarpanchForm.category_id} onChange={(e) => setSarpanchForm({ ...sarpanchForm, category_id: e.target.value })}>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(meta.categories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name} (₹{c.default_rate}/{c.billing_unit})</option>)}
            </select>
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="dharti-label mb-0">Select Village Family Fields ({sarpanchForm.selectedFieldIds.length} selected)</label>
              <button
                type="button"
                onClick={() => {
                  const vFields = fields.filter((fl) => !sarpanchForm.village_id || String(fl.village_id) === String(sarpanchForm.village_id)).map((fl) => String(fl.id));
                  setSarpanchForm((p) => ({ ...p, selectedFieldIds: vFields }));
                }}
                className="text-[11px] font-bold text-forest-700 hover:underline"
              >
                Select All in Village
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto rounded-xl border border-cream-300 bg-cream-50 p-2 space-y-1 text-xs">
              {fields.filter((fl) => !sarpanchForm.village_id || String(fl.village_id) === String(sarpanchForm.village_id)).map((fl) => {
                const checked = sarpanchForm.selectedFieldIds.includes(String(fl.id));
                return (
                  <label key={fl.id} className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setSarpanchForm((p) => ({
                        ...p,
                        selectedFieldIds: checked ? p.selectedFieldIds.filter((x) => x !== String(fl.id)) : [...p.selectedFieldIds, String(fl.id)],
                      }))}
                    />
                    <span className="font-semibold">{fl.farmer_name}</span>
                    <span className="text-charcoal-500">— {fl.field_name} ({fl.area_acres} ac)</span>
                  </label>
                );
              })}
              {fields.filter((fl) => !sarpanchForm.village_id || String(fl.village_id) === String(sarpanchForm.village_id)).length === 0 && (
                <div className="text-charcoal-500 p-2">No saved fields in this village yet.</div>
              )}
            </div>
          </div>
          <button type="submit" className="dharti-btn-lime w-full">Create Sarpanch Group &amp; Queue All Bookings</button>
        </form>
      </Modal>

      <Modal open={!!resolveModal} onClose={() => setResolveModal(null)} title={`Resolve Farmer Query — ${resolveModal?.farmer_name || ""}`}>
        <form onSubmit={submitResolveQuery} className="space-y-3">
          <div className="p-3 rounded-xl bg-cream-100 border border-cream-200 text-xs">
            <div className="font-bold text-forest-900">{resolveModal?.subject}</div>
            <div className="text-charcoal-600 mt-1">{resolveModal?.description}</div>
          </div>
          <div>
            <label className="dharti-label">Status</label>
            <select className="dharti-input" value={resolveForm.status} onChange={(e) => setResolveForm({ ...resolveForm, status: e.target.value })}>
              <option value="IN_REVIEW">IN_REVIEW</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="OPEN">OPEN</option>
            </select>
          </div>
          <div>
            <label className="dharti-label">Resolution Reply (Visible to Farmer)</label>
            <textarea className="dharti-input" required rows={4} value={resolveForm.resolution_notes} onChange={(e) => setResolveForm({ ...resolveForm, resolution_notes: e.target.value })} placeholder="Write the answer or resolution for the farmer..." />
          </div>
          <button type="submit" className="dharti-btn-lime w-full">Save & Notify Farmer</button>
        </form>
      </Modal>

      <Modal open={allocModal !== null} onClose={() => setAllocModal(null)} title="Allocate Machine & Operator">
        {(() => {
          const allocBooking = bookings.find((b) => b.id === allocModal);
          const matchingAvailable = equipment.filter(
            (e) => e.status === "AVAILABLE" && (!allocBooking || Number(e.category_id) === Number(allocBooking.category_id))
          );
          return (
            <form onSubmit={submitAllocate} className="space-y-3">
              {allocBooking && (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-xs text-forest-900 flex justify-between items-center gap-2">
                    <span>Booking <b>{allocBooking.booking_code}</b> — Requested: <b>{allocBooking.category_name}</b> ({allocBooking.farmer_name})</span>
                    <button type="button" onClick={() => openFarmerHistory(allocBooking.farmer_id)} className="underline font-bold text-forest-800 shrink-0">Full History</button>
                  </div>
                  {inlineRisk?.stats && inlineRisk?.farmer?.id === allocBooking.farmer_id && (
                    <div className={`p-2.5 rounded-xl border text-[11px] flex flex-wrap justify-between items-center gap-2 ${
                      inlineRisk.stats.riskFactor === "HIGH" ? "bg-red-50 border-red-300 text-red-900" :
                        inlineRisk.stats.riskFactor === "MEDIUM" ? "bg-amber-50 border-amber-300 text-amber-950" :
                          "bg-emerald-50 border-emerald-200 text-emerald-950"
                    }`}>
                      <span>
                        Risk: <b>{inlineRisk.stats.riskFactor}</b> ({inlineRisk.stats.riskScore}/100) ·
                        Wallet: <b>{formatINR(inlineRisk.wallet?.balance)}</b> ·
                        Dues Missed: <b>{inlineRisk.stats.duesMissed}</b> ·
                        Paid On Time: <b>{inlineRisk.stats.duesPaidOnTime}</b> ·
                        Rating: <b>{inlineRisk.stats.avgRating ?? "N/A"}</b>
                      </span>
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className="dharti-label">
                  Available {allocBooking ? allocBooking.category_name : "Equipment"} ({matchingAvailable.length})
                </label>
                <select className="dharti-input" required value={allocForm.equipment_id} onChange={(e) => setAllocForm({ ...allocForm, equipment_id: e.target.value })}>
                  <option value="">{matchingAvailable.length ? `Select available ${allocBooking?.category_name || "machine"}` : `No available ${allocBooking?.category_name || "machine"}`}</option>
                  {matchingAvailable.map((e) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
                </select>
              </div>
              <div><label className="dharti-label">Operator</label><select className="dharti-input" required value={allocForm.operator_id} onChange={(e) => setAllocForm({ ...allocForm, operator_id: e.target.value })}>
                <option value="">Select operator</option>
                {operators.map((op) => {
                  const targetDate = allocBooking?.preferred_date || allocForm.scheduled_date;
                  const onLeave = opLeaves.find((lv) => Number(lv.operator_id) === Number(op.id) && lv.leave_date === targetDate && lv.status === "APPROVED");
                  return (
                    <option key={op.id} value={op.id} disabled={Boolean(onLeave)}>
                      {op.operator_code} — {op.name} ({onLeave ? `ON LEAVE: ${onLeave.reason}` : op.status})
                    </option>
                  );
                })}
              </select></div>
              <div>
                <label className="dharti-label">Scheduled Date (Locked — Farmer&apos;s Requested Date)</label>
                <div className="dharti-input bg-cream-200/80 text-charcoal-700 font-semibold cursor-not-allowed select-none">
                  {allocBooking?.preferred_date || allocForm.scheduled_date}
                </div>
              </div>
              <button type="submit" disabled={matchingAvailable.length === 0} className="dharti-btn-primary w-full">Confirm Allocation</button>
            </form>
          );
        })()}
      </Modal>

      <Modal open={overrideModal !== null} onClose={() => setOverrideModal(null)} title="Cancel - Allocation">
        <form onSubmit={submitOverride} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
            Cancel booking / allocation currently at queue position <b>#{overrideModal?.current}</b>. This action notifies the farmer and is logged to the Audit Trail.
          </div>
          <div><label className="dharti-label">Reason (Required)</label><textarea className="dharti-input" required minLength={3} value={overrideForm.reason} onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })} placeholder="e.g. Machine unavailable due to maintenance" /></div>
          <button type="submit" className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition">Confirm Cancel - Allocation</button>
        </form>
      </Modal>

      <Modal open={toolCheckoutModal} onClose={() => setToolCheckoutModal(false)} title="Checkout Small Tool (₹300/day, ₹1,000 Deposit)">
        <form onSubmit={submitToolCheckout} className="space-y-3">
          <div><label className="dharti-label">Available Tool</label><select className="dharti-input" required value={toolOutForm.tool_id} onChange={(e) => setToolOutForm({ ...toolOutForm, tool_id: e.target.value })}>
            <option value="">Select tool</option>
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {(toolsData.tools || []).filter((t: any) => t.status === "AVAILABLE").map((t: any) => <option key={t.id} value={t.id}>{t.tool_code} — {t.name}</option>)}
          </select></div>
          <div><label className="dharti-label">Farmer</label><select className="dharti-input" required value={toolOutForm.farmer_id} onChange={(e) => setToolOutForm({ ...toolOutForm, farmer_id: e.target.value })}>
            <option value="">Select farmer</option>
            {farmers.map((f) => <option key={f.id} value={f.id}>{f.farmer_code} — {f.name}</option>)}
          </select></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Checkout Date</label><input className="dharti-input" type="date" required value={toolOutForm.checkout_date} onChange={(e) => setToolOutForm({ ...toolOutForm, checkout_date: e.target.value })} /></div>
            <div><label className="dharti-label">Expected Return</label><input className="dharti-input" type="date" required value={toolOutForm.expected_return_date} onChange={(e) => setToolOutForm({ ...toolOutForm, expected_return_date: e.target.value })} /></div>
          </div>
          <div><label className="dharti-label">Deposit Collected (₹)</label><input className="dharti-input" type="number" required value={toolOutForm.deposit_collected} onChange={(e) => setToolOutForm({ ...toolOutForm, deposit_collected: e.target.value })} /></div>
          <button type="submit" className="dharti-btn-primary w-full">Issue Tool & Hold Deposit</button>
        </form>
      </Modal>

      <Modal open={!!payOpModal} onClose={() => setPayOpModal(null)} title={`Pay Operator — ${payOpModal?.name || ""}`}>
        <form onSubmit={submitPayOperator} className="space-y-3">
          <div className="p-3 rounded-xl bg-cream-100 text-xs space-y-1">
            <div>Operator: <b>{payOpModal?.operator_code} · {payOpModal?.name}</b> ({payOpModal?.phone})</div>
            <div>Hours Worked: <b>{Number(payOpModal?.total_hours || 0).toFixed(1)} hrs</b> · Rate: <b>{formatINR(payOpModal?.hourly_wage_rate)}/hr</b></div>
            <div>Pending Balance: <b className="text-earth-600">{formatINR(payOpModal?.pending_wages)}</b></div>
          </div>
          {(payOpModal?.recent_slots?.length > 0 || payOpModal?.activity_logs?.length > 0) && (
            <div className="max-h-48 overflow-y-auto space-y-2 text-[11px]">
              {payOpModal?.recent_slots?.length > 0 && (
                <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 space-y-1">
                  <div className="font-bold text-forest-900">Operator Slot Details</div>
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {payOpModal.recent_slots.map((sl: any) => (
                    <div key={sl.id} className="border-b border-forest-100 last:border-0 pb-1">
                      <div><b>{sl.job_code}</b> · {sl.asset_code} · {sl.farmer_name} · <b>{sl.actual_hours} hrs</b> ({sl.status})</div>
                      <div className="text-[10px] text-charcoal-600">
                        Date: {sl.scheduled_time} · Meter: {sl.start_hour_meter ?? "—"} → {sl.end_hour_meter ?? "—"}
                        {sl.booking_notes ? ` · ${sl.booking_notes}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {payOpModal?.activity_logs?.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                  <div className="font-bold text-amber-950">Login / Logout &amp; Pause / Resume Timings</div>
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {payOpModal.activity_logs.slice(0, 8).map((lg: any) => (
                    <div key={lg.id} className="flex justify-between gap-2 text-[10px] border-b border-amber-100 last:border-0 pb-0.5">
                      <span><b>{lg.event_type}</b>{lg.job_code ? ` (${lg.job_code})` : ""} — {lg.notes || ""}</span>
                      <span className="font-mono shrink-0">{lg.event_time}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="dharti-label">Payment Amount (₹)</label>
              <input className="dharti-input" type="number" min="1" required value={payOpForm.amount} onChange={(e) => setPayOpForm({ ...payOpForm, amount: e.target.value })} />
            </div>
            <div>
              <label className="dharti-label">Hours (Optional)</label>
              <input className="dharti-input" type="number" step="0.5" placeholder="Auto" value={payOpForm.hours_worked} onChange={(e) => setPayOpForm({ ...payOpForm, hours_worked: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="dharti-btn-lime w-full py-3">Confirm & Give Payment to Operator</button>
        </form>
      </Modal>

      <Modal open={!!reviewJobModal} onClose={() => setReviewJobModal(null)} title={`Review Job Details — ${reviewJobModal?.job_code || ""}`}>
        {reviewJobModal && (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 space-y-1">
              <div className="font-bold text-sm text-forest-900">{reviewJobModal.farmer_name} ({reviewJobModal.village_name})</div>
              <div>Machine: <b>{reviewJobModal.asset_code}</b> · Operator: <b>{reviewJobModal.operator_name}</b></div>
              <div>Status: <StatusBadge status={reviewJobModal.status} /></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-cream-100"><b>Start Meter:</b> {reviewJobModal.start_hour_meter ?? "—"} hrs</div>
              <div className="p-3 rounded-xl bg-cream-100"><b>End Meter:</b> {reviewJobModal.end_hour_meter ?? "—"} hrs</div>
              <div className="p-3 rounded-xl bg-limeaccent-50 border border-limeaccent-200"><b>Actual Working Hrs:</b> {reviewJobModal.actual_hours} hrs</div>
              <div className="p-3 rounded-xl bg-cream-100"><b>Area Covered:</b> {reviewJobModal.area_covered_acres} acres</div>
              <div className="p-3 rounded-xl bg-earth-50 border border-earth-200"><b>Diesel Used:</b> {reviewJobModal.diesel_liters} L ({formatINR(reviewJobModal.diesel_cost)})</div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200"><b>Stuck-in-Soil:</b> {reviewJobModal.stuck_hours} hrs (excluded)</div>
            </div>
            {reviewJobModal.warehouse_logs?.length > 0 && (
              <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 space-y-1.5">
                <div className="font-bold text-forest-900">Warehouse Vehicle Logs</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {reviewJobModal.warehouse_logs.map((wl: any) => (
                  <div key={wl.id} className="flex justify-between text-[11px]">
                    <span className="font-semibold">{wl.event_type === "COLLECTED" ? "Collected from Warehouse" : "Deployed in Warehouse"}</span>
                    <span>{wl.log_date} · <b>{wl.log_time}</b>{wl.meter_reading != null ? ` (${wl.meter_reading} hrs)` : ""}</span>
                  </div>
                ))}
              </div>
            )}
            {reviewJobModal.notes && (
              <div className="p-3 rounded-xl bg-cream-50 border border-cream-200">
                <b>Operator Notes:</b> {String(reviewJobModal.notes).replace(/\[COMPLETION_REQUESTED[^\]]*\]\s*/g, "") || "—"}
              </div>
            )}
            {reviewJobModal.evidence?.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {reviewJobModal.evidence.map((ev: any) => (
                  <img key={ev.id} src={ev.file_url} alt="evidence" className="w-full h-24 object-cover rounded-xl border border-cream-300" />
                ))}
              </div>
            )}
            {reviewJobModal.status !== "COMPLETED" && reviewJobModal.status !== "VERIFIED" && (
              (String(reviewJobModal.notes || "").includes("[COMPLETION_REQUESTED:") || reviewJobModal.end_hour_meter != null) ? (
                <button
                  onClick={async () => {
                    await updateJobStatus(reviewJobModal.id, "COMPLETED");
                    setReviewJobModal(null);
                  }}
                  className="dharti-btn-lime w-full py-3 text-sm"
                >
                  ✓ Approve Details & Mark COMPLETED (Update Farmer Bill)
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold text-center">
                  Waiting for Operator to submit work details (completion request) before COMPLETED is enabled.
                </div>
              )
            )}
          </div>
        )}
      </Modal>

      <Modal open={addMachineModal} onClose={() => setAddMachineModal(false)} title="Add New Machine to Fleet">
        <form onSubmit={submitAddMachine} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Asset Code</label><input className="dharti-input" required value={newMachineForm.asset_code} onChange={(e) => setNewMachineForm({ ...newMachineForm, asset_code: e.target.value })} placeholder="TR-09" /></div>
            <div><label className="dharti-label">Category</label><select className="dharti-input" required value={newMachineForm.category_id} onChange={(e) => setNewMachineForm({ ...newMachineForm, category_id: e.target.value })}>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(meta.categories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
          </div>
          <div><label className="dharti-label">Machine Name</label><input className="dharti-input" required value={newMachineForm.name} onChange={(e) => setNewMachineForm({ ...newMachineForm, name: e.target.value })} placeholder="Tractor #9 (Mahindra 575 DI)" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Model</label><input className="dharti-input" value={newMachineForm.model} onChange={(e) => setNewMachineForm({ ...newMachineForm, model: e.target.value })} placeholder="Mahindra 575 DI" /></div>
            <div><label className="dharti-label">Registration No</label><input className="dharti-input" value={newMachineForm.registration_no} onChange={(e) => setNewMachineForm({ ...newMachineForm, registration_no: e.target.value })} placeholder="MP-09-TR-1009" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="dharti-label">Service Int. (Hrs)</label><input className="dharti-input" type="number" value={newMachineForm.service_interval_hours} onChange={(e) => setNewMachineForm({ ...newMachineForm, service_interval_hours: e.target.value })} /></div>
            <div><label className="dharti-label">Mileage (L/hr)</label><input className="dharti-input" type="number" step="0.1" value={newMachineForm.expected_mileage_lph} onChange={(e) => setNewMachineForm({ ...newMachineForm, expected_mileage_lph: e.target.value })} /></div>
            <div><label className="dharti-label">Cost (₹)</label><input className="dharti-input" type="number" value={newMachineForm.purchase_cost} onChange={(e) => setNewMachineForm({ ...newMachineForm, purchase_cost: e.target.value })} /></div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Machine to Fleet</button>
        </form>
      </Modal>

      <Modal open={addToolModal} onClose={() => setAddToolModal(false)} title="Add New Small Tool (Visible to Farmers)">
        <form onSubmit={submitAddTool} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Tool Code</label><input className="dharti-input" required value={newToolForm.tool_code} onChange={(e) => setNewToolForm({ ...newToolForm, tool_code: e.target.value })} placeholder="BS-06" /></div>
            <div><label className="dharti-label">Tool Type</label><select className="dharti-input" value={newToolForm.tool_type} onChange={(e) => setNewToolForm({ ...newToolForm, tool_type: e.target.value })}><option value="BATTERY_SPRAYER">Battery Sprayer</option><option value="WATER_PUMP">Water Pump</option><option value="OTHER">Other Tool</option></select></div>
          </div>
          <div><label className="dharti-label">Tool Name</label><input className="dharti-input" required value={newToolForm.name} onChange={(e) => setNewToolForm({ ...newToolForm, name: e.target.value })} placeholder="Battery Sprayer 16L #6" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Daily Rate (₹/Day)</label><input className="dharti-input" type="number" required value={newToolForm.daily_rate} onChange={(e) => setNewToolForm({ ...newToolForm, daily_rate: e.target.value })} /></div>
            <div><label className="dharti-label">Deposit (₹)</label><input className="dharti-input" type="number" required value={newToolForm.deposit_amount} onChange={(e) => setNewToolForm({ ...newToolForm, deposit_amount: e.target.value })} /></div>
          </div>
          <button type="submit" className="dharti-btn-lime w-full">Save Tool to Inventory</button>
        </form>
      </Modal>

      <Modal open={!!toolReturnModal} onClose={() => setToolReturnModal(null)} title={`Inspect & Approve Return — ${toolReturnModal?.tool_code || ""}`}>
        {(() => {
          const daysTaken = toolReturnModal
            ? Math.max(1, Math.ceil((new Date(toolRetForm.actual_return_date).getTime() - new Date(toolReturnModal.checkout_date).getTime()) / 86400000))
            : 1;
          const normalRent = daysTaken * Number(toolReturnModal?.daily_rate || 300);
          const extra = toolRetForm.condition_status === "BAD" ? Number(toolRetForm.damage_deduction || 0) : 0;
          const finalTotal = normalRent + extra + Number(toolRetForm.late_fee_override || 0);
          return (
            <form onSubmit={submitToolReturn} className="space-y-3">
              <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 text-xs flex justify-between">
                <span>Checked out: <b>{toolReturnModal?.checkout_date}</b></span>
                <span>Days taken: <b>{daysTaken} day(s)</b></span>
              </div>
              {(() => {
                const retPhotoMatch = String(toolReturnModal?.notes || "").match(/\[RETURN_PHOTO:([^\]]+)\]/);
                const retPhoto = toolReturnModal?.return_photo_url || (retPhotoMatch ? retPhotoMatch[1] : null);
                if (!toolReturnModal?.checkout_photo_url && !retPhoto) return null;
                return (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl border border-cream-300 overflow-hidden bg-cream-50">
                      <div className="px-2 py-1 font-bold bg-cream-100">Issued (Present) Photo</div>
                      {toolReturnModal?.checkout_photo_url ? (
                        <img src={toolReturnModal.checkout_photo_url} alt="Issued" className="w-full h-28 object-cover" />
                      ) : <div className="h-28 flex items-center justify-center text-charcoal-400">No photo</div>}
                    </div>
                    <div className="rounded-xl border border-cream-300 overflow-hidden bg-cream-50">
                      <div className="px-2 py-1 font-bold bg-amber-100 text-amber-950">Farmer Return Photo</div>
                      {retPhoto ? (
                        <img src={retPhoto} alt="Returned" className="w-full h-28 object-cover" />
                      ) : <div className="h-28 flex items-center justify-center text-charcoal-400">No photo</div>}
                    </div>
                  </div>
                );
              })()}
              <div><label className="dharti-label">Actual Return Date</label><input className="dharti-input" type="date" required value={toolRetForm.actual_return_date} onChange={(e) => setToolRetForm({ ...toolRetForm, actual_return_date: e.target.value })} /></div>
              <div>
                <label className="dharti-label">Tool Condition Check</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setToolRetForm({ ...toolRetForm, condition_status: "GOOD", damage_deduction: "0" })}
                    className={`py-2.5 rounded-xl text-xs font-bold border transition ${toolRetForm.condition_status === "GOOD" ? "bg-emerald-700 text-white border-emerald-700" : "bg-cream-50 text-charcoal-700 border-cream-300"}`}
                  >
                    ✓ GOOD (Normal Bill)
                  </button>
                  <button
                    type="button"
                    onClick={() => setToolRetForm({ ...toolRetForm, condition_status: "BAD" })}
                    className={`py-2.5 rounded-xl text-xs font-bold border transition ${toolRetForm.condition_status === "BAD" ? "bg-red-700 text-white border-red-700" : "bg-cream-50 text-charcoal-700 border-cream-300"}`}
                  >
                    ✗ BAD (Add Extra Bill)
                  </button>
                </div>
              </div>
              {toolRetForm.condition_status === "BAD" && (
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="dharti-label">Fine / Damage Amount (₹)</label><input className="dharti-input" type="number" min="1" required value={toolRetForm.damage_deduction} onChange={(e) => setToolRetForm({ ...toolRetForm, damage_deduction: e.target.value })} /></div>
                  <div><label className="dharti-label">Damage Description (Required)</label><input className="dharti-input" required value={toolRetForm.damage_description} onChange={(e) => setToolRetForm({ ...toolRetForm, damage_description: e.target.value })} placeholder="Nozzle broken, handle bent..." /></div>
                </div>
              )}
              <label className="flex items-center gap-2 text-xs font-bold text-forest-900 p-2.5 rounded-xl bg-cream-100 border border-cream-300 cursor-pointer">
                <input type="checkbox" checked={toolRetForm.debit_from_wallet} onChange={(e) => setToolRetForm({ ...toolRetForm, debit_from_wallet: e.target.checked })} className="w-4 h-4 accent-forest-700" />
                Debit final bill ({formatINR(finalTotal)}) directly from Farmer Wallet
              </label>
              <div className="p-3 rounded-xl bg-limeaccent-50 border border-limeaccent-200 text-xs text-forest-900 font-semibold space-y-1">
                <div>Normal Rent ({daysTaken} × {formatINR(toolReturnModal?.daily_rate)}): <b>{formatINR(normalRent)}</b></div>
                {extra > 0 && <div className="text-red-700">Extra Damage Charge: <b>+{formatINR(extra)}</b></div>}
                <div className="pt-1 border-t border-limeaccent-300 text-sm">Final Farmer Bill: <b>{formatINR(finalTotal)}</b> (Deposit refund preview: {formatINR(retPreviewRefund)})</div>
              </div>
              <button type="submit" className="dharti-btn-primary w-full">
                {toolRetForm.condition_status === "GOOD" ? "Approve Return & Send Normal Bill" : "Approve Return & Send Extra Bill"}
              </button>
            </form>
          );
        })()}
      </Modal>

      <Modal open={!!approveToolModal} onClose={() => setApproveToolModal(null)} title={`Approve Tool Rental — ${approveToolModal?.tool_code || ""}`}>
        <form onSubmit={submitApproveTool} className="space-y-3">
          <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 text-xs flex justify-between items-center gap-2">
            <span>Farmer: <b>{approveToolModal?.farmer_name}</b> · Tool: <b>{approveToolModal?.tool_name}</b> ({approveToolModal?.rental_code})</span>
            {approveToolModal && <button type="button" onClick={() => openFarmerHistory(approveToolModal.farmer_id)} className="underline font-bold text-forest-800 shrink-0">Full History</button>}
          </div>
          {inlineRisk?.stats && inlineRisk?.farmer?.id === approveToolModal?.farmer_id && (
            <div className={`p-2.5 rounded-xl border text-[11px] space-y-1 ${
              inlineRisk.stats.riskFactor === "HIGH" ? "bg-red-50 border-red-300 text-red-900" :
                inlineRisk.stats.riskFactor === "MEDIUM" ? "bg-amber-50 border-amber-300 text-amber-950" :
                  "bg-emerald-50 border-emerald-200 text-emerald-950"
            }`}>
              <div>
                Risk: <b>{inlineRisk.stats.riskFactor}</b> ({inlineRisk.stats.riskScore}/100) ·
                Wallet: <b>{formatINR(inlineRisk.wallet?.balance)}</b> ·
                Dues Missed: <b>{inlineRisk.stats.duesMissed}</b> ·
                Paid On Time: <b>{inlineRisk.stats.duesPaidOnTime}</b> ·
                Bad Tool Returns: <b>{inlineRisk.stats.badToolReturns}</b>
              </div>
              {inlineRisk.stats.avgRating != null && <div>Feedback Rating: <b>{inlineRisk.stats.avgRating} ★</b> ({inlineRisk.stats.feedbackCount} reviews)</div>}
            </div>
          )}
          <div>
            <label className="dharti-label">Upload Present Equipment Photo (Required)</label>
            <input className="dharti-input bg-white" type="file" accept="image/*" required onChange={(e) => setApprovePhotoFile(e.target.files?.[0] || null)} />
            {approvePhotoFile && <div className="text-[11px] font-semibold text-forest-800 mt-1">Selected: {approvePhotoFile.name}</div>}
          </div>
          <button type="submit" className="dharti-btn-lime w-full py-3">✓ Approve Rental &amp; Send Photo to Farmer</button>
        </form>
      </Modal>

      <Modal open={!!historyModal} onClose={() => setHistoryModal(null)} title={`Farmer History & Risk Profile — ${historyModal?.farmer?.name || ""}`}>
        {historyLoading || historyModal?.loading ? (
          <div className="p-6 text-center text-xs text-charcoal-500">Loading farmer history...</div>
        ) : historyModal?.stats && (
          <div className="space-y-3 text-xs max-h-[75vh] overflow-y-auto pr-1">
            <div className={`p-3 rounded-xl border flex flex-wrap justify-between items-center gap-2 ${
              historyModal.stats.riskFactor === "HIGH" ? "bg-red-50 border-red-300 text-red-950" :
                historyModal.stats.riskFactor === "MEDIUM" ? "bg-amber-50 border-amber-300 text-amber-950" :
                  "bg-emerald-50 border-emerald-300 text-emerald-950"
            }`}>
              <div>
                <div className="font-bold text-sm">{historyModal.farmer.name} ({historyModal.farmer.farmer_code})</div>
                <div className="text-[11px]">{historyModal.farmer.village_name} · {historyModal.farmer.phone}</div>
              </div>
              <div className="text-right">
                <span className="px-2.5 py-1 rounded-full font-extrabold text-[11px] bg-white/80 border border-current">
                  RISK: {historyModal.stats.riskFactor} ({historyModal.stats.riskScore}/100)
                </span>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-cream-100 border border-cream-200 text-[11px]">
              <b>Risk Reasons:</b> {historyModal.stats.riskReasons.join(" · ")}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100"><div className="text-[10px] text-charcoal-500">Wallet Balance</div><div className="font-bold text-sm text-forest-900">{formatINR(historyModal.wallet?.balance)}</div></div>
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200"><div className="text-[10px] text-red-700">Dues Missed</div><div className="font-bold text-sm text-red-800">{historyModal.stats.duesMissed}</div></div>
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200"><div className="text-[10px] text-emerald-700">Paid On Time</div><div className="font-bold text-sm text-emerald-800">{historyModal.stats.duesPaidOnTime}</div></div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200"><div className="text-[10px] text-amber-800">Pending Dues</div><div className="font-bold text-sm text-amber-900">{formatINR(historyModal.stats.pendingDues)}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Avg Rating</div><div className="font-bold text-sm">{historyModal.stats.avgRating != null ? `${historyModal.stats.avgRating} ★` : "No ratings"}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Total Bookings</div><div className="font-bold text-sm">{historyModal.stats.totalBookings}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Tool Rentals</div><div className="font-bold text-sm">{historyModal.stats.totalToolRentals}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Bad Tool Returns</div><div className="font-bold text-sm text-red-700">{historyModal.stats.badToolReturns}</div></div>
            </div>

            {historyModal.damages?.length > 0 && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1">
                <div className="font-bold text-red-900">Tool Damage / Fine History</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {historyModal.damages.map((dm: any) => (
                  <div key={dm.id} className="text-[11px] flex justify-between">
                    <span><b>{dm.tool_code}</b>: {dm.description}</span>
                    <span className="font-bold text-red-700">{formatINR(dm.estimated_cost)}</span>
                  </div>
                ))}
              </div>
            )}

            {historyModal.confirmations?.length > 0 && (
              <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 space-y-1">
                <div className="font-bold text-forest-900">Previous Work Feedback &amp; Disputes</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {historyModal.confirmations.map((cf: any) => (
                  <div key={cf.id} className="text-[11px] border-b border-forest-100 last:border-0 pb-1">
                    <b>{cf.job_code}</b> · <StatusBadge status={cf.status} /> {cf.rating ? `· ${cf.rating}★` : ""} — {cf.comments || "No comment"}
                  </div>
                ))}
              </div>
            )}

            {historyModal.invoices?.length > 0 && (
              <div className="p-3 rounded-xl bg-cream-50 border border-cream-200 space-y-1">
                <div className="font-bold text-forest-900">Recent Invoices ({historyModal.invoices.length})</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {historyModal.invoices.slice(0, 8).map((inv: any) => (
                  <div key={inv.id} className="text-[11px] flex justify-between items-center">
                    <span className="font-mono">{inv.invoice_no}</span>
                    <span>{formatINR(inv.total_amount)} (Due: <b>{formatINR(inv.balance_amount)}</b>)</span>
                    <StatusBadge status={inv.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!walletModal} onClose={() => setWalletModal(null)} title={`${walletModal?.mode === "DEBIT" ? "Debit" : "Credit"} Wallet — ${walletModal?.name || ""}`}>
        <form onSubmit={submitWalletAdjust} className="space-y-3">
          <div className="p-3 rounded-xl bg-cream-100 text-xs">
            {walletModal?.ownerType} Wallet · Current Balance: <b>{formatINR(walletModal?.balance)}</b>
          </div>
          <div>
            <label className="dharti-label">Amount (₹)</label>
            <input className="dharti-input" type="number" min="1" required value={walletForm.amount} onChange={(e) => setWalletForm({ ...walletForm, amount: e.target.value })} />
          </div>
          <div>
            <label className="dharti-label">Reason / Description</label>
            <input className="dharti-input" required value={walletForm.description} onChange={(e) => setWalletForm({ ...walletForm, description: e.target.value })} placeholder="Tool fine, rental fee, cash top-up..." />
          </div>
          <button type="submit" className={walletModal?.mode === "DEBIT" ? "w-full rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-3 text-sm" : "dharti-btn-lime w-full py-3"}>
            Confirm {walletModal?.mode === "DEBIT" ? "Debit" : "Credit"}
          </button>
        </form>
      </Modal>

      <Modal open={!!payModal} onClose={() => setPayModal(null)} title={`Record Payment — ${payModal?.invoice_no}`}>
        <form onSubmit={submitPayment} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-cream-100 text-xs">Balance due: <b>{formatINR(payModal?.balance)}</b></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Amount (₹)</label><input className="dharti-input" type="number" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></div>
            <div><label className="dharti-label">Method</label><select className="dharti-input" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}><option value="WALLET">Farmer Wallet (Debit)</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank Transfer</option></select></div>
          </div>
          {payForm.method === "UPI" && <div><label className="dharti-label">UPI Reference</label><input className="dharti-input" value={payForm.upi_ref} onChange={(e) => setPayForm({ ...payForm, upi_ref: e.target.value })} /></div>}
          <button type="submit" className="dharti-btn-lime w-full">Record Payment</button>
        </form>
      </Modal>

      <Modal open={!!bdAssignModal} onClose={() => setBdAssignModal(null)} title={`Manage Breakdown ${bdAssignModal?.breakdown_code || ""}`}>
        <form onSubmit={submitBdAssign} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Mechanic</label><select className="dharti-input" value={bdAssignForm.mechanic_id} onChange={(e) => setBdAssignForm({ ...bdAssignForm, mechanic_id: e.target.value })}>
              <option value="">Select</option>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(maint.mechanics || []).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></div>
            <div><label className="dharti-label">Status</label><select className="dharti-input" value={bdAssignForm.status} onChange={(e) => setBdAssignForm({ ...bdAssignForm, status: e.target.value })}>
              <option value="ASSIGNED">ASSIGNED</option><option value="REPAIRING">REPAIRING</option><option value="RESOLVED">RESOLVED</option>
            </select></div>
          </div>
          <div><label className="dharti-label">Alternative Machine (Optional)</label><select className="dharti-input" value={bdAssignForm.alt_equipment_id} onChange={(e) => setBdAssignForm({ ...bdAssignForm, alt_equipment_id: e.target.value })}>
            <option value="">None</option>
            {equipment.filter((e) => e.status === "AVAILABLE").map((e) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
          </select></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Spare Part Used</label><select className="dharti-input" value={bdAssignForm.part_id} onChange={(e) => setBdAssignForm({ ...bdAssignForm, part_id: e.target.value })}>
              <option value="">None</option>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              {(maint.spareParts || []).map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.stock_qty} left)</option>)}
            </select></div>
            <div><label className="dharti-label">Repair / Labor Cost (₹)</label><input className="dharti-input" type="number" value={bdAssignForm.repair_cost} onChange={(e) => setBdAssignForm({ ...bdAssignForm, repair_cost: e.target.value })} /></div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Breakdown Update</button>
        </form>
      </Modal>

      <Modal open={serviceModal} onClose={() => setServiceModal(false)} title="Record Machine Service">
        <form onSubmit={submitService} className="space-y-3">
          <div><label className="dharti-label">Machine</label><select className="dharti-input" required value={serviceForm.equipment_id} onChange={(e) => setServiceForm({ ...serviceForm, equipment_id: e.target.value })}>
            <option value="">Select</option>
            {equipment.map((e) => <option key={e.id} value={e.id}>{e.asset_code} — {e.name}</option>)}
          </select></div>
          <div>
            <label className="dharti-label">Service / Repair Type (All Possible Repairs)</label>
            <select className="dharti-input" required value={serviceForm.service_type} onChange={(e) => setServiceForm({ ...serviceForm, service_type: e.target.value })}>
              {POSSIBLE_REPAIR_TYPES.map((rt) => <option key={rt} value={rt}>{rt}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="dharti-label">Engine Hrs</label><input className="dharti-input" type="number" value={serviceForm.engine_hours_at_service} onChange={(e) => setServiceForm({ ...serviceForm, engine_hours_at_service: e.target.value })} /></div>
            <div><label className="dharti-label">Parts (₹)</label><input className="dharti-input" type="number" value={serviceForm.parts_cost} onChange={(e) => setServiceForm({ ...serviceForm, parts_cost: e.target.value })} /></div>
            <div><label className="dharti-label">Labor (₹)</label><input className="dharti-input" type="number" value={serviceForm.labor_cost} onChange={(e) => setServiceForm({ ...serviceForm, labor_cost: e.target.value })} /></div>
          </div>
          <button type="submit" className="dharti-btn-primary w-full">Save Service Record</button>
        </form>
      </Modal>

      <Modal open={!!repairHistoryEq} onClose={() => setRepairHistoryEq(null)} title={`Repair & Service History — ${repairHistoryEq?.asset_code || ""}`}>
        {repairHistoryEq && (
          <div className="space-y-3 text-xs max-h-[75vh] overflow-y-auto pr-1">
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 flex flex-wrap justify-between items-center gap-2">
              <div>
                <div className="font-bold text-sm text-forest-900">{repairHistoryEq.name} ({repairHistoryEq.asset_code})</div>
                <div className="text-[11px] text-charcoal-600">
                  Engine Hrs: <b>{repairHistoryEq.engine_hours}</b> · Last Service: <b>{repairHistoryEq.last_service_hours} hrs</b> · Interval: <b>{repairHistoryEq.service_interval_hours} hrs</b>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={repairHistoryEq.status} />
                <StatusBadge status={repairHistoryEq.service_status} />
              </div>
            </div>

            {repairHistoryEq.status !== "RENTED" && (
              <div className="flex gap-2">
                <button onClick={() => { updateEquipmentStatus(repairHistoryEq.id, "MAINTENANCE"); setRepairHistoryEq(null); }} className="flex-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold py-2 text-xs">
                  Block as MAINTENANCE
                </button>
                <button onClick={() => { updateEquipmentStatus(repairHistoryEq.id, "AVAILABLE"); setRepairHistoryEq(null); }} className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2 text-xs">
                  Approve &amp; Set AVAILABLE
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100"><div className="text-[10px] text-charcoal-500">Total Revenue</div><div className="font-bold text-sm text-forest-900">{formatINR(repairHistoryEq.total_revenue)}</div></div>
              <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200"><div className="text-[10px] text-charcoal-500">Diesel + Maint.</div><div className="font-bold text-sm text-red-700">{formatINR(Number(repairHistoryEq.total_diesel_cost || 0) + Number(repairHistoryEq.total_maintenance_cost || 0))}</div></div>
              <div className="p-2.5 rounded-xl bg-limeaccent-50 border border-limeaccent-200"><div className="text-[10px] text-forest-800">Profit (No Op.)</div><div className="font-bold text-sm text-forest-900">{formatINR(repairHistoryEq.profit_without_operator)}</div></div>
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200"><div className="text-[10px] text-emerald-800">Net Profit (With Op.)</div><div className="font-bold text-sm text-emerald-900">{formatINR(repairHistoryEq.profit_with_operator)}</div></div>
            </div>

            <div className="p-2.5 rounded-xl bg-cream-100 border border-cream-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div>Jobs: <b>{repairHistoryEq.total_jobs || 0}</b></div>
              <div>Hours: <b>{Number(repairHistoryEq.total_hours || 0).toFixed(1)} hrs</b></div>
              <div>Area: <b>{Number(repairHistoryEq.total_acres || 0).toFixed(1)} ac</b></div>
              <div>Op. Wages: <b>{formatINR(repairHistoryEq.operator_wages)}</b></div>
            </div>

            {repairHistoryEq.job_history?.length > 0 && (
              <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 space-y-1.5">
                <div className="font-bold text-forest-900">Earning &amp; Job History ({repairHistoryEq.job_history.length})</div>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {repairHistoryEq.job_history.map((jh: any) => (
                  <div key={jh.id} className="p-2 rounded-lg bg-white border border-forest-100 flex justify-between items-center text-[11px]">
                    <div>
                      <b className="font-mono text-forest-800">{jh.job_code}</b> · {jh.farmer_name} · Op: {jh.operator_name}
                      <div className="text-[10px] text-charcoal-500">{jh.scheduled_time} · {jh.actual_hours} hrs · {jh.area_covered_acres} ac</div>
                    </div>
                    <div className="font-bold text-forest-900">{formatINR(jh.invoice_total)}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1.5">
              <div className="font-bold text-red-900">Breakdowns &amp; Operator Issue Reports ({repairHistoryEq.repair_history?.breakdowns?.length || 0})</div>
              {(repairHistoryEq.repair_history?.breakdowns?.length || 0) === 0 ? (
                <div className="text-[11px] text-charcoal-500">No breakdowns recorded for this machine.</div>
              ) : (
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                repairHistoryEq.repair_history.breakdowns.map((b: any) => (
                  <div key={b.id} className="p-2 rounded-lg bg-white border border-red-100 text-[11px]">
                    <div className="flex justify-between">
                      <b>{b.breakdown_code} · {b.severity}</b>
                      <StatusBadge status={b.status} />
                    </div>
                    <div className="text-charcoal-700 mt-0.5">{b.description}</div>
                    <div className="text-[10px] text-charcoal-500 mt-0.5">
                      Reported: {formatDateTime(b.reported_at)} · Mechanic: {b.mechanic_name || "Unassigned"} · Cost: {formatINR(b.repair_cost)}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3 rounded-xl bg-cream-50 border border-cream-200 space-y-1.5">
              <div className="font-bold text-forest-900">Scheduled Service &amp; Repair History ({repairHistoryEq.repair_history?.services?.length || 0})</div>
              {(repairHistoryEq.repair_history?.services?.length || 0) === 0 ? (
                <div className="text-[11px] text-charcoal-500">No service records yet.</div>
              ) : (
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                repairHistoryEq.repair_history.services.map((s: any) => (
                  <div key={s.id} className="p-2 rounded-lg bg-white border border-cream-200 text-[11px]">
                    <div className="flex justify-between font-bold">
                      <span>{s.service_type}</span>
                      <span className="text-forest-800">{formatINR(s.total_cost)}</span>
                    </div>
                    <div className="text-[10px] text-charcoal-500 mt-0.5">
                      Date: {s.service_date} · Engine Hrs: {s.engine_hours_at_service} · Next Due: {s.next_due_hours} hrs · Mechanic: {s.mechanic_name || "In-house"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Assign Substitute Operator Modal */}
      <Modal
        open={!!subAssignModal}
        onClose={() => setSubAssignModal(null)}
        title={`Assign Substitute Operator — ${subAssignModal?.job_code || ""}`}
      >
        {subAssignModal && (
          <form onSubmit={submitAssignSubstitute} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1 text-amber-950">
              <div>Outgoing Operator: <b>{subAssignModal.operator_name}</b> · Machine: <b>{subAssignModal.asset_code}</b></div>
              <div>Farmer / Field: <b>{subAssignModal.farmer_name}</b> · {subAssignModal.village_name} ({subAssignModal.field_name})</div>
              {String(subAssignModal.notes || "").includes("[SUBSTITUTE_REQUESTED:") && (
                <div className="text-red-700 font-semibold">
                  Request: {String(subAssignModal.notes || "").match(/\[SUBSTITUTE_REQUESTED:\s*([^\]]+)\]/)?.[1]}
                </div>
              )}
            </div>
            <div>
              <label className="dharti-label">Select Substitute Operator</label>
              <select
                className="dharti-input"
                required
                value={subAssignForm.substitute_operator_id}
                onChange={(e) => setSubAssignForm({ ...subAssignForm, substitute_operator_id: e.target.value })}
              >
                <option value="">-- Choose Replacement Operator --</option>
                {operators
                  .filter((op) => op.id !== subAssignModal.operator_id)
                  .map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.operator_code} — {op.name} ({op.status})
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="dharti-label">Outgoing Partial Hours (Wage Split)</label>
                <input
                  className="dharti-input"
                  type="number"
                  step="0.25"
                  min="0"
                  max="24"
                  value={subAssignForm.hours_worked_outgoing}
                  onChange={(e) => setSubAssignForm({ ...subAssignForm, hours_worked_outgoing: e.target.value })}
                />
              </div>
              <div>
                <label className="dharti-label">Handover Hour Meter</label>
                <input
                  className="dharti-input"
                  type="number"
                  step="0.1"
                  value={subAssignForm.current_meter}
                  onChange={(e) => setSubAssignForm({ ...subAssignForm, current_meter: e.target.value })}
                  placeholder="Optional"
                />
              </div>
            </div>
            <div>
              <label className="dharti-label">Mark Outgoing Operator As</label>
              <select
                className="dharti-input"
                value={subAssignForm.mark_outgoing_status}
                onChange={(e) => setSubAssignForm({ ...subAssignForm, mark_outgoing_status: e.target.value as "ON_LEAVE" | "AVAILABLE" })}
              >
                <option value="ON_LEAVE">ON_LEAVE (Emergency / Unavailable)</option>
                <option value="AVAILABLE">AVAILABLE (Reassignable later)</option>
              </select>
            </div>
            <div>
              <label className="dharti-label">Handover Notes for Substitute</label>
              <textarea
                className="dharti-input"
                rows={2}
                value={subAssignForm.handover_notes}
                onChange={(e) => setSubAssignForm({ ...subAssignForm, handover_notes: e.target.value })}
                placeholder="Instructions for completing the remaining field..."
              />
            </div>
            <button type="submit" className="dharti-btn-primary w-full py-2.5">
              ⇄ Confirm Handover &amp; Notify All Roles
            </button>
          </form>
        )}
      </Modal>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </PortalShell>
  );
}
