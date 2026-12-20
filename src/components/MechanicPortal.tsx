"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, Bell, CalendarDays, CheckCircle2, History, MessageSquare, Send, Tractor, Wrench,
} from "lucide-react";
import { PortalShell, type NavItem } from "./PortalShell";
import { EmptyState, Modal, StatCard, StatusBadge, Toast } from "./ui";
import { EQUIPMENT_IMAGES, POSSIBLE_REPAIR_TYPES, formatDateTime, formatINR } from "@/lib/constants";
import type { Lang } from "@/lib/i18n";

interface UserInfo {
  userId: number;
  name: string;
  email: string;
  role: string;
  mechanicId?: number | null;
}

const MECH_NAV: NavItem[] = [
  { id: "service", label: "Service Alerts & Block", icon: CalendarDays },
  { id: "breakdowns", label: "Breakdowns & Repairs", icon: Wrench },
  { id: "fleet", label: "Fleet & Repair History", icon: Tractor },
  { id: "chat", label: "Manager Chat", icon: MessageSquare },
  { id: "notifications", label: "Alerts", icon: Bell },
];

export function MechanicPortal({ user }: { user: UserInfo }) {
  const [activeTab, setActiveTab] = useState("service");
  const [lang, setLang] = useState<Lang>("en");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [equipment, setEquipment] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [maint, setMaint] = useState<{ breakdowns: any[]; records: any[]; serviceAlerts: any[]; spareParts: any[] }>({
    breakdowns: [], records: [], serviceAlerts: [], spareParts: [],
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [serviceBlocks, setServiceBlocks] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [notifications, setNotifications] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState("");

  const [schedForm, setSchedForm] = useState({
    equipment_id: "",
    service_date: new Date().toISOString().slice(0, 10),
    service_type: POSSIBLE_REPAIR_TYPES[13] as string,
    notes: "",
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [completeBlockModal, setCompleteBlockModal] = useState<any>(null);
  const [completeBlockForm, setCompleteBlockForm] = useState({ parts_cost: "0", labor_cost: "0", notes: "" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [bdModal, setBdModal] = useState<any>(null);
  const [bdForm, setBdForm] = useState({ status: "REPAIRING", downtime_hours: "2", repair_cost: "0", part_id: "", part_qty: "1" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [historyEq, setHistoryEq] = useState<any>(null);

  const loadAll = useCallback(async () => {
    const [eRes, mRes, sbRes, nRes, cRes] = await Promise.all([
      fetch("/api/equipment"),
      fetch("/api/maintenance"),
      fetch("/api/mechanic/service-block"),
      fetch("/api/notifications"),
      fetch("/api/chat?thread=MANAGER_MECHANIC"),
    ]);
    if (eRes.ok) {
      const ed = await eRes.json();
      setEquipment(ed.equipment || []);
      if (!schedForm.equipment_id && ed.equipment?.[0]) {
        setSchedForm((p) => ({ ...p, equipment_id: String(ed.equipment[0].id) }));
      }
    }
    if (mRes.ok) setMaint(await mRes.json());
    if (sbRes.ok) setServiceBlocks((await sbRes.json()).serviceBlocks || []);
    if (nRes.ok) setNotifications((await nRes.json()).notifications || []);
    if (cRes.ok) setChatMessages((await cRes.json()).messages || []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ thread_type: "MANAGER_MECHANIC", message: chatInput.trim() }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setChatInput("");
      loadAll();
    } else {
      setToast({ msg: d.error || "Failed to send message", type: "error" });
    }
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeTab !== "chat") return;
    const t = setInterval(() => {
      fetch("/api/chat?thread=MANAGER_MECHANIC")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.messages) setChatMessages(d.messages);
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [activeTab]);

  const scheduleServiceBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/mechanic/service-block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SCHEDULE", ...schedForm }),
    });
    const d = await res.json();
    if (res.ok) {
      setSchedForm((p) => ({ ...p, notes: "" }));
      setToast({
        msg: `Service scheduled for ${schedForm.service_date}! Cancelled ${d.result?.cancelledCount || 0} farmer booking(s) for that day & notified Manager.`,
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Failed to schedule service", type: "error" });
  };

  const checkInService = async (blockId: number) => {
    const res = await fetch("/api/mechanic/service-block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CHECK_IN", block_id: blockId }),
    });
    const d = await res.json();
    if (res.ok) {
      setToast({ msg: "Checked in! Equipment is now marked UNDER MAINTENANCE across the portal.", type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Check-in failed", type: "error" });
  };

  const submitCompleteBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeBlockModal) return;
    const res = await fetch("/api/mechanic/service-block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "COMPLETE",
        block_id: completeBlockModal.id,
        parts_cost: Number(completeBlockForm.parts_cost || 0),
        labor_cost: Number(completeBlockForm.labor_cost || 0),
        notes: completeBlockForm.notes,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setCompleteBlockModal(null);
      setToast({ msg: "Service completed! Manager notified to release equipment back to AVAILABLE.", type: "success" });
      loadAll();
    } else setToast({ msg: d.error || "Completion failed", type: "error" });
  };

  const submitBdUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bdModal) return;
    const res = await fetch(`/api/maintenance/breakdown/${bdModal.id}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mechanic_id: user.mechanicId || null,
        status: bdForm.status,
        downtime_hours: Number(bdForm.downtime_hours || 0),
        repair_cost: Number(bdForm.repair_cost || 0),
        part_id: bdForm.part_id || null,
        part_qty: Number(bdForm.part_qty || 1),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setBdModal(null);
      setToast({
        msg: bdForm.status === "RESOLVED"
          ? "Repair marked done! Manager notified to release equipment in portal."
          : `Breakdown ${bdModal.breakdown_code} updated to ${bdForm.status}.`,
        type: "success",
      });
      loadAll();
    } else setToast({ msg: d.error || "Update failed", type: "error" });
  };

  const openBreakdowns = (maint.breakdowns || []).filter((b) => b.status !== "RESOLVED");
  const dueAlerts = (maint.serviceAlerts || []).filter((s) => s.service_status !== "OK");

  return (
    <PortalShell
      roleTitle="Equipment Mechanic"
      roleSubtitle="Service Scheduling, Breakdowns & Maintenance"
      userName={user.name}
      userEmail={user.email}
      navItems={MECH_NAV.map((n) => ({
        ...n,
        badge: n.id === "service" ? dueAlerts.length : n.id === "breakdowns" ? openBreakdowns.length : undefined,
      }))}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      lang={lang}
      onToggleLang={() => setLang((l) => (l === "en" ? "hi" : "en"))}
    >
      {/* SERVICE ALERTS & BLOCK */}
      {activeTab === "service" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Service Due / Overdue" value={dueAlerts.length} icon={AlertTriangle} accent={dueAlerts.length ? "red" : "forest"} />
            <StatCard label="Open Breakdowns" value={openBreakdowns.length} icon={Wrench} accent={openBreakdowns.length ? "red" : "forest"} />
            <StatCard label="Scheduled Service Blocks" value={serviceBlocks.filter((s) => s.status !== "COMPLETED").length} icon={CalendarDays} accent="earth" />
            <StatCard label="Under Maintenance" value={equipment.filter((e) => e.status === "MAINTENANCE" || e.status === "BREAKDOWN").length} icon={Tractor} accent="lime" />
          </div>

          {dueAlerts.length > 0 && (
            <div className="dharti-card p-5 space-y-2 border-amber-300 bg-amber-50/50">
              <div className="font-display font-bold text-sm text-amber-950">Service Alerts ({dueAlerts.length})</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {dueAlerts.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-white border border-amber-200 flex justify-between items-center gap-2">
                    <div>
                      <div className="font-bold text-forest-900">{s.asset_code} — {s.name}</div>
                      <div className="text-charcoal-600">{Number(s.hours_since_service || 0).toFixed(1)} / {s.service_interval_hours} hrs</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={s.service_status} />
                      <button
                        onClick={() => setSchedForm({ ...schedForm, equipment_id: String(s.id) })}
                        className="dharti-btn-primary text-[11px] py-1 px-2.5"
                      >
                        Block Date
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form onSubmit={scheduleServiceBlock} className="dharti-card p-5 space-y-3 h-fit">
              <h3 className="font-display font-bold text-base text-forest-900">Schedule Service &amp; Block Vehicle Date</h3>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
                Choosing a date cancels any farmer bookings for this vehicle on that day and notifies the Manager &amp; Farmers.
              </div>
              <div>
                <label className="dharti-label">Vehicle / Equipment</label>
                <select className="dharti-input" required value={schedForm.equipment_id} onChange={(e) => setSchedForm({ ...schedForm, equipment_id: e.target.value })}>
                  {equipment.map((e) => (
                    <option key={e.id} value={e.id}>{e.asset_code} — {e.name} ({e.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="dharti-label">Service Date (Blocks Bookings)</label>
                <input className="dharti-input" type="date" required value={schedForm.service_date} onChange={(e) => setSchedForm({ ...schedForm, service_date: e.target.value })} />
              </div>
              <div>
                <label className="dharti-label">Service / Repair Type</label>
                <select className="dharti-input" required value={schedForm.service_type} onChange={(e) => setSchedForm({ ...schedForm, service_type: e.target.value })}>
                  {POSSIBLE_REPAIR_TYPES.map((rt) => <option key={rt} value={rt}>{rt}</option>)}
                </select>
              </div>
              <div>
                <label className="dharti-label">Notes (Optional)</label>
                <input className="dharti-input" value={schedForm.notes} onChange={(e) => setSchedForm({ ...schedForm, notes: e.target.value })} placeholder="Engine oil + filter check..." />
              </div>
              <button type="submit" className="dharti-btn-lime w-full py-3">Schedule &amp; Block Vehicle for Date</button>
            </form>

            <div className="dharti-card p-5 lg:col-span-2 space-y-3">
              <h3 className="font-display font-bold text-sm text-forest-900">Service Blocks &amp; Check-In ({serviceBlocks.length})</h3>
              {serviceBlocks.length === 0 ? (
                <EmptyState title="No scheduled service blocks" description="Select a vehicle and date on the left to block it for service." />
              ) : (
                <div className="space-y-2.5 text-xs">
                  {serviceBlocks.map((sb) => (
                    <div key={sb.id} className="p-3.5 rounded-xl bg-cream-50 border border-cream-200 flex flex-wrap justify-between items-center gap-3">
                      <div>
                        <div className="font-bold text-forest-900">{sb.asset_code} — {sb.equipment_name}</div>
                        <div className="text-charcoal-600 mt-0.5">
                          Date: <b>{sb.service_date}</b> · {sb.service_type} · Portal Status: <StatusBadge status={sb.equipment_status} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={sb.status} />
                        {sb.status === "SCHEDULED" && (
                          <button onClick={() => checkInService(sb.id)} className="dharti-btn-primary text-xs py-1.5 px-3">
                            Check In (Set Under Maintenance)
                          </button>
                        )}
                        {sb.status === "CHECKED_IN" && (
                          <button
                            onClick={() => {
                              setCompleteBlockModal(sb);
                              setCompleteBlockForm({ parts_cost: "0", labor_cost: "0", notes: "" });
                            }}
                            className="dharti-btn-lime text-xs py-1.5 px-3"
                          >
                            ✓ Mark Service Done (Notify Manager)
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BREAKDOWNS & REPAIRS */}
      {activeTab === "breakdowns" && (
        <div className="dharti-card p-5 space-y-3">
          <h3 className="font-display font-bold text-base text-forest-900">Operator Breakdown Reports &amp; Repairs ({maint.breakdowns?.length || 0})</h3>
          {(maint.breakdowns?.length || 0) === 0 ? (
            <EmptyState title="No breakdown reports" description="When an operator reports an equipment breakdown, it appears here immediately." />
          ) : (
            <div className="space-y-2.5 text-xs">
              {maint.breakdowns.map((b) => (
                <div key={b.id} className="p-4 rounded-xl bg-cream-50 border border-cream-200 flex flex-wrap justify-between items-center gap-3">
                  <div>
                    <div className="font-bold text-sm text-forest-900">{b.breakdown_code} · {b.asset_code} ({b.equipment_name})</div>
                    <div className="text-charcoal-700 mt-0.5">{b.description}</div>
                    <div className="text-[11px] text-charcoal-500 mt-0.5">
                      Reported by: {b.reported_by_name || "Operator"} · {formatDateTime(b.reported_at)} · Cost: {formatINR(b.repair_cost)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={b.severity} />
                    <StatusBadge status={b.status} />
                    {b.status !== "RESOLVED" && (
                      <button
                        onClick={() => {
                          setBdModal(b);
                          setBdForm({
                            status: b.status === "OPEN" ? "REPAIRING" : "RESOLVED",
                            downtime_hours: String(b.downtime_hours || 2),
                            repair_cost: String(b.repair_cost || 0),
                            part_id: "",
                            part_qty: "1",
                          });
                        }}
                        className="dharti-btn-primary text-xs py-1.5 px-3"
                      >
                        Update Progress
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MANAGER CHAT */}
      {activeTab === "chat" && (
        <div className="dharti-card flex flex-col h-[520px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-cream-200 bg-forest-50 flex justify-between items-center">
            <div>
              <h3 className="font-display font-bold text-sm text-forest-900">Manager ↔ Mechanic Chat</h3>
              <p className="text-[11px] text-charcoal-500">Discuss repair costs, spare parts availability, and release approvals.</p>
            </div>
            <button type="button" onClick={loadAll} className="dharti-btn-secondary text-xs py-1 px-2.5">Refresh</button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-cream-50/40">
            {chatMessages.length === 0 ? (
              <EmptyState title="No messages yet" description="Start a conversation with the Manager about repairs, spare parts, or service blocks." />
            ) : (
              chatMessages.map((m) => {
                const mine = m.sender_id === user.userId || m.sender_role === "MECHANIC";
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
          <form onSubmit={sendChatMessage} className="p-3 border-t border-cream-200 bg-white flex gap-2">
            <input
              className="dharti-input flex-1 text-xs"
              placeholder="Write a reply to the Manager about repair cost or parts..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="dharti-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      )}

      {/* FLEET & REPAIR HISTORY */}
      {activeTab === "fleet" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {equipment.map((eq) => (
            <div key={eq.id} className="dharti-card overflow-hidden text-xs">
              <img src={EQUIPMENT_IMAGES[eq.category_code] || "/images/tractor.jpg"} alt={eq.name} className="w-full h-24 object-cover" />
              <div className="p-3 space-y-2">
                <div className="flex justify-between items-start gap-1">
                  <div>
                    <div className="font-mono font-bold text-forest-800">{eq.asset_code}</div>
                    <div className="font-semibold truncate">{eq.name}</div>
                  </div>
                  <StatusBadge status={eq.status} />
                </div>
                <div className="text-[11px] text-charcoal-500">
                  {eq.engine_hours} hrs · Svc: <StatusBadge status={eq.service_status} />
                </div>
                <button
                  onClick={() => setHistoryEq(eq)}
                  className="w-full rounded-lg border border-forest-200 bg-forest-50 hover:bg-forest-100 text-forest-900 font-bold py-1.5 text-[11px]"
                >
                  <History className="w-3 h-3 inline mr-1" /> Repair History ({(eq.repair_history?.breakdowns?.length || 0) + (eq.repair_history?.services?.length || 0)})
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* NOTIFICATIONS */}
      {activeTab === "notifications" && (
        <div className="dharti-card p-5 space-y-2 text-xs">
          {notifications.length === 0 ? <EmptyState title="No alerts yet" description="Breakdowns and service alerts appear here." /> : notifications.map((n) => (
            <div key={n.id} className="p-3 rounded-xl bg-cream-50 border border-cream-200">
              <div className="flex justify-between"><b>{n.title}</b><span className="text-[10px] text-charcoal-500">{formatDateTime(n.created_at)}</span></div>
              <div className="text-charcoal-600 mt-1">{n.message}</div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!completeBlockModal} onClose={() => setCompleteBlockModal(null)} title={`Complete Service — ${completeBlockModal?.asset_code || ""}`}>
        <form onSubmit={submitCompleteBlock} className="space-y-3">
          <div className="p-2.5 rounded-xl bg-forest-50 border border-forest-100 text-xs">
            After completion, Manager will be notified to release <b>{completeBlockModal?.asset_code}</b> back to AVAILABLE.
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Parts Cost (₹)</label><input className="dharti-input" type="number" min="0" value={completeBlockForm.parts_cost} onChange={(e) => setCompleteBlockForm({ ...completeBlockForm, parts_cost: e.target.value })} /></div>
            <div><label className="dharti-label">Labor Cost (₹)</label><input className="dharti-input" type="number" min="0" value={completeBlockForm.labor_cost} onChange={(e) => setCompleteBlockForm({ ...completeBlockForm, labor_cost: e.target.value })} /></div>
          </div>
          <div><label className="dharti-label">Service Notes</label><textarea className="dharti-input" rows={2} value={completeBlockForm.notes} onChange={(e) => setCompleteBlockForm({ ...completeBlockForm, notes: e.target.value })} placeholder="Oil changed, belts inspected..." /></div>
          <button type="submit" className="dharti-btn-lime w-full py-3"><CheckCircle2 className="w-4 h-4 inline mr-1" /> Complete Service &amp; Notify Manager</button>
        </form>
      </Modal>

      <Modal open={!!bdModal} onClose={() => setBdModal(null)} title={`Update Repair — ${bdModal?.breakdown_code || ""}`}>
        <form onSubmit={submitBdUpdate} className="space-y-3">
          <div>
            <label className="dharti-label">Repair Progress</label>
            <select className="dharti-input" value={bdForm.status} onChange={(e) => setBdForm({ ...bdForm, status: e.target.value })}>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="REPAIRING">REPAIRING (In Progress)</option>
              <option value="RESOLVED">DONE (Notify Manager to Release)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="dharti-label">Spare Part Used</label><select className="dharti-input" value={bdForm.part_id} onChange={(e) => setBdForm({ ...bdForm, part_id: e.target.value })}>
              <option value="">None</option>
              {(maint.spareParts || []).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock_qty} left)</option>)}
            </select></div>
            <div><label className="dharti-label">Repair Cost (₹)</label><input className="dharti-input" type="number" min="0" value={bdForm.repair_cost} onChange={(e) => setBdForm({ ...bdForm, repair_cost: e.target.value })} /></div>
          </div>
          <div><label className="dharti-label">Downtime Hours</label><input className="dharti-input" type="number" step="0.5" value={bdForm.downtime_hours} onChange={(e) => setBdForm({ ...bdForm, downtime_hours: e.target.value })} /></div>
          <button type="submit" className="dharti-btn-primary w-full py-3">Save Repair Update</button>
        </form>
      </Modal>

      <Modal open={!!historyEq} onClose={() => setHistoryEq(null)} title={`Repair History — ${historyEq?.asset_code || ""}`}>
        {historyEq && (
          <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto">
            <div className="p-3 rounded-xl bg-forest-50 border border-forest-100 font-bold">
              {historyEq.name} ({historyEq.asset_code}) · {historyEq.engine_hours} hrs
            </div>
            {(historyEq.repair_history?.breakdowns || []).map((b: { id: number; breakdown_code: string; description: string; status: string; repair_cost: number }) => (
              <div key={b.id} className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                <b>{b.breakdown_code}</b>: {b.description} (<StatusBadge status={b.status} /> · {formatINR(b.repair_cost)})
              </div>
            ))}
            {(historyEq.repair_history?.services || []).map((s: { id: number; service_type: string; service_date: string; total_cost: number }) => (
              <div key={s.id} className="p-2.5 rounded-lg bg-cream-50 border border-cream-200">
                <b>{s.service_type}</b> · {s.service_date} · {formatINR(s.total_cost)}
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </PortalShell>
  );
}
