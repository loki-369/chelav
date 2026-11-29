"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, Upload, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  Tooltip,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { QuickAddSheet } from "@/components/QuickAddSheet";
import { formatDateShort, formatINR } from "@/lib/format";
import type { Account, Category, Transaction } from "@/types/finance";

interface AnalyticsSummary {
  consolidatedBalance: number;
  totalIncome: number;
  totalExpenses: number;
  totalDebits?: number;
  totalCredits?: number;
  totalTransfersIn?: number;
  totalTransfersOut?: number;
  netCashFlow: number;
  categoryBreakdown: { name: string; total: number }[];
  dailySpending: { date: string; total: number }[];
  accounts: { id: string; name: string; bank_name?: string | null; current_balance: number; is_included_in_total: boolean }[];
  banks?: { id: string; name: string; code?: string | null }[];
}

export default function HomePage() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedBankId, setSelectedBankId] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [recentTx, setRecentTx] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBalanceInfo, setShowBalanceInfo] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const anaParams = new URLSearchParams({ month, period: "month" });
      const txParams = new URLSearchParams({ month, pageSize: "6" });

      if (selectedAccountId) {
        anaParams.set("accountId", selectedAccountId);
        txParams.set("accountId", selectedAccountId);
      } else if (selectedBankId) {
        anaParams.set("bankId", selectedBankId);
      }

      const [anaRes, txRes, accRes, catRes] = await Promise.all([
        fetch(`/api/analytics?${anaParams.toString()}`),
        fetch(`/api/transactions?${txParams.toString()}`),
        fetch("/api/accounts"),
        fetch("/api/categories"),
      ]);

      if (anaRes.ok) {
        const sumData = await anaRes.json();
        setSummary(sumData);
        if (sumData?.consolidatedBalance < 0) {
          fetch("/api/accounts/reconcile", { method: "POST" })
            .then((r) => r.json())
            .then((d) => {
              if (d?.success) {
                fetch(`/api/analytics?${anaParams.toString()}`)
                  .then((r) => r.json())
                  .then((fresh) => setSummary(fresh));
              }
            })
            .catch(() => {});
        }
      }
      if (txRes.ok) {
        const d = await txRes.json();
        setRecentTx(d.transactions ?? []);
      }
      if (accRes.ok) {
        const d = await accRes.json();
        setAccounts(d.accounts ?? []);
      }
      if (catRes.ok) {
        const d = await catRes.json();
        setCategories(d.categories ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [month, selectedBankId, selectedAccountId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const maxCategoryTotal = summary?.categoryBreakdown[0]?.total || 1;
  const includedAccounts =
    summary?.accounts.filter((a) => a.is_included_in_total) ?? [];

  async function handleSyncBalances() {
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/accounts/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        const count = data?.reconciledCount ?? 1;
        setSyncMessage(`Reconciled ${count} account${count > 1 ? "s" : ""}.`);
        await loadData();
      } else {
        setSyncMessage(data?.error || "Failed to reconcile balances.");
      }
    } catch {
      setSyncMessage("Network error during balance sync.");
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <AppShell
      title="CHELAV"
      onQuickAdd={() => setQuickAddOpen(true)}
      rightSlot={
        <div className="flex items-center gap-1.5">
          <select
            value={selectedAccountId ? `acc:${selectedAccountId}` : selectedBankId ? `bank:${selectedBankId}` : "all"}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "all") {
                setSelectedBankId("");
                setSelectedAccountId("");
              } else if (val.startsWith("bank:")) {
                setSelectedBankId(val.replace("bank:", ""));
                setSelectedAccountId("");
              } else if (val.startsWith("acc:")) {
                setSelectedAccountId(val.replace("acc:", ""));
                setSelectedBankId("");
              }
            }}
            aria-label="Filter scope"
            className="text-xs px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] max-w-[130px] md:max-w-[180px] truncate"
          >
            <option value="all">All Accounts</option>
            {summary?.banks && summary.banks.length > 0 && (
              <optgroup label="By Bank">
                {summary.banks.map((b) => (
                  <option key={b.id} value={`bank:${b.id}`}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
            {accounts.length > 0 && (
              <optgroup label="Account">
                {accounts.map((a) => (
                  <option key={a.id} value={`acc:${a.id}`}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Select month"
            className="text-xs px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]"
          />
        </div>
      }
    >
      {loading && !summary ? (
        <div className="space-y-6 animate-pulse">
          <div className="h-24 rounded-lg bg-[var(--surface-subtle)]" />
          <div className="h-40 rounded-lg bg-[var(--surface-subtle)]" />
          <div className="h-48 rounded-lg bg-[var(--surface-subtle)]" />
        </div>
      ) : (
        <div className="space-y-7">
          {/* Bank Pill Selector (Combined, Indian Bank, Canara Bank, etc.) */}
          {summary?.banks && summary.banks.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => {
                  setSelectedBankId("");
                  setSelectedAccountId("");
                }}
                className={`px-3 py-1 text-xs rounded-full border transition-colors font-medium whitespace-nowrap ${
                  !selectedBankId && !selectedAccountId
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] border-transparent"
                    : "border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Combined View
              </button>
              {summary.banks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setSelectedBankId(b.id);
                    setSelectedAccountId("");
                  }}
                  className={`px-3 py-1 text-xs rounded-full border transition-colors font-medium whitespace-nowrap ${
                    selectedBankId === b.id
                      ? "bg-[var(--accent)] text-[var(--accent-fg)] border-transparent"
                      : "border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}

          {/* Transfer Intelligence Banner */}
          {((summary?.totalTransfersIn ?? 0) > 0 || (summary?.totalTransfersOut ?? 0) > 0) && (
            <Link
              href="/transfers"
              className="flex items-center justify-between p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] transition-colors text-xs"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[var(--surface-subtle)] flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--accent)]" />
                </div>
                <div>
                  <span className="font-medium text-[var(--text-primary)]">
                    Internal transfers active
                  </span>
                  <span className="text-[var(--text-secondary)] ml-1.5">
                    ({formatINR(summary?.totalTransfersIn || summary?.totalTransfersOut || 0)} moved · ₹0 net impact)
                  </span>
                </div>
              </div>
              <span className="text-xs text-[var(--accent)] font-medium inline-flex items-center gap-1 shrink-0">
                Manage <ArrowRight className="w-3 h-3" />
              </span>
            </Link>
          )}

          {/* Available Balance */}
          <section className="pb-6 border-b border-[var(--border)]">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                Available balance
              </span>
              <button
                type="button"
                onClick={() => setShowBalanceInfo((v) => !v)}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>{includedAccounts.length} accounts</span>
                {showBalanceInfo ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="mt-1.5 text-3xl font-semibold tracking-tight tabular-nums">
              {formatINR(summary?.consolidatedBalance ?? 0)}
            </div>

            {showBalanceInfo && (
              <div className="mt-3 pt-3 border-t border-[var(--border)] space-y-2">
                {syncMessage && (
                  <div className="text-[11px] text-emerald-400 font-medium">
                    {syncMessage}
                  </div>
                )}
                {includedAccounts.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No accounts added yet. Add an account in More → Accounts or import a statement.
                  </p>
                ) : (
                  <>
                    {includedAccounts.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-[var(--text-secondary)]">
                          {a.name}
                          {a.bank_name ? ` (${a.bank_name})` : ""}
                        </span>
                        <span
                          className={`tabular-nums font-medium ${
                            a.current_balance < 0 ? "text-amber-400" : ""
                          }`}
                        >
                          {formatINR(a.current_balance)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Balances unanchored or out of sync?
                      </span>
                      <button
                        type="button"
                        onClick={handleSyncBalances}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--brand)] hover:underline font-medium disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />
                        <span>{isSyncing ? "Syncing..." : "Reconcile Balances"}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Monthly Cash Flow Row */}
            <div className="grid grid-cols-3 gap-4 mt-5 pt-4 border-t border-[var(--border)]">
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Income</div>
                <div className="mt-0.5 text-sm font-medium tabular-nums text-[var(--income)]">
                  {formatINR(summary?.totalIncome ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Expenses</div>
                <div className="mt-0.5 text-sm font-medium tabular-nums">
                  {formatINR(summary?.totalExpenses ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Net flow</div>
                <div
                  className={`mt-0.5 text-sm font-medium tabular-nums ${
                    (summary?.netCashFlow ?? 0) >= 0
                      ? "text-[var(--income)]"
                      : "text-[var(--expense)]"
                  }`}
                >
                  {formatINR(summary?.netCashFlow ?? 0, { showSign: true })}
                </div>
              </div>
            </div>
          </section>

          {/* Empty State CTA */}
          {accounts.length === 0 && recentTx.length === 0 && (
            <section className="p-5 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <h2 className="text-sm font-medium">Get started with CHELAV</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                Upload your bank statement (PDF, XLSX, or CSV) or create an account to start tracking your finances.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href="/import"
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import statement
                </Link>
                <Link
                  href="/more"
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs font-medium"
                >
                  Manage accounts
                </Link>
              </div>
            </section>
          )}

          {/* Spending Overview by Category */}
          {summary && summary.categoryBreakdown.length > 0 && (
            <section className="pb-6 border-b border-[var(--border)]">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                  Spending overview
                </h2>
                <Link
                  href="/analytics"
                  className="text-xs text-[var(--accent)] inline-flex items-center gap-1"
                >
                  Analytics <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="space-y-3">
                {summary.categoryBreakdown.slice(0, 5).map((cat) => {
                  const pct = Math.max(4, Math.round((cat.total / maxCategoryTotal) * 100));
                  return (
                    <div key={cat.name}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[var(--text-primary)]">{cat.name}</span>
                        <span className="tabular-nums font-medium">
                          {formatINR(cat.total)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Single Useful Spending Trend Chart */}
          {summary && summary.dailySpending.length > 1 && (
            <section className="pb-6 border-b border-[var(--border)]">
              <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-3">
                Daily spending trend
              </h2>
              <div className="h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.dailySpending}>
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v) => String(v).slice(8)}
                      tick={{ fontSize: 10, fill: "var(--text-tertiary)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val: number) => [formatINR(val), "Spent"]}
                      labelFormatter={(l) => formatDateShort(String(l))}
                      contentStyle={{
                        backgroundColor: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="total"
                      fill="var(--accent)"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Recent Transactions */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                Recent transactions
              </h2>
              <Link
                href="/transactions"
                className="text-xs text-[var(--accent)] inline-flex items-center gap-1"
              >
                View all <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            {recentTx.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-4">
                No transactions recorded for this month.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {recentTx.map((tx) => (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {tx.merchant_name || tx.description}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {tx.category_name || "Uncategorised"} · {formatDateShort(tx.tx_date)}
                      </div>
                    </div>
                    <div
                      className={`text-sm font-medium tabular-nums shrink-0 ${
                        tx.direction === "credit"
                          ? "text-[var(--income)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {tx.direction === "credit" ? "+" : "-"}
                      {formatINR(tx.amount)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <QuickAddSheet
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        accounts={accounts}
        categories={categories}
        onSaved={loadData}
      />
    </AppShell>
  );
}
