"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Edit2, LogOut, Plus, RefreshCw, Trash2, Check, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useTheme, type ThemeMode } from "@/components/ThemeProvider";
import { createClient } from "@/lib/supabase/client";
import { formatINR } from "@/lib/format";
import type { Account, Category, TransactionRule } from "@/types/finance";

export default function MorePage() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rules, setRules] = useState<TransactionRule[]>([]);

  // New Account form
  const [accName, setAccName] = useState("");
  const [accBank, setAccBank] = useState("");
  const [accType, setAccType] = useState("bank_savings");
  const [accOpening, setAccOpening] = useState("0");
  const [savingAcc, setSavingAcc] = useState(false);
  const [errorAcc, setErrorAcc] = useState<string | null>(null);
  const [successAcc, setSuccessAcc] = useState<string | null>(null);

  // Edit Account state
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccBank, setEditAccBank] = useState("");
  const [editAccOpening, setEditAccOpening] = useState("0");
  const [savingEdit, setSavingEdit] = useState(false);

  // Reconcile state
  const [reconcilingAccId, setReconcilingAccId] = useState<string | "all" | null>(null);
  const [reconcileSuccess, setReconcileSuccess] = useState<string | null>(null);

  // New Category form
  const [catName, setCatName] = useState("");
  const [catKind, setCatKind] = useState<"expense" | "income">("expense");
  const [savingCat, setSavingCat] = useState(false);
  const [errorCat, setErrorCat] = useState<string | null>(null);
  const [successCat, setSuccessCat] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [accRes, catRes, ruleRes] = await Promise.all([
      fetch("/api/accounts"),
      fetch("/api/categories"),
      fetch("/api/rules"),
    ]);
    if (accRes.ok) {
      const d = await accRes.json();
      setAccounts(d.accounts ?? []);
    }
    if (catRes.ok) {
      const d = await catRes.json();
      setCategories(d.categories ?? []);
    }
    if (ruleRes.ok) {
      const d = await ruleRes.json();
      setRules(d.rules ?? []);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setErrorAcc(null);
    setSuccessAcc(null);
    if (!accName.trim()) {
      setErrorAcc("Please enter an account name or label.");
      return;
    }
    setSavingAcc(true);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: accName.trim(),
          bank_name: accBank.trim() || null,
          account_type: accType,
          opening_balance: Number(accOpening) || 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorAcc(data?.error || "Failed to create account. Please try again.");
        return;
      }
      setSuccessAcc(`Account "${accName.trim()}" created successfully!`);
      setAccName("");
      setAccBank("");
      setAccOpening("0");
      await loadAll();
    } catch {
      setErrorAcc("Network error occurred while creating account.");
    } finally {
      setSavingAcc(false);
    }
  }

  async function handleDeleteAccount(id: string) {
    try {
      const res = await fetch(`/api/accounts/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        alert(data?.error || "Failed to delete account");
        return;
      }
      loadAll();
    } catch {
      alert("Network error deleting account");
    }
  }

  async function handleReconcile(accountId?: string) {
    setReconcilingAccId(accountId ?? "all");
    setErrorAcc(null);
    setReconcileSuccess(null);
    try {
      const res = await fetch("/api/accounts/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorAcc(data?.error || "Failed to reconcile accounts.");
        return;
      }
      const count = data.reconciledCount ?? 1;
      const first = data.accounts?.[0];
      if (first) {
        setReconcileSuccess(
          `Reconciled ${count} account${count > 1 ? "s" : ""}. ${first.accountName} balance updated to ${formatINR(first.reconciledBalance)}.`
        );
      } else {
        setReconcileSuccess(`Reconciliation complete.`);
      }
      await loadAll();
    } catch {
      setErrorAcc("Network error occurred during reconciliation.");
    } finally {
      setReconcilingAccId(null);
    }
  }

  function handleStartEdit(a: Account) {
    setEditingAccId(a.id);
    setEditAccName(a.name);
    setEditAccBank(a.bank_name || "");
    setEditAccOpening(String(a.opening_balance ?? 0));
  }

  function handleCancelEdit() {
    setEditingAccId(null);
    setEditAccName("");
    setEditAccBank("");
    setEditAccOpening("0");
  }

  async function handleSaveEdit(id: string) {
    if (!editAccName.trim()) {
      setErrorAcc("Account name cannot be empty.");
      return;
    }
    setSavingEdit(true);
    setErrorAcc(null);
    try {
      const res = await fetch(`/api/accounts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editAccName.trim(),
          bank_name: editAccBank.trim() || null,
          opening_balance: Number(editAccOpening) || 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorAcc(data?.error || "Failed to update account.");
        return;
      }
      setSuccessAcc(`Account "${editAccName.trim()}" updated successfully.`);
      setEditingAccId(null);
      await loadAll();
    } catch {
      setErrorAcc("Network error updating account.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setErrorCat(null);
    setSuccessCat(null);
    if (!catName.trim()) {
      setErrorCat("Please enter a category name.");
      return;
    }
    setSavingCat(true);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: catName.trim(), kind: catKind }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorCat(data?.error || "Failed to create category.");
        return;
      }
      setSuccessCat(`Category "${catName.trim()}" created!`);
      setCatName("");
      await loadAll();
    } catch {
      setErrorCat("Network error while creating category.");
    } finally {
      setSavingCat(false);
    }
  }

  async function handleDeleteRule(id: string) {
    await fetch(`/api/rules?id=${id}`, { method: "DELETE" });
    loadAll();
  }

  async function handleSignOut() {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <AppShell title="More & Settings">
      <div className="space-y-8">
        {/* Accounts */}
        <section className="space-y-3 pb-6 border-b border-[var(--border)]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
              Accounts
            </h2>
            {accounts.length > 0 && (
              <button
                type="button"
                onClick={() => handleReconcile()}
                disabled={reconcilingAccId !== null}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--surface-hover)] border border-[var(--border)] hover:bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${reconcilingAccId === "all" ? "animate-spin" : ""}`}
                />
                <span>Sync / Reconcile All</span>
              </button>
            )}
          </div>

          {reconcileSuccess && (
            <div className="p-2.5 rounded-lg text-xs bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              {reconcileSuccess}
            </div>
          )}

          {accounts.length > 0 && (
            <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
              {accounts.map((a) => {
                const isEditing = editingAccId === a.id;
                const isReconcilingThis = reconcilingAccId === a.id;
                return (
                  <div key={a.id} className="py-3">
                    {isEditing ? (
                      <div className="space-y-3 p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                        <div className="text-xs font-medium text-[var(--text-secondary)]">
                          Edit Account & Opening Balance
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                              Account Name
                            </label>
                            <input
                              type="text"
                              value={editAccName}
                              onChange={(e) => setEditAccName(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--surface-hover)] border border-[var(--border)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                              Bank Name
                            </label>
                            <input
                              type="text"
                              value={editAccBank}
                              onChange={(e) => setEditAccBank(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--surface-hover)] border border-[var(--border)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                              Opening Balance (₹)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              value={editAccOpening}
                              onChange={(e) => setEditAccOpening(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--surface-hover)] border border-[var(--border)]"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleCancelEdit}
                            disabled={savingEdit}
                            className="px-2.5 py-1 text-xs rounded-md border border-[var(--border)] hover:bg-[var(--surface-hover)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(a.id)}
                            disabled={savingEdit}
                            className="px-3 py-1 text-xs font-medium rounded-md bg-[var(--brand)] text-[var(--brand-fg)] hover:opacity-90 disabled:opacity-50"
                          >
                            {savingEdit ? "Saving..." : "Save Changes"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium">{a.name}</div>
                          <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5 flex-wrap">
                            <span>{a.bank_name || a.account_type.replace("_", " ")}</span>
                            {a.account_number_masked && <span>· {a.account_number_masked}</span>}
                            <span>· Opening: {formatINR(a.opening_balance ?? 0)}</span>
                            {a.current_balance < 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                Unanchored opening balance
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`text-sm font-medium tabular-nums ${
                              a.current_balance < 0 ? "text-amber-400" : ""
                            }`}
                          >
                            {formatINR(a.current_balance)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleReconcile(a.id)}
                            disabled={reconcilingAccId !== null}
                            aria-label={`Reconcile balance for ${a.name}`}
                            title="Reconcile balance with statement snapshot"
                            className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isReconcilingThis ? "animate-spin" : ""}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(a)}
                            aria-label={`Edit ${a.name}`}
                            title="Edit account & opening balance"
                            className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAccount(a.id)}
                            aria-label={`Delete ${a.name}`}
                            className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--expense)]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {errorAcc && (
            <div className="p-2.5 rounded-lg text-xs bg-red-500/10 border border-red-500/20 text-red-400">
              {errorAcc}
            </div>
          )}

          {successAcc && (
            <div className="p-2.5 rounded-lg text-xs bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              {successAcc}
            </div>
          )}

          <form
            onSubmit={handleCreateAccount}
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-2"
          >
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Account Name / Label
              </label>
              <input
                type="text"
                placeholder="e.g. Main Account / Salary"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Bank Name (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Indian Bank, SBI, HDFC"
                value={accBank}
                onChange={(e) => setAccBank(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Account Type
              </label>
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="bank_savings">Savings Account</option>
                <option value="bank_current">Current Account</option>
                <option value="cash_wallet">Cash Wallet</option>
                <option value="credit_card">Credit Card</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Opening Balance
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={accOpening}
                  onChange={(e) => setAccOpening(e.target.value)}
                  className="w-28 px-3 py-2 text-xs tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={savingAcc}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {savingAcc ? "Adding..." : "Add"}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Custom Categories */}
        <section className="space-y-3 pb-6 border-b border-[var(--border)]">
          <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
            Custom Categories
          </h2>

          {errorCat && (
            <div className="p-2.5 rounded-lg text-xs bg-red-500/10 border border-red-500/20 text-red-400">
              {errorCat}
            </div>
          )}

          {successCat && (
            <div className="p-2.5 rounded-lg text-xs bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              {successCat}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {categories
              .filter((c) => !c.is_system)
              .map((c) => (
                <span
                  key={c.id}
                  className="text-xs px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)]"
                >
                  {c.name} ({c.kind})
                </span>
              ))}
          </div>
          <form onSubmit={handleCreateCategory} className="flex gap-2 max-w-md">
            <input
              type="text"
              placeholder="New category name"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]"
            />
            <select
              value={catKind}
              onChange={(e) => setCatKind(e.target.value as "expense" | "income")}
              className="px-2.5 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
            <button
              type="submit"
              disabled={savingCat}
              className="px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {savingCat ? "Adding..." : "Add"}
            </button>
          </form>
        </section>

        {/* Learned Transaction Rules */}
        <section className="space-y-3 pb-6 border-b border-[var(--border)]">
          <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
            Learned Categorisation Rules ({rules.length})
          </h2>
          {rules.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              When you edit a transaction&apos;s category, CHELAV remembers it here automatically.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className="py-2 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-medium">&ldquo;{r.pattern}&rdquo;</span>
                    <span className="text-[var(--text-secondary)]">
                      {" "}
                      → {r.category_name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(r.id)}
                    aria-label="Delete rule"
                    className="p-1 text-[var(--text-tertiary)] hover:text-[var(--expense)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Appearance */}
        <section className="space-y-3 pb-6 border-b border-[var(--border)]">
          <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)]">
            Theme
          </h2>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--surface-subtle)] max-w-xs">
            {(["light", "dark", "system"] as ThemeMode[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTheme(t)}
                className={`py-1.5 text-xs font-medium rounded-md capitalize ${
                  theme === t
                    ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </section>

        {/* Export & Account */}
        <section className="flex flex-wrap gap-3">
          <a
            href="/api/export"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </a>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--expense)] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </section>
      </div>
    </AppShell>
  );
}
