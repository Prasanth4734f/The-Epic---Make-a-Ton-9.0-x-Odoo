"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell, ChevronLeft, ChevronRight, Globe, LogOut, Menu, Search, X,
} from "lucide-react";
import { DhartiLogo } from "./ui";
import { formatDateTime } from "@/lib/constants";
import type { Lang } from "@/lib/i18n";

export interface NavItem {
  id: string;
  label: string;
  labelHi?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  message_hi?: string;
  category: string;
  is_read: number;
  created_at: string;
}

export function PortalShell({
  roleTitle,
  roleSubtitle,
  userName,
  userEmail,
  navItems,
  activeTab,
  onTabChange,
  lang = "en",
  onToggleLang,
  headerLeftOfLang,
  searchQuery = "",
  onSearchChange,
  children,
}: {
  roleTitle: string;
  roleSubtitle: string;
  userName: string;
  userEmail: string;
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  lang?: Lang;
  onToggleLang?: () => void;
  headerLeftOfLang?: React.ReactNode;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const loadNotifications = async () => {
    try {
      const res = await fetch("/api/notifications");
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 20000);
    return () => clearInterval(timer);
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  };

  const activeItem = navItems.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen flex bg-cream-100">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-forest-950/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen flex flex-col bg-forest-900 text-white border-r border-forest-800 transition-all duration-200 ${
          collapsed ? "w-[74px]" : "w-64"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-forest-800/80 shrink-0">
          <DhartiLogo compact={collapsed} />
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-forest-200 hover:bg-forest-800"
          >
            <X className="w-5 h-5" />
          </button>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex p-1.5 rounded-lg text-forest-300 hover:text-white hover:bg-forest-800 transition"
            title="Toggle sidebar"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {!collapsed && (
          <div className="px-4 py-3 border-b border-forest-800/60 bg-forest-950/30">
            <div className="text-[11px] font-bold uppercase tracking-wider text-limeaccent-300">{roleTitle}</div>
            <div className="text-[11px] text-forest-200/80 truncate">{roleSubtitle}</div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const text = lang === "hi" && item.labelHi ? item.labelHi : item.label;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onTabChange(item.id);
                  setMobileOpen(false);
                }}
                title={collapsed ? text : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-[13px] font-medium transition-all ${
                  active
                    ? "bg-limeaccent-400 text-forest-950 font-bold shadow-sm"
                    : "text-forest-100/85 hover:bg-forest-800 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate flex-1">{text}</span>}
                {!collapsed && item.badge != null && item.badge > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${active ? "bg-forest-950 text-limeaccent-300" : "bg-earth-500 text-white"}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-forest-800 shrink-0">
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-forest-800/80 hover:bg-red-700/80 text-forest-100 hover:text-white text-xs font-semibold transition"
          >
            <LogOut className="w-4 h-4" />
            {!collapsed && (lang === "hi" ? "लॉग आउट" : "Sign Out")}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 backdrop-blur border-b border-cream-300 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-cream-300 bg-cream-50 text-charcoal-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-charcoal-500 hidden sm:block">
                {roleTitle} / <span className="text-forest-800 font-semibold">{lang === "hi" && activeItem?.labelHi ? activeItem.labelHi : activeItem?.label}</span>
              </div>
              <h1 className="font-display font-bold text-base sm:text-lg text-forest-900 truncate">
                {lang === "hi" && activeItem?.labelHi ? activeItem.labelHi : activeItem?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {onSearchChange && (
              <div className="relative hidden sm:block">
                <Search className="w-4 h-4 text-charcoal-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") onSearchChange("");
                  }}
                  placeholder={lang === "hi" ? "खोजें..." : "Search farmers, bookings, invoices..."}
                  aria-label="Search workspace"
                  className="pl-9 pr-7 py-1.5 rounded-xl bg-cream-100 border border-cream-300 text-xs w-44 md:w-60 focus:outline-none focus:border-forest-600 focus:bg-white transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-800 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {headerLeftOfLang}

            {onToggleLang && (
              <button
                onClick={onToggleLang}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-forest-200 bg-forest-50 text-forest-900 text-xs font-bold hover:bg-forest-100 transition"
              >
                <Globe className="w-3.5 h-3.5" />
                {lang === "hi" ? "English" : "हिन्दी"}
              </button>
            )}

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  loadNotifications();
                }}
                className="relative p-2 rounded-xl border border-cream-300 bg-cream-50 hover:bg-cream-200 text-charcoal-800 transition"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-earth-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white shadow-2xl border border-cream-300 overflow-hidden z-50">
                  <div className="px-4 py-3 bg-cream-50 border-b border-cream-200 flex items-center justify-between">
                    <span className="font-bold text-xs uppercase tracking-wider text-forest-900">
                      {lang === "hi" ? "सूचनाएं" : "Notifications"} ({unreadCount})
                    </span>
                    {unreadCount > 0 && (
                      <button onClick={markAllRead} className="text-[11px] font-semibold text-forest-700 hover:underline">
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-cream-200">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-charcoal-500">
                        {lang === "hi" ? "कोई सूचना नहीं है" : "No notifications yet"}
                      </div>
                    ) : (
                      notifications.slice(0, 15).map((n) => (
                        <div key={n.id} className={`p-3 text-xs ${n.is_read ? "bg-white" : "bg-limeaccent-50/60"}`}>
                          <div className="flex justify-between items-start gap-2">
                            <span className="font-bold text-forest-900">{n.title}</span>
                            {n.created_at && (
                              <span className="text-[10px] text-charcoal-500 whitespace-nowrap shrink-0">
                                {formatDateTime(n.created_at)}
                              </span>
                            )}
                          </div>
                          <div className="text-charcoal-600 mt-0.5 leading-relaxed">
                            {lang === "hi" && n.message_hi ? n.message_hi : n.message}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-cream-300">
              <div className="w-8 h-8 rounded-full bg-forest-800 text-limeaccent-300 flex items-center justify-center font-bold text-xs">
                {userName.charAt(0).toUpperCase()}
              </div>
              <div className="leading-tight max-w-[120px]">
                <div className="text-xs font-bold text-charcoal-900 truncate">{userName}</div>
                <div className="text-[10px] text-charcoal-500 truncate">{userEmail}</div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
