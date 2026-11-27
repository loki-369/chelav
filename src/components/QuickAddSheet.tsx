"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Account, Category } from "@/types/finance";

export function QuickAddSheet({
  open,
  onClose,
  accounts,
  categories,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  categories: Category[];
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<"expense" | "income" | "transfer">("expense");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId && accounts.length > 0) {
      setAccountId(accounts[0].id);
    }
    if (!toAccountId && accounts.length > 1) {
      const other = accounts.find((a) => a.id !== (accountId || accounts[0]?.id));
      if (other) setToAccountId(other.id);
    }
  }, [accounts, accountId, toAccountId]);

  if (!open) return null;

  const filteredCategories = categories.filter((c) =>
    mode === "income"
      ? c.kind === "income"
      : mode === "transfer"
        ? c.kind === "transfer"
        : c.kind === "expense"
  );

  const selectedAccount = accountId || accounts[0]?.id || "";
  const selectedToAccount =
    toAccountId && toAccountId !== selectedAccount
      ? toAccountId
      : accounts.find((a) => a.id !== selectedAccount)?.id || "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const num = Number(amount);
    if (!num || num <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }
    if (!selectedAccount) {
      setError("Create an account in More → Accounts first.");
      return;
    }
    if (!description.trim()) {
      setError("Enter a short description or merchant.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: selectedAccount,
          to_account_id: mode === "transfer" ? selectedToAccount : undefined,
          tx_date: txDate,
          amount: num,
          mode,
          category_id: categoryId || null,
          merchant_name: description.trim(),
          description: description.trim(),
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save transaction");
        return;
      }
      setAmount("");
      setDescription("");
      setNotes("");
      onSaved();
      onClose();
    } catch {
      setError("Network error while saving transaction.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40">
      <div className="w-full md:max-w-md bg-[var(--surface)] border-t md:border border-[var(--border)] rounded-t-2xl md:rounded-xl p-5 safe-bottom max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold">Add transaction</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--surface-subtle)] mb-4">
          {(["expense", "income", "transfer"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setCategoryId("");
              }}
              className={`py-2 text-xs font-medium rounded-md capitalize transition-colors ${
                mode === m
                  ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">
              Amount (INR)
            </label>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2.5 text-lg font-medium tabular-nums rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
              required
            />
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">
              Merchant / Description
            </label>
            <input
              type="text"
              placeholder={mode === "transfer" ? "Transfer to Savings" : "e.g. Tea & snacks"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">
                Date
              </label>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">
                {mode === "transfer" ? "From Account" : "Account"}
              </label>
              <select
                value={selectedAccount}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {mode === "transfer" ? (
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">
                To Account
              </label>
              <select
                value={selectedToAccount}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
              >
                {accounts
                  .filter((a) => a.id !== selectedAccount)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">Select category</option>
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">
              Notes (optional)
            </label>
            <input
              type="text"
              placeholder="Any extra context..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {error && (
            <p className="text-xs text-[var(--expense)] bg-[var(--expense-soft)] px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-60 cursor-pointer"
          >
            {saving ? "Saving..." : "Save transaction"}
          </button>
        </form>
      </div>
    </div>
  );
}
