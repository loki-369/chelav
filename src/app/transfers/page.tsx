"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  RefreshCw,
  Undo2,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatDateShort, formatINR } from "@/lib/format";
import type {
  InternalTransferCandidate,
  Transaction,
  TransferLink,
} from "@/types/finance";

type TransferTab =
  | "confirmed"
  | "suggested"
  | "unmatched_out"
  | "unmatched_in"
  | "needs_review"
  | "rejected";

export default function TransfersPage() {
  const [activeTab, setActiveTab] = useState<TransferTab>("suggested");
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [confirmed, setConfirmed] = useState<TransferLink[]>([]);
  const [suggested, setSuggested] = useState<InternalTransferCandidate[]>([]);
  const [needsReview, setNeedsReview] = useState<InternalTransferCandidate[]>([]);
  const [unmatchedOut, setUnmatchedOut] = useState<Transaction[]>([]);
  const [unmatchedIn, setUnmatchedIn] = useState<Transaction[]>([]);
  const [rejected, setRejected] = useState<TransferLink[]>([]);
  const [summary, setSummary] = useState({
    confirmedCount: 0,
    suggestedCount: 0,
    needsReviewCount: 0,
    unmatchedOutgoingCount: 0,
    unmatchedIncomingCount: 0,
    rejectedCount: 0,
    totalVolumeMoved: 0,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/transfers");
      if (res.ok) {
        const d = await res.json();
        setConfirmed(d.confirmed ?? []);
        setSuggested(d.suggested ?? []);
        setNeedsReview(d.needsReview ?? []);
        setUnmatchedOut(d.unmatchedOutgoing ?? []);
        setUnmatchedIn(d.unmatchedIncoming ?? []);
        setRejected(d.rejected ?? []);
        setSummary(d.summary ?? summary);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAction(
    action: "confirm" | "reject" | "undo",
    fromTxId: string,
    toTxId: string,
    amount: number
  ) {
    const key = `${fromTxId}-${toTxId}`;
    setActionLoading(key);
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          fromTransactionId: fromTxId,
          toTransactionId: toTxId,
          amount,
        }),
      });
      if (res.ok) {
        await loadData();
      } else {
        const json = await res.json();
        alert(json.error || `Failed to ${action} transfer`);
      }
    } finally {
      setActionLoading(null);
    }
  }

  const tabs: { id: TransferTab; label: string; count: number }[] = [
    { id: "suggested", label: "Suggested", count: summary.suggestedCount },
    { id: "confirmed", label: "Confirmed", count: summary.confirmedCount },
    { id: "unmatched_out", label: "Unmatched Outgoing", count: summary.unmatchedOutgoingCount },
    { id: "unmatched_in", label: "Unmatched Incoming", count: summary.unmatchedIncomingCount },
    { id: "needs_review", label: "Needs Review", count: summary.needsReviewCount },
    { id: "rejected", label: "Rejected", count: summary.rejectedCount },
  ];

  return (
    <AppShell
      title="Internal Transfers"
      rightSlot={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          aria-label="Refresh transfers"
          className="p-2 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      }
    >
      <div className="space-y-6">
        {/* Header Explanation */}
        <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-medium text-sm">
              <ArrowLeftRight className="w-4 h-4 text-[var(--accent)]" />
              <span>Two-Bank Transfer Intelligence</span>
            </div>
            <span className="text-xs font-semibold tabular-nums text-[var(--accent)]">
              Volume: {formatINR(summary.totalVolumeMoved)}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            CHELAV pairs money moving between your <strong>Indian Bank</strong> and{" "}
            <strong>Canara Bank</strong> accounts. Matched transfers preserve individual bank
            balances while neutralizing combined income and expenses.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex gap-1.5 p-1 rounded-xl bg-[var(--surface-subtle)] overflow-x-auto text-xs no-scrollbar">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg font-medium whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums ${
                  activeTab === tab.id
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "bg-[var(--surface)] text-[var(--text-secondary)]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {loading ? (
          <div className="py-16 text-center text-xs text-[var(--text-secondary)]">
            Analyzing accounts and cross-bank transfers...
          </div>
        ) : (
          <div className="space-y-4">
            {/* Suggested Matches */}
            {activeTab === "suggested" && (
              suggested.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No pending suggestions"
                  description="All detected Indian Bank & Canara Bank transfers have been reviewed or confirmed."
                />
              ) : (
                suggested.map((c) => {
                  const key = `${c.fromTx.id}-${c.toTx.id}`;
                  const isProcessing = actionLoading === key;
                  return (
                    <CandidateCard
                      key={key}
                      candidate={c}
                      isProcessing={isProcessing}
                      onConfirm={() =>
                        handleAction("confirm", c.fromTx.id, c.toTx.id, c.amount)
                      }
                      onReject={() =>
                        handleAction("reject", c.fromTx.id, c.toTx.id, c.amount)
                      }
                    />
                  );
                })
              )
            )}

            {/* Confirmed Transfers */}
            {activeTab === "confirmed" && (
              confirmed.length === 0 ? (
                <EmptyState
                  icon={ArrowLeftRight}
                  title="No confirmed internal transfers yet"
                  description="When you confirm a match between Indian Bank and Canara Bank, it appears here and is excluded from combined expenses/income."
                />
              ) : (
                confirmed.map((l) => (
                  <div
                    key={l.id}
                    className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-medium">
                          Confirmed Transfer
                        </span>
                        <span className="text-xs text-[var(--text-secondary)]">
                          {l.match_reason || "Verified match"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleAction("undo", l.from_transaction_id, l.to_transaction_id, l.amount)
                        }
                        className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--expense)]"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Undo Match
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      <TxSubCard tx={l.from_transaction} title="Debited From" direction="debit" />
                      <TxSubCard tx={l.to_transaction} title="Credited To" direction="credit" />
                    </div>
                  </div>
                ))
              )
            )}

            {/* Unmatched Outgoing Transfers */}
            {activeTab === "unmatched_out" && (
              unmatchedOut.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No unmatched outgoing transfers"
                  description="All self-transfers or debits sent out have matching counterpart credits in your accounts."
                />
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--text-secondary)]">
                    These debits look like transfers or were sent to your other account, but the
                    statement containing the receiving credit has not been uploaded yet.
                  </p>
                  <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--surface)]">
                    {unmatchedOut.map((t) => (
                      <div key={t.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium">{t.account_name || "Account"}</span>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {formatDateShort(t.tx_date)}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-primary)] truncate">
                            {t.description || t.original_narration}
                          </div>
                          {t.reference_number && (
                            <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                              Ref: {t.reference_number}
                            </div>
                          )}
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-[var(--expense)]">
                          -{formatINR(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}

            {/* Unmatched Incoming Transfers */}
            {activeTab === "unmatched_in" && (
              unmatchedIn.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No unmatched incoming transfers"
                  description="No pending internal credits without a corresponding debit."
                />
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--text-secondary)]">
                    These credits indicate funds received from your own account or another bank, but
                    the statement with the originating debit has not been uploaded yet.
                  </p>
                  <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--surface)]">
                    {unmatchedIn.map((t) => (
                      <div key={t.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium">{t.account_name || "Account"}</span>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {formatDateShort(t.tx_date)}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-primary)] truncate">
                            {t.description || t.original_narration}
                          </div>
                          {t.reference_number && (
                            <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                              Ref: {t.reference_number}
                            </div>
                          )}
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-[var(--income)]">
                          +{formatINR(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}

            {/* Needs Review */}
            {activeTab === "needs_review" && (
              needsReview.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No items needing review"
                  description="No ambiguous cross-bank transfer pairs detected."
                />
              ) : (
                needsReview.map((c) => {
                  const key = `${c.fromTx.id}-${c.toTx.id}`;
                  return (
                    <CandidateCard
                      key={key}
                      candidate={c}
                      isProcessing={actionLoading === key}
                      onConfirm={() =>
                        handleAction("confirm", c.fromTx.id, c.toTx.id, c.amount)
                      }
                      onReject={() =>
                        handleAction("reject", c.fromTx.id, c.toTx.id, c.amount)
                      }
                    />
                  );
                })
              )
            )}

            {/* Rejected Matches */}
            {activeTab === "rejected" && (
              rejected.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No rejected matches"
                  description="When you reject an incorrect suggestion, CHELAV remembers it here to prevent asking again."
                />
              ) : (
                rejected.map((l) => (
                  <div
                    key={l.id}
                    className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="text-[var(--text-secondary)]">Rejected match: </span>
                      <span className="font-medium tabular-nums">{formatINR(l.amount)}</span>
                      <span className="text-[var(--text-secondary)]">
                        {" "}
                        ({l.match_reason || "Marked as external"})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleAction("undo", l.from_transaction_id, l.to_transaction_id, l.amount)
                      }
                      className="text-xs text-[var(--accent)] hover:underline"
                    >
                      Restore suggestion
                    </button>
                  </div>
                ))
              )
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

function CandidateCard({
  candidate,
  isProcessing,
  onConfirm,
  onReject,
}: {
  candidate: InternalTransferCandidate;
  isProcessing: boolean;
  onConfirm: () => void;
  onReject: () => void;
}) {
  const { fromTx, toTx, amount, confidenceScore, matchReason, dateDiffDays } = candidate;

  return (
    <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-3.5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
              confidenceScore >= 90
                ? "bg-emerald-500/10 text-emerald-400"
                : "bg-amber-500/10 text-amber-400"
            }`}
          >
            {confidenceScore}% Confidence Match
          </span>
          <span className="text-xs text-[var(--text-secondary)]">
            {dateDiffDays === 0 ? "Same day" : `${dateDiffDays}d apart`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isProcessing}
            onClick={onReject}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            Reject
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onConfirm}
            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-50"
          >
            {isProcessing ? "Confirming..." : "Confirm Internal Transfer"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <TxSubCard tx={fromTx} title="Debit (Out)" direction="debit" />
        <TxSubCard tx={toTx} title="Credit (In)" direction="credit" />
      </div>

      <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--surface-subtle)] p-2.5 rounded-lg">
        <strong>Evidence:</strong> {matchReason}
      </div>
    </div>
  );
}

function TxSubCard({
  tx,
  title,
  direction,
}: {
  tx?: Transaction;
  title: string;
  direction: "debit" | "credit";
}) {
  if (!tx) {
    return (
      <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text-secondary)]">
        {title} details unavailable
      </div>
    );
  }

  return (
    <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)] font-medium">{title}</span>
        <span className="text-[11px] text-[var(--text-secondary)]">
          {formatDateShort(tx.tx_date)}
        </span>
      </div>
      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
        {tx.account_name || "Bank Account"}
      </div>
      <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
        {tx.original_narration || tx.description}
      </div>
      {tx.reference_number && (
        <div className="text-[10px] text-[var(--text-tertiary)] font-mono truncate">
          Ref: {tx.reference_number}
        </div>
      )}
      <div
        className={`text-xs font-semibold tabular-nums pt-1 ${
          direction === "credit" ? "text-[var(--income)]" : "text-[var(--expense)]"
        }`}
      >
        {direction === "credit" ? "+" : "-"}
        {formatINR(tx.amount)}
      </div>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div className="py-12 px-4 text-center border border-dashed border-[var(--border)] rounded-2xl bg-[var(--surface)]">
      <div className="w-10 h-10 rounded-full bg-[var(--surface-subtle)] flex items-center justify-center mx-auto mb-3">
        <Icon className="w-5 h-5 text-[var(--text-secondary)]" />
      </div>
      <h3 className="text-sm font-medium mb-1">{title}</h3>
      <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
        {description}
      </p>
    </div>
  );
}
