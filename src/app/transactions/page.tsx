"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { QuickAddSheet } from "@/components/QuickAddSheet";
import { formatDateFull, formatDateShort, formatINR } from "@/lib/format";
import type { Account, Category, Transaction } from "@/types/finance";

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [month, setMonth] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [sort, setSort] = useState<"date_desc" | "amount_desc">("date_desc");
  const [showFilters, setShowFilters] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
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

  const loadMeta = useCallback(async () => {
    const [accRes, catRes] = await Promise.all([
      fetch("/api/accounts"),
      fetch("/api/categories"),
    ]);
    if (accRes.ok) {
      const d = await accRes.json();
      setAccounts(d.accounts ?? []);
    }
    if (catRes.ok) {
      const d = await catRes.json();
      setCategories(d.categories ?? []);
    }
  }, []);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "30",
        sort,
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (month) params.set("month", month);
      if (categoryId) params.set("categoryId", categoryId);
      if (accountId) params.set("accountId", accountId);

      const res = await fetch(`/api/transactions?${params.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setTransactions(d.transactions ?? []);
        setTotal(d.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, month, categoryId, accountId, sort]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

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
        {/* Search & Filter Bar */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant, narration..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="Toggle filters"
            className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
              showFilters || month || categoryId || accountId
                ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filter</span>
          </button>
        </div>

        {showFilters && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 p-3 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
              className="text-xs px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            />
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="text-xs px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setPage(1);
              }}
              className="text-xs px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "date_desc" | "amount_desc")}
              className="text-xs px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            >
              <option value="date_desc">Newest first</option>
              <option value="amount_desc">Highest amount</option>
            </select>
          </div>
        )}

        {/* List */}
        {loading ? (
          <div className="space-y-2 animate-pulse">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 rounded-lg bg-[var(--surface-subtle)]" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-[var(--border)] rounded-xl">
            <p className="text-sm text-[var(--text-secondary)]">No matching transactions found.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
            {transactions.map((tx) => (
              <button
                key={tx.id}
                type="button"
                onClick={() => openDetail(tx)}
                className="w-full text-left py-3 px-1 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/50 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">
                      {tx.merchant_name || tx.description}
                    </span>
                    {tx.confidence_level === "low" && !tx.is_manual_category && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning)] shrink-0">
                        Review
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                    {tx.category_name} · {formatDateShort(tx.tx_date)}
                    {tx.account_name ? ` · ${tx.account_name}` : ""}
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
              </button>
            ))}
          </div>
        )}

        {/* Pagination */}
        {total > 30 && (
          <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
            <span>
              Page {page} of {totalPages} ({total} records)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-md border border-[var(--border)] disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-md border border-[var(--border)] disabled:opacity-40"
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
          <div className="w-full md:max-w-md bg-[var(--surface)] border-t md:border border-[var(--border)] rounded-t-2xl md:rounded-xl p-5 safe-bottom max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              <div>
                <div className="text-xl font-semibold tabular-nums">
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
                className="p-2 -mr-2 text-[var(--text-secondary)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs border-t border-b border-[var(--border)] py-3 mb-4">
              <div>
                <span className="text-[var(--text-secondary)] block">Merchant</span>
                <span className="text-sm font-medium">{selectedTx.merchant_name || selectedTx.description}</span>
              </div>
              {selectedTx.reference_number && (
                <div>
                  <span className="text-[var(--text-secondary)] block">Reference Number</span>
                  <span className="font-mono">{selectedTx.reference_number}</span>
                </div>
              )}
              {selectedTx.original_narration && (
                <div>
                  <span className="text-[var(--text-secondary)] block">Bank Narration</span>
                  <p className="mt-0.5 text-[var(--text-primary)] leading-relaxed break-words">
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

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={learnRule}
                  onChange={(e) => setLearnRule(e.target.checked)}
                  className="rounded border-[var(--border)]"
                />
                <span>Remember this category for future &ldquo;{selectedTx.merchant_name}&rdquo; transactions</span>
              </label>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Add a note..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveDetail}
                  disabled={savingEdit}
                  className="flex-1 py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-60 cursor-pointer"
                >
                  {savingEdit ? "Saving..." : "Save changes"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(selectedTx.id)}
                  aria-label="Delete transaction"
                  className="p-2.5 rounded-lg border border-[var(--border)] text-[var(--expense)] hover:bg-[var(--expense-soft)] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
