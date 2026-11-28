"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  List,
  ArrowLeftRight,
  Upload,
  BarChart2,
  MoreHorizontal,
  Plus,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/transactions", label: "Transactions", icon: List },
  { href: "/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/analytics", label: "Analytics", icon: BarChart2 },
  { href: "/more", label: "More", icon: MoreHorizontal },
];

export function AppShell({
  children,
  onQuickAdd,
  title,
  rightSlot,
}: {
  children: React.ReactNode;
  onQuickAdd?: () => void;
  title?: string;
  rightSlot?: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 border-r border-[var(--border)] bg-[var(--surface)] px-3 py-5">
        <div className="px-3 mb-6">
          <div className="flex items-baseline gap-2">
            <span className="text-base font-semibold tracking-tight">CHELAV</span>
            <span className="text-xs text-[var(--text-secondary)]">ചെലവ്</span>
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Your money. Your clarity.
          </p>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {onQuickAdd && (
          <button
            type="button"
            onClick={onQuickAdd}
            className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium hover:opacity-95 transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Transaction</span>
          </button>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex-1 md:pl-56 flex flex-col min-w-0">
        {/* Top Mobile / Page Header */}
        <header className="sticky top-0 z-20 bg-[var(--bg)]/90 backdrop-blur-sm border-b border-[var(--border)] px-4 md:px-8 h-14 flex items-center justify-between safe-top">
          <div className="flex items-center gap-2 min-w-0">
            <span className="md:hidden text-sm font-semibold tracking-tight">
              {title || "CHELAV"}
            </span>
            <span className="hidden md:inline text-sm font-medium text-[var(--text-primary)]">
              {title || "Overview"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {rightSlot}
            {onQuickAdd && (
              <button
                type="button"
                onClick={onQuickAdd}
                aria-label="Add transaction"
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)]"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-4xl mx-auto px-4 md:px-8 py-5 pb-24 md:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)]/95 backdrop-blur-sm border-t border-[var(--border)] safe-bottom">
        <div className="grid grid-cols-6 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] min-h-[44px] ${
                  active
                    ? "text-[var(--accent)] font-medium"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.1 : 1.7} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
