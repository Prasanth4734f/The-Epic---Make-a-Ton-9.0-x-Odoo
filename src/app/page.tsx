"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RotateCcw,
  ShieldCheck,
  Sprout,
  Tractor,
  Users,
  Wrench,
} from "lucide-react";
import { DhartiLogo, Toast } from "@/components/ui";
import type { LoginScenePhase } from "@/components/TractorLoginScene";

const TractorLoginScene = dynamic(() => import("@/components/TractorLoginScene"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-[#040b09]" />,
});

interface Village {
  id: number;
  name: string;
}

const ROLE_QUICK_ACCOUNTS = [
  { role: "Owner", email: "owner@dharti.in", desc: "Analytics & Finance", icon: ShieldCheck, badge: "bg-forest-900 text-limeaccent-300" },
  { role: "Manager", email: "manager@dharti.in", desc: "Queue & Dispatch", icon: Briefcase, badge: "bg-emerald-700 text-white" },
  { role: "Operator", email: "operator1@dharti.in", desc: "10 Operators", icon: Tractor, badge: "bg-amber-600 text-white" },
  { role: "Mechanic", email: "mechanic1@dharti.in", desc: "Repairs & Service", icon: Wrench, badge: "bg-red-700 text-white" },
  { role: "Farmer", email: "farmer@dharti.in", desc: "Book & Verify", icon: Sprout, badge: "bg-limeaccent-400 text-forest-950" },
];

const OPERATOR_ACCOUNTS = [
  { code: "OP-01", name: "Ramesh Yadav", email: "operator1@dharti.in", phone: "9826000011" },
  { code: "OP-02", name: "Mahesh Chouhan", email: "operator2@dharti.in", phone: "9826000012" },
  { code: "OP-03", name: "Dinesh Patel", email: "operator3@dharti.in", phone: "9826000013" },
  { code: "OP-04", name: "Mukesh Parmar", email: "operator4@dharti.in", phone: "9826000014" },
  { code: "OP-05", name: "Vikram Singh", email: "operator5@dharti.in", phone: "9826000015" },
  { code: "OP-06", name: "Anil Solanki", email: "operator6@dharti.in", phone: "9826000016" },
  { code: "OP-07", name: "Prakash Rathore", email: "operator7@dharti.in", phone: "9826000017" },
  { code: "OP-08", name: "Gopal Malviya", email: "operator8@dharti.in", phone: "9826000018" },
  { code: "OP-09", name: "Santosh Jat", email: "operator9@dharti.in", phone: "9826000019" },
  { code: "OP-10", name: "Harish Verma", email: "operator10@dharti.in", phone: "9826000020" },
];

function isValidIdentifier(raw: string): boolean {
  const v = raw.trim();
  if (!v) return false;
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const codeRe = /^(FRM|OP)-\d+$/i;
  const digits = v.replace(/\D/g, "");
  return emailRe.test(v) || codeRe.test(v) || (digits.length >= 10 && digits.length <= 13);
}

export default function HomePage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [phase, setPhase] = useState<LoginScenePhase>("entering");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [selectedOpEmail, setSelectedOpEmail] = useState("operator1@dharti.in");
  const [showOpDropdown, setShowOpDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingRole, setPendingRole] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [villages, setVillages] = useState<Village[]>([]);

  // Registration state
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regVillageId, setRegVillageId] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [regLang, setRegLang] = useState<"hi" | "en">("en");

  const identifierRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const routeByRole = useCallback(
    (role: string) => {
      if (role === "OWNER") router.push("/owner");
      else if (role === "MANAGER") router.push("/manager");
      else if (role === "OPERATOR") router.push("/operator");
      else if (role === "MECHANIC") router.push("/mechanic");
      else router.push("/farmer");
    },
    [router]
  );

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user?.role) {
          routeByRole(d.user.role);
        }
      })
      .catch(() => {});

    fetch("/api/meta")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.villages) {
          setVillages(d.villages);
          if (d.villages[0]) setRegVillageId(String(d.villages[0].id));
        }
      })
      .catch(() => {});
  }, [routeByRole]);

  // Focus input smoothly when headlights unlock each stage
  const handleParked = useCallback(() => {
    setPhase((prev) => (prev === "entering" ? "stage1" : prev));
    setTimeout(() => {
      if (mode === "login") identifierRef.current?.focus();
    }, 320);
  }, [mode]);

  const handleExitComplete = useCallback(() => {
    if (pendingRole) {
      routeByRole(pendingRole);
    }
  }, [pendingRole, routeByRole]);

  const advanceToStage2 = () => {
    if (!isValidIdentifier(identifier)) {
      setToast({ msg: "Enter a valid Email or 10-digit Mobile number", type: "error" });
      identifierRef.current?.focus();
      return;
    }
    setPhase("stage2");
    setTimeout(() => passwordRef.current?.focus(), 380);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase === "entering") {
      setPhase("stage1");
      setTimeout(() => identifierRef.current?.focus(), 180);
      return;
    }
    if (phase === "stage1") {
      advanceToStage2();
      return;
    }
    if (phase === "driving_out") return;

    // Stage 2: Authenticate & trigger Stage 3 drive-out!
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ msg: data.error || "Login failed", type: "error" });
        setLoading(false);
        return;
      }
      setToast({ msg: `Engine revving — Welcome, ${data.user.name}!`, type: "success" });
      setPendingRole(data.user.role);
      setPhase("driving_out");
    } catch {
      setToast({ msg: "Network error. Please retry.", type: "error" });
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register-farmer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: regName,
          phone: regPhone,
          email: regEmail,
          password: regPassword,
          village_id: Number(regVillageId),
          address: regAddress,
          preferred_language: regLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ msg: data.error || "Registration failed", type: "error" });
        setLoading(false);
        return;
      }
      setToast({ msg: `Registered! Farmer ID: ${data.user.farmerCode}`, type: "success" });
      setPendingRole("FARMER");
      setPhase("driving_out");
    } catch {
      setToast({ msg: "Network error. Please retry.", type: "error" });
      setLoading(false);
    }
  };

  const leftLightOn = phase === "stage1" || phase === "stage2" || phase === "driving_out";
  const rightLightOn = phase === "stage2" || phase === "driving_out";
  const cardIlluminated = leftLightOn;
  const identifierUnlocked = phase !== "entering";

  const stageLabel =
    phase === "entering"
      ? "Tractor Entering"
      : phase === "stage1"
        ? "Stage 1 · Left Beam"
        : phase === "stage2"
          ? "Stage 2 · Dual Beams"
          : "Launching Workspace";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#040b09] text-white">
      {/* Live Photorealistic 3D Tractor Scene */}
      <TractorLoginScene
        phase={phase}
        onParked={handleParked}
        onExitComplete={handleExitComplete}
      />

      {/* Light vignette that keeps the 3D tractor bright & crisp while framing the dark card */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#030907]/15 via-transparent to-[#030907]/62" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#030907]/55 via-transparent to-[#030907]/45" />

      {/* Headlight beam spill lighting the right-side login card */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: leftLightOn ? (rightLightOn ? 0.92 : 0.56) : 0,
          background: rightLightOn
            ? "radial-gradient(ellipse 46% 52% at 68% 54%, rgba(255,244,196,0.22) 0%, rgba(182,238,118,0.12) 45%, rgba(0,0,0,0) 78%)"
            : "radial-gradient(ellipse 38% 44% at 62% 54%, rgba(255,235,168,0.20) 0%, rgba(0,0,0,0) 72%)",
        }}
      />

      {/* Stage 3 Drive-Out Dashboard Warp Fade */}
      <AnimatePresence>
        {phase === "driving_out" && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.25, duration: 0.55 }}
            className="pointer-events-none fixed inset-0 z-40 bg-gradient-to-r from-[#040b09]/40 via-forest-950/90 to-forest-950"
          />
        )}
      </AnimatePresence>

      {/* Top Navigation */}
      <header className="relative z-20 mx-auto flex max-w-7xl items-center justify-between px-6 py-5 sm:px-10">
        <DhartiLogo />
      </header>

      {/* Main Content — Classic editorial split layout over live dark-to-lit 3D tractor */}
      <main className="relative z-20 mx-auto flex min-h-[calc(100vh-84px)] max-w-7xl flex-col items-center justify-center gap-10 px-6 pb-10 pt-2 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:gap-14">
        {/* Left Editorial Hero — shifted upward */}
        <section className="max-w-xl text-center lg:self-start lg:pt-2 lg:text-left">
          <span className="inline-flex items-center gap-2 rounded-full border border-limeaccent-400/30 bg-black/35 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-widest text-limeaccent-300 backdrop-blur-md">
            <Sprout className="h-3.5 w-3.5" /> Digital Farm Machinery Platform
          </span>

          <h1 className="mt-4 font-editorial text-4xl font-bold leading-[1.06] tracking-tight sm:text-5xl lg:text-[58px] drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]">
            Empowering Farmers.
            <br />
            <span className="italic bg-gradient-to-r from-amber-200 via-limeaccent-300 to-limeaccent-400 bg-clip-text text-transparent">
              Every Machine,
            </span>
            <br />
            Every Field.
          </h1>
        </section>

        {/* Right Auth Card — Deep Dark until headlights reveal each section */}
        <motion.section
          animate={{
            x: phase === "driving_out" ? 42 : 0,
            opacity: phase === "driving_out" ? 0.18 : 1,
            scale: phase === "stage2" ? 1 : 0.99,
          }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-[440px]"
        >
          <div
            className={`relative overflow-hidden rounded-3xl border p-6 sm:p-7 backdrop-blur-xl transition-all duration-700 ${
              rightLightOn
                ? "border-limeaccent-400/20 bg-[#060d0a]/[0.94] text-white/40 shadow-[0_0_95px_-16px_rgba(163,230,53,0.28),0_24px_80px_-16px_rgba(0,0,0,0.92)]"
                : leftLightOn
                  ? "border-white/[0.08] bg-[#060d0a]/[0.94] text-white/40 shadow-[0_24px_80px_-16px_rgba(0,0,0,0.92)]"
                  : "border-white/[0.04] bg-[#040907]/[0.96] text-white/15 shadow-[0_24px_80px_-16px_rgba(0,0,0,0.95)]"
            }`}
          >
            {/* Stage 1 & Stage 2 Focused Headlight Beam Pool — lights ONLY Email (Stage 1) or Email + Password (Stage 2) */}
            <div
              className="pointer-events-none absolute -inset-4 transition-opacity duration-700"
              style={{
                opacity: phase === "stage1" || phase === "stage2" ? 1 : 0,
                background:
                  phase === "stage2"
                    ? "radial-gradient(ellipse 92% 38% at 48% 48%, rgba(255,246,204,0.22) 0%, rgba(163,230,53,0.12) 48%, rgba(0,0,0,0) 78%)"
                    : "radial-gradient(ellipse 88% 24% at 46% 42%, rgba(255,244,196,0.22) 0%, rgba(253,224,71,0.08) 46%, rgba(0,0,0,0) 78%)",
              }}
            />

            {/* Pill Mode Switcher (stays dark until hovered) */}
            <div
              className={`relative z-10 mb-5 flex rounded-2xl p-1 transition-all duration-700 ${
                leftLightOn
                  ? "bg-white/[0.04] opacity-20 hover:opacity-95"
                  : "bg-white/[0.03] opacity-10"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  if (phase === "entering") setPhase("stage1");
                }}
                className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                  mode === "login"
                    ? "bg-white/10 text-white/80"
                    : "text-white/40 hover:text-white/85"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  if (phase === "entering") setPhase("stage1");
                }}
                className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                  mode === "register"
                    ? "bg-white/10 text-white/80"
                    : "text-white/40 hover:text-white/85"
                }`}
              >
                New Farmer
              </button>
            </div>

            {mode === "login" ? (
              <form onSubmit={handleFormSubmit} className="relative z-10 space-y-4">
                <div
                  className={`transition-opacity duration-700 ${
                    leftLightOn ? "opacity-15" : "opacity-5"
                  }`}
                >
                  <h2 className="font-display text-2xl font-extrabold tracking-tight text-white/70">
                    {phase === "entering"
                      ? "Arriving at DHARTI..."
                      : phase === "stage1"
                        ? "Identify yourself"
                        : phase === "stage2"
                          ? "Unlock Workspace"
                          : "Starting Engine..."}
                  </h2>
                  <p className="mt-1 text-xs text-white/45">
                    {phase === "entering"
                      ? "Waiting for tractor headlights to illuminate the gate."
                      : phase === "stage1"
                        ? "Left headlight active — enter your Email or Mobile number."
                        : phase === "stage2"
                          ? "Dual beams active — enter password to launch dashboard."
                          : "Revving diesel engine & entering your workspace."}
                  </p>
                </div>

                {/* Stage 1 & 2: Spotlighted white box wraps Email (Stage 1) or Email + Password (Stage 2) */}
                <div
                  className={`relative rounded-2xl transition-all duration-700 space-y-3 ${
                    phase === "stage2"
                      ? "p-3.5 -mx-3.5 bg-white/[0.97] text-charcoal-900 shadow-[0_0_70px_-4px_rgba(163,230,53,0.55),0_0_24px_rgba(255,248,214,0.6)] ring-1 ring-limeaccent-300/90"
                      : phase === "stage1"
                        ? "p-3.5 -mx-3.5 bg-white/[0.97] text-charcoal-900 shadow-[0_0_55px_-4px_rgba(255,238,170,0.65),0_0_18px_rgba(255,255,255,0.45)] ring-1 ring-amber-200/90"
                        : ""
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        className={`text-[11px] font-bold uppercase tracking-wider transition-colors duration-700 ${
                          phase === "stage1" || phase === "stage2"
                            ? "text-charcoal-700"
                            : "text-white/15"
                        }`}
                      >
                        Email or Mobile
                      </label>
                      {phase === "stage2" && (
                        <button
                          type="button"
                          onClick={() => {
                            setPhase("stage1");
                            setTimeout(() => identifierRef.current?.focus(), 120);
                          }}
                          className="text-[11px] font-semibold text-forest-700 hover:text-forest-950"
                        >
                          Change
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Mail
                        className={`pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 transition-colors duration-500 ${
                          phase === "stage1" || phase === "stage2"
                            ? "text-amber-600"
                            : "text-white/10"
                        }`}
                      />
                      <input
                        ref={identifierRef}
                        className={`w-full rounded-xl border pl-10 pr-3.5 py-2.5 text-sm outline-none transition-all duration-700 ${
                          phase === "stage1"
                            ? "bg-white text-charcoal-900 border-amber-400 ring-2 ring-amber-300/60 placeholder:text-charcoal-400"
                            : phase === "stage2"
                              ? "bg-white text-charcoal-900 border-forest-300 focus:border-forest-600 placeholder:text-charcoal-400"
                              : "bg-white/[0.03] border-white/[0.06] text-white/15 placeholder:text-white/10 cursor-not-allowed"
                        }`}
                        disabled={!identifierUnlocked || phase === "driving_out"}
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={
                          identifierUnlocked
                            ? "farmer@dharti.in or 9826001001"
                            : ""
                        }
                      />
                    </div>
                  </div>

                  {/* Stage 2: Smoothly Revealed Password Input inside the dual-beam spotlight! */}
                  <AnimatePresence initial={false}>
                    {(phase === "stage2" || phase === "driving_out") && (
                      <motion.div
                        key="password-reveal"
                        initial={{ opacity: 0, height: 0, y: -6, filter: "blur(6px)" }}
                        animate={{ opacity: 1, height: "auto", y: 0, filter: "blur(0px)" }}
                        exit={{ opacity: 0, height: 0, y: -6, filter: "blur(4px)" }}
                        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="pt-0.5">
                          <label className="text-[11px] font-bold uppercase tracking-wider text-charcoal-700 block mb-1">
                            Password
                          </label>
                          <div className="relative">
                            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-forest-700" />
                            <input
                              ref={passwordRef}
                              className="w-full rounded-xl border border-limeaccent-500 ring-2 ring-limeaccent-300/70 bg-limeaccent-50/35 text-charcoal-900 pl-10 pr-10 py-2.5 text-sm outline-none placeholder:text-charcoal-400"
                              type={showPassword ? "text" : "password"}
                              required
                              disabled={phase === "driving_out"}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Enter password"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((s) => !s)}
                              aria-label={showPassword ? "Hide password" : "Show password"}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal-500 hover:text-forest-800 transition"
                            >
                              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Primary Stage Button */}
                <button
                  type="submit"
                  disabled={loading || phase === "entering" || phase === "driving_out"}
                  className={`w-full py-3 text-sm font-bold rounded-xl flex items-center justify-center gap-2 transition-all duration-700 disabled:opacity-60 ${
                    phase === "stage2"
                      ? "bg-limeaccent-400 text-forest-950 hover:bg-limeaccent-300 shadow-[0_0_26px_rgba(163,230,53,0.5)]"
                      : phase === "stage1"
                        ? "bg-forest-900/90 text-limeaccent-300 border border-amber-300/35 hover:bg-forest-800 shadow-[0_0_22px_-6px_rgba(253,224,71,0.35)]"
                        : "bg-white/[0.04] text-white/15 border border-white/[0.05]"
                  }`}
                >
                  {phase === "entering"
                    ? "Parking Tractor..."
                    : phase === "stage1"
                      ? "Continue"
                      : phase === "driving_out"
                        ? "Launching Dashboard..."
                        : loading
                          ? "Verifying..."
                          : "Sign In"}
                  <ArrowRight className="h-4 w-4" />
                </button>

                {/* Quick Role Access — each role stays dark until individually hovered! */}
                <div className="pt-3.5 border-t border-white/[0.06]">
                  <div
                    className={`mb-2 flex items-center justify-between text-[11px] transition-opacity duration-500 ${
                      leftLightOn ? "opacity-[0.24]" : "opacity-[0.06]"
                    }`}
                  >
                    <span className="font-bold uppercase tracking-wider text-white/75">Quick Role Access</span>
                    <span className="font-mono text-[10px] text-limeaccent-300 bg-white/10 px-2 py-0.5 rounded border border-white/15">
                      Dharti@2026
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {ROLE_QUICK_ACCOUNTS.map((acc) => {
                      const Icon = acc.icon;
                      const isOperatorCard = acc.role === "Operator";
                      const isSelected = isOperatorCard
                        ? showOpDropdown || OPERATOR_ACCOUNTS.some((o) => o.email === identifier)
                        : identifier === acc.email;
                      return (
                        <button
                          key={acc.email}
                          type="button"
                          onClick={() => {
                            if (isOperatorCard) {
                              setShowOpDropdown(true);
                              setIdentifier(selectedOpEmail);
                              setPassword("Dharti@2026");
                            } else {
                              setShowOpDropdown(false);
                              setIdentifier(acc.email);
                              setPassword("Dharti@2026");
                            }
                            // Immediately light both headlights & spotlight Email + Password!
                            setPhase("stage2");
                          }}
                          className={`group flex items-center gap-2 rounded-xl border p-2 text-left transition-all duration-300 ${
                            isSelected
                              ? "opacity-90 border-limeaccent-300/80 bg-white/95 text-charcoal-900 shadow-[0_0_24px_rgba(163,230,53,0.42)]"
                              : leftLightOn
                                ? "opacity-[0.2] border-white/10 bg-white/[0.06] text-white hover:opacity-100 hover:bg-white/[0.96] hover:text-charcoal-900 hover:border-limeaccent-300/90 hover:shadow-[0_0_28px_rgba(163,230,53,0.48)]"
                                : "opacity-[0.07] border-white/5 bg-white/[0.03] text-white hover:opacity-95 hover:bg-white/[0.95] hover:text-charcoal-900 hover:shadow-[0_0_24px_rgba(255,238,170,0.45)]"
                          }`}
                        >
                          <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${acc.badge}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className={`text-xs font-bold leading-tight transition-colors ${isSelected ? "text-charcoal-900" : "text-white group-hover:text-charcoal-900"}`}>
                              {acc.role}
                            </div>
                            <div className={`truncate text-[10px] transition-colors ${isSelected ? "text-charcoal-600" : "text-white/60 group-hover:text-charcoal-600"}`}>
                              {isOperatorCard ? "10 Operators" : acc.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}

                    {showOpDropdown && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-2 space-y-1 flex flex-col justify-center min-w-0">
                        <select
                          aria-label="Select Operator (OP-01 to OP-10)"
                          className="w-full rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-charcoal-900 focus:outline-none focus:border-amber-600"
                          value={selectedOpEmail}
                          onChange={(e) => {
                            const em = e.target.value;
                            setSelectedOpEmail(em);
                            setIdentifier(em);
                            setPassword("Dharti@2026");
                            setPhase("stage2");
                          }}
                        >
                          {OPERATOR_ACCOUNTS.map((op) => (
                            <option key={op.email} value={op.email}>
                              {op.code} · {op.name}
                            </option>
                          ))}
                        </select>
                        {(() => {
                          const activeOp =
                            OPERATOR_ACCOUNTS.find((o) => o.email === selectedOpEmail) ||
                            OPERATOR_ACCOUNTS[0];
                          return (
                            <div className="text-[9px] leading-tight text-amber-950 font-mono truncate">
                              {activeOp.email} · {activeOp.phone} · <b>Dharti@2026</b>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <h2 className="font-display text-2xl font-extrabold tracking-tight text-forest-950">
                    Create Farmer Account
                  </h2>
                  <p className="mt-1 text-xs text-charcoal-500">
                    Register once to book machinery and track bills.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="dharti-label">Full Name</label>
                    <input className="dharti-input" required value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Ramprasad Patidar" />
                  </div>
                  <div>
                    <label className="dharti-label">Mobile</label>
                    <input className="dharti-input" required value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="9826XXXXXX" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="dharti-label">Village</label>
                    <select className="dharti-input" required value={regVillageId} onChange={(e) => setRegVillageId(e.target.value)}>
                      {villages.map((v) => (
                        <option key={v.id} value={v.id}>{v.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="dharti-label">Language</label>
                    <select className="dharti-input" value={regLang} onChange={(e) => setRegLang(e.target.value as "hi" | "en")}>
                      <option value="en">English</option>
                      <option value="hi">हिन्दी (Hindi)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="dharti-label">Address (Optional)</label>
                  <input className="dharti-input" value={regAddress} onChange={(e) => setRegAddress(e.target.value)} placeholder="Ward, Landmark" />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="dharti-label">Email (Optional)</label>
                    <input className="dharti-input" type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="Optional" />
                  </div>
                  <div>
                    <label className="dharti-label">Password</label>
                    <input className="dharti-input" type="password" required minLength={6} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} placeholder="Min 6 chars" />
                  </div>
                </div>

                <button type="submit" disabled={loading} className="dharti-btn-lime w-full py-3 mt-1 disabled:opacity-60">
                  <CheckCircle2 className="h-4 w-4" />
                  {loading ? "Registering..." : "Create Farmer Account"}
                </button>
              </form>
            )}
          </div>
        </motion.section>
      </main>

      {/* Bottom Rate Chips pinned along the bottom edge */}
      <div className="pointer-events-none fixed bottom-5 left-6 right-6 z-20 hidden sm:flex flex-wrap items-center justify-center lg:justify-start gap-2 text-[11px] text-forest-100/85 sm:left-10">
        <span className="rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">Tractor ₹1,000/hr</span>
        <span className="rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">Seed Drill ₹900/ac</span>
        <span className="rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">Harvester ₹2,000/ac</span>
        <span className="rounded-lg border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">Tools from ₹300/day</span>
      </div>

      <Toast message={toast?.msg ?? null} type={toast?.type} onClose={() => setToast(null)} />
    </div>
  );
}
