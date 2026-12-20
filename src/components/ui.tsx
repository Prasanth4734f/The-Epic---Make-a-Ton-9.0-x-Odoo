"use client";

import React, { useEffect, useRef } from "react";
import { X, Sprout } from "lucide-react";
import { statusColor } from "@/lib/constants";

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusColor(status)}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = "forest",
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: "forest" | "lime" | "earth" | "red";
}) {
  const accentMap = {
    forest: "bg-forest-800 text-limeaccent-300",
    lime: "bg-limeaccent-400 text-forest-950",
    earth: "bg-earth-500 text-white",
    red: "bg-red-600 text-white",
  };
  return (
    <div className="dharti-card-hover p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-charcoal-500 leading-tight">{label}</span>
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${accentMap[accent]}`}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <div>
        <div className="text-2xl sm:text-[26px] font-display font-bold text-charcoal-900 tracking-tight leading-none">{value}</div>
        {sublabel && <div className="text-xs text-charcoal-500 mt-1.5">{sublabel}</div>}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-cream-300 bg-cream-50/70 p-8 sm:p-10 text-center flex flex-col items-center justify-center">
      <div className="w-12 h-12 rounded-2xl bg-forest-50 text-forest-700 flex items-center justify-center mb-3 border border-forest-100">
        <Sprout className="w-6 h-6" />
      </div>
      <h3 className="text-sm font-bold text-charcoal-800">{title}</h3>
      <p className="text-xs text-charcoal-500 max-w-sm mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = "max-w-xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest-950/50 backdrop-blur-[2px] p-4">
      <div className={`bg-white rounded-2xl shadow-2xl border border-cream-300 w-full ${maxWidth} max-h-[90vh] flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200 bg-cream-50">
          <h3 className="font-display font-bold text-base text-forest-900">{title}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-cream-200 text-charcoal-600 transition">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Toast({
  message,
  type = "success",
  onClose,
  duration = 1800,
}: {
  message: string | null;
  type?: "success" | "error";
  onClose: () => void;
  duration?: number;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => onCloseRef.current(), duration);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [message, duration]);

  if (!message) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[60] max-w-sm" role="status" aria-live="polite">
      <div className={`rounded-xl px-4 py-3 shadow-xl border flex items-center gap-3 text-sm font-medium ${
        type === "success"
          ? "bg-forest-900 text-limeaccent-200 border-forest-700"
          : "bg-red-700 text-white border-red-800"
      }`}>
        <span className="flex-1">{message}</span>
        <button type="button" onClick={onClose} aria-label="Dismiss notification" className="opacity-70 hover:opacity-100"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
}

export function DhartiLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="w-9 h-9 rounded-xl bg-limeaccent-400 text-forest-950 flex items-center justify-center shadow-lime-3d shrink-0">
        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22V12" />
          <path d="M12 12C12 7 7.5 4 3 4c0 5 3 8 9 8Z" fill="currentColor" fillOpacity="0.25" />
          <path d="M12 12c0-5 4.5-8 9-8 0 5-3 8-9 8Z" fill="currentColor" fillOpacity="0.25" />
          <path d="M5 22h14" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-none">
          <div className="font-display font-extrabold text-lg tracking-tight text-white">DHARTI</div>
          <div className="text-[10px] font-medium text-limeaccent-300/90 tracking-wider uppercase mt-0.5">Agri Rentals · Indore</div>
        </div>
      )}
    </div>
  );
}

export function IsometricAgriHero() {
  return (
    <svg viewBox="0 0 420 260" className="w-full max-w-md drop-shadow-2xl select-none" aria-hidden="true">
      {/* Isometric ground layers */}
      <polygon points="210,40 390,130 210,220 30,130" fill="#1D5637" stroke="#499068" strokeWidth="1.5" />
      <polygon points="30,130 210,220 210,238 30,148" fill="#143624" />
      <polygon points="390,130 210,220 210,238 390,148" fill="#0F291B" />
      {/* Furrow lines */}
      <g stroke="#286F48" strokeWidth="2" opacity="0.8">
        <line x1="90" y1="100" x2="270" y2="190" />
        <line x1="120" y1="85" x2="300" y2="175" />
        <line x1="150" y1="70" x2="330" y2="160" />
        <line x1="180" y1="55" x2="360" y2="145" />
        <line x1="60" y1="115" x2="240" y2="205" />
      </g>
      {/* Highlighted farm plot */}
      <polygon points="210,80 315,132 230,175 125,123" fill="#A3E635" fillOpacity="0.22" stroke="#A3E635" strokeWidth="2" />
      {/* Stylized 3D tractor block */}
      <g transform="translate(175, 92)">
        <polygon points="0,24 40,4 72,20 32,40" fill="#A3E635" />
        <polygon points="0,24 32,40 32,58 0,42" fill="#84CC16" />
        <polygon points="32,40 72,20 72,38 32,58" fill="#65A30D" />
        {/* Cabin */}
        <polygon points="10,16 32,5 48,13 26,24" fill="#F7FEE7" />
        <polygon points="10,16 26,24 26,38 10,30" fill="#D9F99D" />
        <polygon points="26,24 48,13 48,27 26,38" fill="#BEF264" />
        {/* Wheels */}
        <ellipse cx="14" cy="46" rx="10" ry="12" fill="#171E19" stroke="#37433A" strokeWidth="2" />
        <ellipse cx="14" cy="46" rx="4" ry="5" fill="#A3E635" />
        <ellipse cx="54" cy="40" rx="7" ry="8" fill="#171E19" stroke="#37433A" strokeWidth="2" />
        <ellipse cx="54" cy="40" rx="2.5" ry="3" fill="#A3E635" />
      </g>
      {/* Floating data nodes */}
      <g transform="translate(65, 58)">
        <rect width="78" height="34" rx="10" fill="#0F291B" stroke="#A3E635" strokeWidth="1.2" />
        <text x="12" y="15" fill="#BEF264" fontSize="8" fontWeight="700">FLEET READY</text>
        <text x="12" y="27" fill="#FFFFFF" fontSize="10" fontWeight="700">17 Machines</text>
      </g>
      <g transform="translate(278, 52)">
        <rect width="84" height="34" rx="10" fill="#0F291B" stroke="#D48A4B" strokeWidth="1.2" />
        <text x="12" y="15" fill="#E8CAA5" fontSize="8" fontWeight="700">COVERAGE</text>
        <text x="12" y="27" fill="#FFFFFF" fontSize="10" fontWeight="700">40 Villages</text>
      </g>
      <g transform="translate(262, 168)">
        <rect width="92" height="34" rx="10" fill="#F7F8F3" stroke="#143624" strokeWidth="1.2" />
        <text x="12" y="15" fill="#286F48" fontSize="8" fontWeight="700">AGRI BILLING</text>
        <text x="12" y="27" fill="#171E19" fontSize="10" fontWeight="700">GST ₹0 Exempt</text>
      </g>
    </svg>
  );
}
