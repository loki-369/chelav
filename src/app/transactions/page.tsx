"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  Filter,
  Layers,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { QuickAddSheet } from "@/components/QuickAddSheet";
import { formatDateFull, formatDateShort, formatINR } from "@/lib/format";
import type { Account, Bank, Category, SavedFilter, Transaction, TransactionType } from "@/types/finance";

const TX_TYPES: { id: TransactionType | ""; label: string }[] = [
  { id: "", label: "All Types" },
  { id: "expense", label: "Expense" },
  { id: "income", label: "Income" },
  { id: "internal_transfer", label: "Internal Transfer" },
  { id: "external_transfer", label: "External Transfer" },
  { id: "cash_withdrawal", label: "Cash Withdrawal" },
  { id: "cash_deposit", label: "Cash Deposit" },
  { id: "refund", label: "Refund" },
  { id: "reversal", label: "Reversal" },
  { id: "bank_charge", label: "Bank Charge" },
  { id: "investment", label: "Investment" },
  { id: "loan_repayment", label: "Loan Repayment" },
  { id: "credit_card_payment", label: "Credit Card Payment" },
];

const DATE_PRESETS = [
  { id: "all", label: "All Time" },
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "this_week", label: "This Week" },
  { id: "last_week", label: "Last Week" },
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "this_year", label: "This Year" },
  { id: "custom", label: "Custom Range" },
];

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Filter States
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [bankId, setBankId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [txType, setTxType] = useState<TransactionType | "">("");
  const [direction, setDirection] = useState<"" | "debit" | "credit">("");
  const [datePreset, setDatePreset] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [amountExact, setAmountExact] = useState("");
  const [hasReference, setHasReference] = useState<"" | "true" | "false">("");
  const [confidenceLevel, setConfidenceLevel] = useState<"" | "low" | "high">("");
  const [sort, setSort] = useState<"date_desc" | "amount_desc">("date_desc");

  const [showFilters, setShowFilters] = useState(false);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [presets, setPresets] = useState<SavedFilter[]>([]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const [showSavePreset, setShowSavePreset] = useState(false);

  // Modals & Action States
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [learnRule, setLearnRule] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // Load Meta (Accounts, Banks, Categories, Presets)
  const loadMeta = useCallback(async () => {
    const [accRes, bankRes, catRes, presetRes] = await Promise.all([
      fetch("/api/accounts"),
      fetch("/api/banks"),
      fetch("/api/categories"),
      fetch("/api/filters/presets"),
    ]);

    if (accRes.ok) {
      const d = await accRes.json();
      setAccounts(d.accounts ?? []);
    }
    if (bankRes.ok) {
      const d = await bankRes.json();
      setBanks(d.banks ?? []);
    }
    if (catRes.ok) {
      const d = await catRes.json();
      setCategories(d.categories ?? []);
    }
    if (presetRes.ok) {
      const d = await presetRes.json();
      setPresets(d.presets ?? []);
    }
  }, []);

  // Compute date range based on preset
  useEffect(() => {
    if (datePreset === "all" || datePreset === "custom") return;

    const now = new Date();
    const toYMD = (d: Date) => d.toISOString().slice(0, 10);

    if (datePreset === "today") {
      setStartDate(toYMD(now));
      setEndDate(toYMD(now));
    } else if (datePreset === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      setStartDate(toYMD(y));
      setEndDate(toYMD(y));
    } else if (datePreset === "this_week") {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      setStartDate(toYMD(start));
      setEndDate(toYMD(now));
    } else if (datePreset === "last_week") {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay() - 7);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      setStartDate(toYMD(start));
      setEndDate(toYMD(end));
    } else if (datePreset === "this_month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toYMD(start));
      setEndDate(toYMD(now));
    } else if (datePreset === "last_month") {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      setStartDate(toYMD(start));
      setEndDate(toYMD(end));
    } else if (datePreset === "this_year") {
      const start = new Date(now.getFullYear(), 0, 1);
      setStartDate(toYMD(start));
      setEndDate(toYMD(now));
    }
    setPage(1);
  }, [datePreset]);

  // Load Transactions query
  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "30",
        sort,
      });

      if (debouncedSearch) params.set("search", debouncedSearch);
      if (bankId) params.set("bankId", bankId);
      if (accountId) params.set("accountId", accountId);
      if (categoryId) params.set("categoryId", categoryId);
      if (txType) params.set("txType", txType);
      if (direction) params.set("direction", direction);
      if (startDate && endDate) {
        params.set("startDate", startDate);
        params.set("endDate", endDate);
      }
      if (amountExact) params.set("amountExact", amountExact);
      if (amountMin) params.set("amountMin", amountMin);
      if (amountMax) params.set("amountMax", amountMax);
      if (hasReference) params.set("hasReference", hasReference);
      if (confidenceLevel) params.set("confidenceLevel", confidenceLevel);

      const res = await fetch(`/api/transactions?${params.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setTransactions(d.transactions ?? []);
        setTotal(d.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [
    page,
    sort,
    debouncedSearch,
    bankId,
    accountId,
    categoryId,
    txType,
    direction,
    startDate,
    endDate,
    amountExact,
    amountMin,
    amountMax,
    hasReference,
    confidenceLevel,
  ]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  function clearAllFilters() {
    setSearch("");
    setDebouncedSearch("");
    setBankId("");
    setAccountId("");
    setCategoryId("");
    setTxType("");
    setDirection("");
    setDatePreset("all");
    setStartDate("");
    setEndDate("");
    setAmountMin("");
    setAmountMax("");
    setAmountExact("");
    setHasReference("");
    setConfidenceLevel("");
    setPage(1);
  }

  const activeFilterCount = [
    bankId,
    accountId,
    categoryId,
    txType,
    direction,
    datePreset !== "all",
    amountMin,
    amountMax,
    amountExact,
    hasReference,
    confidenceLevel,
  ].filter(Boolean).length;

  async function handleSavePreset(e: React.FormEvent) {
    e.preventDefault();
    if (!presetNameInput.trim()) return;

    const criteria = {
      bankId,
      accountId,
      categoryId,
      txType,
      direction,
      datePreset,
      startDate,
      endDate,
      amountMin,
      amountMax,
      amountExact,
      hasReference,
      confidenceLevel,
    };

    const res = await fetch("/api/filters/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: presetNameInput.trim(),
        filter_criteria: criteria,
      }),
    });

    if (res.ok) {
      setPresetNameInput("");
      setShowSavePreset(false);
      loadMeta();
    }
  }

  function applyPreset(p: SavedFilter) {
    const c = p.filter_criteria as Record<string, string>;
    if (c.bankId !== undefined) setBankId(c.bankId);
    if (c.accountId !== undefined) setAccountId(c.accountId);
    if (c.categoryId !== undefined) setCategoryId(c.categoryId);
    if (c.txType !== undefined) setTxType((c.txType as TransactionType) || "");
    if (c.direction !== undefined) setDirection((c.direction as "debit" | "credit") || "");
    if (c.datePreset !== undefined) setDatePreset(c.datePreset);
    if (c.startDate !== undefined) setStartDate(c.startDate);
    if (c.endDate !== undefined) setEndDate(c.endDate);
    if (c.amountMin !== undefined) setAmountMin(c.amountMin);
    if (c.amountMax !== undefined) setAmountMax(c.amountMax);
    if (c.amountExact !== undefined) setAmountExact(c.amountExact);
    if (c.hasReference !== undefined) setHasReference((c.hasReference as "true" | "false") || "");
    if (c.confidenceLevel !== undefined) setConfidenceLevel((c.confidenceLevel as "low" | "high") || "");
    setPage(1);
  }

  async function handleDeletePreset(id: string) {
    await fetch(`/api/filters/presets?id=${id}`, { method: "DELETE" });
    loadMeta();
  }

  function openDetail(tx: Transaction) {
    setSelectedTx(tx);
    setEditCategoryId(tx.category_id ?? "");
    setEditNotes(tx.notes ?? "");
    setLearnRule(true);
  }

  async function handleSaveDetail() {
    if (!selectedTx) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/transactions/${selectedTx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: editCategoryId || null,
          notes: editNotes.trim() || null,
          learnRule: learnRule && editCategoryId !== (selectedTx.category_id ?? ""),
        }),
      });
      if (res.ok) {
        setSelectedTx(null);
        loadTransactions();
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/transactions/${id}`, { method: "DELETE" });
    if (res.ok) {
      setSelectedTx(null);
      loadTransactions();
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / 30));

  return (
    <AppShell title="Transactions" onQuickAdd={() => setQuickAddOpen(true)}>
      <div className="space-y-4">
        {/* Search Bar + Filter Trigger */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Indian Bank, Canara, merchant, UTR/RRN..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="Toggle advanced filters"
            className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              showFilters || activeFilterCount > 0
                ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] inline-flex items-center justify-center font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Filter Presets Bar */}
        {presets.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs pb-1 no-scrollbar">
            <span className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1">
              <Bookmark className="w-3 h-3" /> Presets:
            </span>
            {presets.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="font-medium hover:text-[var(--accent)]"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(p.id)}
                  aria-label={`Delete ${p.name}`}
                  className="text-[var(--text-tertiary)] hover:text-[var(--expense)]"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Active Filter Badges */}
        {activeFilterCount > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="text-[11px] text-[var(--text-tertiary)]">Active:</span>
            {bankId && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Bank: {banks.find((b) => b.id === bankId)?.name || "Bank"}
                <button type="button" onClick={() => setBankId("")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {accountId && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Account: {accounts.find((a) => a.id === accountId)?.name || "Account"}
                <button type="button" onClick={() => setAccountId("")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {direction && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                {direction === "debit" ? "Debits only" : "Credits only"}
                <button type="button" onClick={() => setDirection("")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {txType && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Type: {txType.replace("_", " ")}
                <button type="button" onClick={() => setTxType("")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {categoryId && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Category: {categories.find((c) => c.id === categoryId)?.name || "Category"}
                <button type="button" onClick={() => setCategoryId("")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {datePreset !== "all" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Date: {datePreset.replace("_", " ")}
                <button type="button" onClick={() => setDatePreset("all")}>
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {(amountMin || amountMax || amountExact) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                Amount: {amountExact ? `Exact ₹${amountExact}` : `₹${amountMin || "0"} - ₹${amountMax || "∞"}`}
                <button
                  type="button"
                  onClick={() => {
                    setAmountMin("");
                    setAmountMax("");
                    setAmountExact("");
                  }}
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={clearAllFilters}
              className="text-[11px] text-[var(--accent)] hover:underline ml-1 font-medium"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Advanced Filters Expandable Drawer */}
        {showFilters && (
          <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Advanced Filter Matrix
              </span>
              <button
                type="button"
                onClick={() => setShowSavePreset((v) => !v)}
                className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
              >
                <Bookmark className="w-3 h-3" /> Save as preset
              </button>
            </div>

            {/* Save Preset Row */}
            {showSavePreset && (
              <form onSubmit={handleSavePreset} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Preset name (e.g. Indian Bank High Value)"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium"
                >
                  Save Preset
                </button>
              </form>
            )}

            {/* Filter Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              {/* Bank Selector */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Bank</label>
                <select
                  value={bankId}
                  onChange={(e) => {
                    setBankId(e.target.value);
                    setAccountId("");
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="">All Banks</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Account Selector */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Account</label>
                <select
                  value={accountId}
                  onChange={(e) => {
                    setAccountId(e.target.value);
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="">All Accounts</option>
                  {accounts
                    .filter((a) => !bankId || a.bank_id === bankId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.bank_name || a.account_type.replace("_", " ")})
                      </option>
                    ))}
                </select>
              </div>

              {/* Transaction Type */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Transaction Type</label>
                <select
                  value={txType}
                  onChange={(e) => {
                    setTxType(e.target.value as TransactionType);
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  {TX_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.kind})
                    </option>
                  ))}
                </select>
              </div>

              {/* Direction */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Direction</label>
                <select
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value as "debit" | "credit" | "");
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="">All (Debits & Credits)</option>
                  <option value="debit">Debits (Money Out)</option>
                  <option value="credit">Credits (Money In)</option>
                </select>
              </div>

              {/* Date Preset */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Date Period</label>
                <select
                  value={datePreset}
                  onChange={(e) => setDatePreset(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  {DATE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Custom Date Range */}
              {datePreset === "custom" && (
                <>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">From Date</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">To Date</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                    />
                  </div>
                </>
              )}

              {/* Amount Range */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Amount Range (₹)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    placeholder="Min"
                    value={amountMin}
                    onChange={(e) => {
                      setAmountMin(e.target.value);
                      setPage(1);
                    }}
                    className="w-1/2 px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] tabular-nums"
                  />
                  <input
                    type="number"
                    placeholder="Max"
                    value={amountMax}
                    onChange={(e) => {
                      setAmountMax(e.target.value);
                      setPage(1);
                    }}
                    className="w-1/2 px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] tabular-nums"
                  />
                </div>
              </div>

              {/* Reference Check */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Transaction Reference</label>
                <select
                  value={hasReference}
                  onChange={(e) => {
                    setHasReference(e.target.value as "true" | "false" | "");
                    setPage(1);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="">Any</option>
                  <option value="true">Has UTR / RRN Reference</option>
                  <option value="false">Missing Reference</option>
                </select>
              </div>

              {/* Sort Order */}
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Sort Order</label>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as "date_desc" | "amount_desc")}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-primary)]"
                >
                  <option value="date_desc">Newest First</option>
                  <option value="amount_desc">Highest Amount First</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Transactions List */}
        {loading ? (
          <div className="space-y-2 animate-pulse">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-16 rounded-lg bg-[var(--surface-subtle)]" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="py-14 text-center border border-dashed border-[var(--border)] rounded-2xl bg-[var(--surface)] space-y-2">
            <p className="text-sm font-medium">No matching transactions found</p>
            <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
              Try broadening your filters or clearing search criteria.
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-2 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium"
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-2xl bg-[var(--surface)] overflow-hidden">
            {transactions.map((tx) => (
              <button
                key={tx.id}
                type="button"
                onClick={() => openDetail(tx)}
                className="w-full text-left p-3.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">
                      {tx.merchant_name || tx.description}
                    </span>
                    {tx.tx_type === "internal_transfer" && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 font-medium shrink-0">
                        Internal Transfer
                      </span>
                    )}
                    {tx.confidence_level === "low" && !tx.is_manual_category && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning)] shrink-0">
                        Review
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2 flex-wrap">
                    <span>{formatDateShort(tx.tx_date)}</span>
                    <span>·</span>
                    <span>{tx.category_name}</span>
                    {tx.account_name && (
                      <>
                        <span>·</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {tx.account_name}
                        </span>
                      </>
                    )}
                  </div>

                  {tx.reference_number && (
                    <div className="text-[10px] text-[var(--text-tertiary)] font-mono">
                      Ref: {tx.reference_number}
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-sm font-semibold tabular-nums ${
                      tx.direction === "credit"
                        ? "text-[var(--income)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    {tx.direction === "credit" ? "+" : "-"}
                    {formatINR(tx.amount)}
                  </div>
                  {tx.running_balance !== null && (
                    <div className="text-[10px] text-[var(--text-tertiary)] tabular-nums">
                      Bal: {formatINR(tx.running_balance)}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Pagination Bar */}
        {total > 30 && (
          <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
            <span>
              Showing {Math.min(total, (page - 1) * 30 + 1)}–{Math.min(total, page * 30)} of {total} transactions
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Transaction Detail Bottom Sheet */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40">
          <div className="w-full md:max-w-md bg-[var(--surface)] border-t md:border border-[var(--border)] rounded-t-2xl md:rounded-xl p-5 safe-bottom max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-2xl font-bold tabular-nums">
                  {selectedTx.direction === "credit" ? "+" : "-"}
                  {formatINR(selectedTx.amount)}
                </div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {formatDateFull(selectedTx.tx_date)} · {selectedTx.tx_type.replace("_", " ")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                aria-label="Close detail"
                className="p-2 -mr-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Explanation Badge */}
            {selectedTx.tx_type === "internal_transfer" ? (
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-400 space-y-1">
                <div className="font-semibold">Internal Transfer between Your Accounts</div>
                <div>
                  This transaction represents money transferred between your accounts (e.g. Indian Bank & Canara Bank). It is excluded from your combined expenses and income.
                </div>
              </div>
            ) : selectedTx.confidence_level === "low" ? (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-400">
                Needs Review: This transaction has low classification confidence. You can adjust the category below.
              </div>
            ) : null}

            <div className="space-y-3 text-xs border-t border-b border-[var(--border)] py-3">
              <div>
                <span className="text-[var(--text-secondary)] block">Account</span>
                <span className="text-sm font-medium">{selectedTx.account_name || "Bank Account"}</span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block">Merchant / Counterparty</span>
                <span className="text-sm font-medium">{selectedTx.merchant_name || selectedTx.description}</span>
              </div>
              {selectedTx.reference_number && (
                <div>
                  <span className="text-[var(--text-secondary)] block">Reference (UTR / RRN / Chq)</span>
                  <span className="font-mono text-xs">{selectedTx.reference_number}</span>
                </div>
              )}
              {selectedTx.original_narration && (
                <div>
                  <span className="text-[var(--text-secondary)] block">Original Statement Narration</span>
                  <p className="mt-0.5 text-[var(--text-primary)] font-mono text-[11px] leading-relaxed break-words bg-[var(--surface-subtle)] p-2 rounded-lg">
                    {selectedTx.original_narration}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Category
                </label>
                <select
                  value={editCategoryId}
                  onChange={(e) => setEditCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                >
                  <option value="">Uncategorised</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="Add notes..."
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => handleDelete(selectedTx.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] text-xs text-[var(--expense)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveDetail}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Sheet */}
      <QuickAddSheet
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        accounts={accounts}
        categories={categories}
        onSaved={loadTransactions}
      />
    </AppShell>
  );
}
