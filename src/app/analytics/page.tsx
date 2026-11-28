"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  Tooltip,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { formatDateShort, formatINR } from "@/lib/format";

interface AnalyticsData {
  period: string;
  startDate: string;
  endDate: string;
  selectedFilter: {
    type: "all" | "bank" | "account";
    id: string | null;
  };
  totalIncome: number;
  totalExpenses: number;
  totalDebits?: number;
  totalCredits?: number;
  totalTransfersIn?: number;
  totalTransfersOut?: number;
  netCashFlow: number;
  avgDailySpending: number;
  categoryBreakdown: { name: string; total: number }[];
  dailySpending: { date: string; total: number }[];
  topMerchants: { name: string; total: number; count: number }[];
  accounts: {
    id: string;
    name: string;
    bank_name?: string | null;
    current_balance: number;
    periodIncome?: number;
    periodExpenses?: number;
    periodNetFlow?: number;
    txCount?: number;
  }[];
  banks?: { id: string; name: string; code?: string | null }[];
  bankComparison?: {
    bankId: string;
    bankName: string;
    accountCount: number;
    balance: number;
    income: number;
    expenses: number;
    netCashFlow: number;
  }[];
  observations: string[];
}

export default function AnalyticsPage() {
  const [period, setPeriod] = useState<"week" | "month" | "year">("month");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedBankId, setSelectedBankId] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        month,
        period,
      });
      if (selectedAccountId) params.set("accountId", selectedAccountId);
      else if (selectedBankId) params.set("bankId", selectedBankId);

      const res = await fetch(`/api/analytics?${params.toString()}`);
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [month, period, selectedBankId, selectedAccountId]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const maxCat = data?.categoryBreakdown[0]?.total || 1;

  return (
    <AppShell
      title="Analytics"
      rightSlot={
        period !== "week" ? (
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Select month"
            className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
          />
        ) : null
      }
    >
      <div className="space-y-6">
        {/* Scope Selector: All Accounts, Bank, or Account */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--text-secondary)] font-medium">Scope:</span>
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
              className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] font-medium"
            >
              <option value="all">All Accounts (Consolidated)</option>
              {data?.banks && data.banks.length > 0 && (
                <optgroup label="By Bank">
                  {data.banks.map((b) => (
                    <option key={b.id} value={`bank:${b.id}`}>
                      {b.name} (All accounts)
                    </option>
                  ))}
                </optgroup>
              )}
              {data?.accounts && data.accounts.length > 0 && (
                <optgroup label="Individual Account">
                  {data.accounts.map((a) => (
                    <option key={a.id} value={`acc:${a.id}`}>
                      {a.name} ({a.bank_name || "Account"})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          {/* Period Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--surface-subtle)] max-w-xs">
            {(["week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`py-1 px-3 text-xs font-medium rounded-md capitalize ${
                  period === p
                    ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-20 rounded-lg bg-[var(--surface-subtle)]" />
            <div className="h-44 rounded-lg bg-[var(--surface-subtle)]" />
          </div>
        ) : data ? (
          <>
            {/* Summary Metrics */}
            <section className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-6 border-b border-[var(--border)]">
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Income</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--income)]">
                  {formatINR(data.totalIncome)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Expenses</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">
                  {formatINR(data.totalExpenses)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Net flow</div>
                <div
                  className={`mt-0.5 text-base font-semibold tabular-nums ${
                    data.netCashFlow >= 0
                      ? "text-[var(--income)]"
                      : "text-[var(--expense)]"
                  }`}
                >
                  {formatINR(data.netCashFlow, { showSign: true })}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-secondary)]">Avg daily</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">
                  {formatINR(data.avgDailySpending)}
                </div>
              </div>
            </section>

            {/* Internal Transfers Impact Callout */}
            {((data.totalTransfersIn ?? 0) > 0 || (data.totalTransfersOut ?? 0) > 0) && (
              <div className="px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Internal transfers ({formatINR(data.totalTransfersIn || data.totalTransfersOut || 0)}) are neutralized and excluded from Income &amp; Expenses.
                </span>
                <span className="font-semibold text-[var(--text-primary)]">₹0.00 Net Impact</span>
              </div>
            )}

            {/* Factual Observations */}
            {data.observations.length > 0 && (
              <section className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-1.5">
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                  Observations
                </h2>
                {data.observations.map((obs, i) => (
                  <p key={i} className="text-xs text-[var(--text-primary)] leading-relaxed">
                    • {obs}
                  </p>
                ))}
              </section>
            )}

            {/* Daily Spending Chart */}
            {data.dailySpending.length > 0 && (
              <section className="pb-6 border-b border-[var(--border)]">
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-3">
                  Daily spending
                </h2>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dailySpending}>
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
                      <Bar dataKey="total" fill="var(--accent)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            {/* Category Breakdown */}
            <section className="pb-6 border-b border-[var(--border)]">
              <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-3">
                Category breakdown
              </h2>
              {data.categoryBreakdown.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  No expenses recorded for this period.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.categoryBreakdown.map((c) => {
                    const pct = Math.max(3, Math.round((c.total / maxCat) * 100));
                    return (
                      <div key={c.name}>
                        <div className="flex justify-between text-xs mb-1">
                          <span>{c.name}</span>
                          <span className="tabular-nums font-medium">
                            {formatINR(c.total)}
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
              )}
            </section>

            {/* Top Merchants */}
            {data.topMerchants.length > 0 && (
              <section className="pb-6 border-b border-[var(--border)]">
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  Top merchants
                </h2>
                <div className="divide-y divide-[var(--border)]">
                  {data.topMerchants.map((m) => (
                    <div
                      key={m.name}
                      className="py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-medium text-sm">{m.name}</span>
                        <span className="text-[var(--text-secondary)] ml-2">
                          {m.count} txn{m.count > 1 ? "s" : ""}
                        </span>
                      </div>
                      <span className="tabular-nums font-medium text-sm">
                        {formatINR(m.total)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Bank Comparison Matrix */}
            {data.bankComparison && data.bankComparison.length > 1 && !selectedAccountId && !selectedBankId && (
              <section className="pb-6 border-b border-[var(--border)]">
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-3">
                  Bank comparison ({data.period})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                        <th className="pb-2 font-medium">Bank</th>
                        <th className="pb-2 text-right font-medium">Balance</th>
                        <th className="pb-2 text-right font-medium">Income</th>
                        <th className="pb-2 text-right font-medium">Expenses</th>
                        <th className="pb-2 text-right font-medium">Net Flow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {data.bankComparison.map((b) => (
                        <tr key={b.bankId} className="py-2">
                          <td className="py-2.5 font-medium">{b.bankName}</td>
                          <td className="py-2.5 text-right tabular-nums">{formatINR(b.balance)}</td>
                          <td className="py-2.5 text-right tabular-nums text-[var(--income)]">+{formatINR(b.income)}</td>
                          <td className="py-2.5 text-right tabular-nums">-{formatINR(b.expenses)}</td>
                          <td className={`py-2.5 text-right tabular-nums font-medium ${b.netCashFlow >= 0 ? "text-[var(--income)]" : "text-[var(--expense)]"}`}>
                            {formatINR(b.netCashFlow, { showSign: true })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Account Balances */}
            {data.accounts.length > 0 && (
              <section>
                <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  Accounts
                </h2>
                <div className="divide-y divide-[var(--border)]">
                  {data.accounts.map((a) => (
                    <div
                      key={a.id}
                      className="py-2.5 flex items-center justify-between text-sm"
                    >
                      <span>{a.name}</span>
                      <span className="tabular-nums font-medium">
                        {formatINR(a.current_balance)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
