"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Upload, CheckCircle2, AlertTriangle, FileText } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatDateShort, formatINR } from "@/lib/format";
import type {
  Account,
  Category,
  ImportBatch,
  ParsedStatementResult,
  ParsedTransaction,
} from "@/types/finance";

interface ParseResponse extends ParsedStatementResult {
  reconciliation: {
    totalInStatement: number;
    matchedExisting: number;
    missingRecords: number;
    uncertainCategories: number;
  };
}

export default function ImportPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [history, setHistory] = useState<ImportBatch[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");

  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParseResponse | null>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ParsedTransaction[]>([]);
  const [filterMode, setFilterMode] = useState<"all" | "new" | "duplicates" | "attention">("all");
  const [importing, setImporting] = useState(false);
  const [newAccountName, setNewAccountName] = useState("");
  const [creatingInlineAccount, setCreatingInlineAccount] = useState(false);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    skippedCount: number;
    duplicateCount: number;
    calculatedBalance: number;
  } | null>(null);

  const loadInitial = useCallback(async () => {
    const [accRes, catRes, histRes] = await Promise.all([
      fetch("/api/accounts"),
      fetch("/api/categories"),
      fetch("/api/import/history"),
    ]);
    if (accRes.ok) {
      const d = await accRes.json();
      const accs: Account[] = d.accounts ?? [];
      setAccounts(accs);
      if (accs.length > 0 && !selectedAccountId) {
        setSelectedAccountId(accs[0].id);
      }
    }
    if (catRes.ok) {
      const d = await catRes.json();
      setCategories(d.categories ?? []);
    }
    if (histRes.ok) {
      const d = await histRes.json();
      setHistory(d.batches ?? []);
    }
  }, [selectedAccountId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  async function handleFileSelect(file: File) {
    setError(null);
    setImportResult(null);
    setParsed(null);
    setFileName(file.name);
    setStage("Validating & extracting statement...");

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (selectedAccountId) {
        formData.append("accountId", selectedAccountId);
      }

      const res = await fetch("/api/import/parse", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to parse statement");
        setStage(null);
        return;
      }

      setParsed(json);
      setRows(json.transactions ?? []);
      if (json.resolvedAccountId) {
        setSelectedAccountId(json.resolvedAccountId);
      }
      setStage(null);
    } catch {
      setError("Network error while processing statement.");
      setStage(null);
    }
  }

  async function handleCreateDetectedAccount() {
    if (!parsed) return;
    setCreatingInlineAccount(true);
    try {
      const name = newAccountName.trim() || `${parsed.metadata.bankName} Account`;
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          bank_name: parsed.metadata.bankName,
          account_number_masked: parsed.metadata.accountNumberMasked || null,
          account_type: "bank_savings",
          opening_balance: parsed.metadata.openingBalance ?? 0,
          opening_balance_date: parsed.metadata.periodStart || null,
        }),
      });

      if (res.ok) {
        const json = await res.json();
        const acc = json.account;
        setAccounts((prev) => [...prev, acc]);
        setSelectedAccountId(acc.id);
        setNewAccountName("");
      } else {
        const errJson = await res.json();
        setError(errJson.error || "Failed to create account");
      }
    } finally {
      setCreatingInlineAccount(false);
    }
  }

  function updateRow(tempId: string, patch: Partial<ParsedTransaction>) {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  }

  function approveAllValid() {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: !r.isDuplicate,
      }))
    );
  }

  async function handleConfirmImport() {
    if (!parsed || !selectedAccountId) return;
    setImporting(true);
    setError(null);

    try {
      const res = await fetch("/api/import/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: selectedAccountId,
          fileName,
          metadata: {
            bankName: parsed.metadata.bankName,
            fileType: parsed.metadata.fileType,
            periodStart: parsed.metadata.periodStart,
            periodEnd: parsed.metadata.periodEnd,
            openingBalance: parsed.metadata.openingBalance,
            closingBalance: parsed.metadata.closingBalance,
          },
          transactions: rows.map((r) => ({
            txDate: r.txDate,
            amount: r.amount,
            direction: r.direction,
            txType: r.txType,
            merchantName: r.merchantName,
            description: r.description,
            originalNarration: r.originalNarration,
            referenceNumber: r.referenceNumber,
            runningBalance: r.runningBalance,
            suggestedCategory: r.suggestedCategory,
            confidenceScore: r.confidenceScore,
            confidenceLevel: r.confidenceLevel,
            selected: r.selected,
            isDuplicate: r.isDuplicate,
            duplicateOfId: r.duplicateOfId || null,
            duplicateReason: r.duplicateReason || null,
          })),
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save imported transactions");
        return;
      }

      setImportResult(json);
      setParsed(null);
      setRows([]);
      loadInitial();
    } catch {
      setError("Network error while confirming import.");
    } finally {
      setImporting(false);
    }
  }

  const newRows = rows.filter((r) => !r.isDuplicate);
  const duplicateRows = rows.filter((r) => r.isDuplicate);
  const attentionRows = rows.filter((r) => r.needsReview);

  const visibleRows =
    filterMode === "attention"
      ? attentionRows
      : filterMode === "new"
      ? newRows
      : filterMode === "duplicates"
      ? duplicateRows
      : rows;

  const selectedCount = rows.filter((r) => r.selected).length;

  return (
    <AppShell title="Import">
      <div className="space-y-6">
        {/* Upload Section */}
        <section className="space-y-4">
          <div>
            <h1 className="text-base font-semibold">Import your statement</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Supports Indian Bank PDF, Excel (XLSX), and CSV statements.
            </p>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">
              Target Account
            </label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full md:w-72 px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface)]"
            >
              {accounts.length === 0 && <option value="">No accounts — create one in More</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatINR(a.current_balance)})
                </option>
              ))}
            </select>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) handleFileSelect(f);
            }}
            className="border border-dashed border-[var(--border-strong)] rounded-xl p-8 text-center bg-[var(--surface)] hover:border-[var(--accent)] transition-colors cursor-pointer"
          >
            <Upload className="w-6 h-6 mx-auto text-[var(--text-secondary)] mb-2" />
            <p className="text-sm font-medium">
              Tap to select statement or drag & drop
            </p>
            <p className="text-xs text-[var(--text-tertiary)] mt-1">
              PDF, XLSX, or CSV · Max 15 MB
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelect(f);
              }}
            />
          </div>

          {stage && (
            <div className="p-3 rounded-lg bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)]">
              {stage}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-[var(--expense-soft)] text-xs text-[var(--expense)]">
              {error}
            </div>
          )}

          {importResult && (
            <div className="p-4 rounded-xl border border-[var(--income)]/30 bg-[var(--income-soft)] space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--income)]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Import complete</span>
              </div>
              <p className="text-xs text-[var(--text-primary)]">
                Imported {importResult.importedCount} transactions · Skipped{" "}
                {importResult.skippedCount} · Duplicates avoided{" "}
                {importResult.duplicateCount}
              </p>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                Updated account balance: {formatINR(importResult.calculatedBalance)}
              </p>
            </div>
          )}
        </section>

        {/* Review & Reconciliation Section */}
        {parsed && (
          <section className="space-y-4 pt-2 border-t border-[var(--border)]">
            {/* Account Detection & Linking Prompt */}
            {!selectedAccountId && (
              <div className="p-4 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)]/50 space-y-3">
                <div className="text-xs font-medium text-[var(--warning)]">
                  Account detected from statement: {parsed.metadata.bankName} {parsed.metadata.accountNumberMasked || ""}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Link this statement to an existing account, or create a new account in one click.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <option value="">Select existing account...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatINR(a.current_balance)})
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-[var(--text-tertiary)]">or</span>
                  <input
                    type="text"
                    placeholder={`e.g. ${parsed.metadata.bankName} Savings`}
                    value={newAccountName}
                    onChange={(e) => setNewAccountName(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  />
                  <button
                    type="button"
                    disabled={creatingInlineAccount}
                    onClick={handleCreateDetectedAccount}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    {creatingInlineAccount ? "Creating..." : "Create & Link Account"}
                  </button>
                </div>
              </div>
            )}

            {/* Reconciliation Summary */}
            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{parsed.metadata.bankName}</div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {parsed.metadata.periodStart || "—"} to{" "}
                    {parsed.metadata.periodEnd || "—"}
                    {parsed.metadata.accountNumberMasked
                      ? ` · ${parsed.metadata.accountNumberMasked}`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                      parsed.balanceCheck.passed
                        ? "bg-[var(--income-soft)] text-[var(--income)]"
                        : "bg-[var(--warning-soft)] text-[var(--warning)]"
                    }`}
                  >
                    {parsed.balanceCheck.passed ? "Balance Verified" : "Check Balance"}
                  </span>
                  {(parsed as any).continuity && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                        (parsed as any).continuity.status === "matched"
                          ? "bg-[var(--income-soft)] text-[var(--income)]"
                          : (parsed as any).continuity.status === "mismatch"
                            ? "bg-[var(--expense-soft)] text-[var(--expense)]"
                            : "bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      Continuity: {(parsed as any).continuity.status.toUpperCase()}
                    </span>
                  )}
                </div>
              </div>

              {(parsed as any).continuity?.message && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] text-[11px] text-[var(--text-secondary)]">
                  {(parsed as any).continuity.message}
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-[var(--border)] text-xs">
                <div>
                  <span className="text-[var(--text-secondary)] block">Opening Balance</span>
                  <span className="font-medium tabular-nums">
                    {parsed.metadata.openingBalance !== null ? formatINR(parsed.metadata.openingBalance) : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)] block">Closing Balance</span>
                  <span className="font-medium tabular-nums">
                    {parsed.metadata.closingBalance !== null ? formatINR(parsed.metadata.closingBalance) : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)] block">Credits / Debits</span>
                  <span className="font-medium tabular-nums">
                    +{formatINR(parsed.metadata.totalCredits || 0)} / -{formatINR(parsed.metadata.totalDebits || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)] block">New / Duplicates</span>
                  <span className="font-medium tabular-nums text-[var(--accent)]">
                    {parsed.reconciliation.missingRecords} new · {parsed.reconciliation.matchedExisting} dup
                  </span>
                </div>
              </div>
            </div>

            {/* Review Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterMode("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    filterMode === "all"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--text-secondary)]"
                  }`}
                >
                  All ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("new")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    filterMode === "new"
                      ? "border-[var(--income)] bg-[var(--income-soft)] text-[var(--income)]"
                      : "border-[var(--border)] text-[var(--text-secondary)]"
                  }`}
                >
                  New ({newRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("duplicates")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    filterMode === "duplicates"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border)] text-[var(--text-secondary)]"
                  }`}
                >
                  Already in ledger ({duplicateRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("attention")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    filterMode === "attention"
                      ? "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--warning)]"
                      : "border-[var(--border)] text-[var(--text-secondary)]"
                  }`}
                >
                  Needs attention ({attentionRows.length})
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={approveAllValid}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium"
                >
                  Select all valid
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing || selectedCount === 0}
                  className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {importing ? "Importing..." : `Import ${selectedCount}`}
                </button>
              </div>
            </div>

            {/* Transaction Review List */}
            <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
              {visibleRows.map((row) => (
                <div key={row.tempId} className="py-3 flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(e) =>
                      updateRow(row.tempId, { selected: e.target.checked })
                    }
                    className="mt-1 rounded border-[var(--border)]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium truncate">
                        {row.merchantName}
                      </span>
                      <span
                        className={`text-sm font-medium tabular-nums shrink-0 ${
                          row.direction === "credit"
                            ? "text-[var(--income)]"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {row.direction === "credit" ? "+" : "-"}
                        {formatINR(row.amount)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span>{formatDateShort(row.txDate)}</span>
                      <select
                        value={row.suggestedCategory}
                        onChange={(e) =>
                          updateRow(row.tempId, {
                            suggestedCategory: e.target.value,
                            confidenceLevel: "high",
                            confidenceScore: 100,
                          })
                        }
                        className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)]"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11px]">
                        {row.confidenceScore}% conf
                      </span>
                    </div>

                    {row.isDuplicate && (
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--warning)]">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{row.duplicateReason}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Import History */}
        {history.length > 0 && (
          <section className="pt-4 border-t border-[var(--border)]">
            <h2 className="text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-3">
              Import history
            </h2>
            <div className="divide-y divide-[var(--border)]">
              {history.map((b) => (
                <div
                  key={b.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{b.source_filename}</div>
                      <div className="text-[var(--text-secondary)]">
                        {b.bank_name || b.file_type.toUpperCase()} ·{" "}
                        {formatDateShort(b.created_at.slice(0, 10))}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-medium">{b.imported_count} imported</div>
                    <div className="text-[var(--text-secondary)]">
                      {b.duplicate_count} dup
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
