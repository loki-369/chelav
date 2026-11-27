import { roundMoney } from "@/lib/format";
import type { ContinuityStatus, StatementSnapshot } from "@/types/finance";

export interface ContinuityEvaluation {
  status: ContinuityStatus;
  message: string;
  previousSnapshot: StatementSnapshot | null;
  differenceAmount: number;
  gapDays: number;
}

/**
 * Checks balance continuity between a newly uploaded/evaluated statement
 * and the chronologically closest existing statement snapshot for the same account.
 */
export function evaluateStatementContinuity(params: {
  accountOpeningDate?: string | null;
  accountOpeningBalance?: number;
  newStart: string; // YYYY-MM-DD
  newEnd: string; // YYYY-MM-DD
  newOpeningBalance: number;
  newClosingBalance: number;
  existingSnapshots: StatementSnapshot[];
}): ContinuityEvaluation {
  const {
    accountOpeningBalance,
    newStart,
    newEnd,
    newOpeningBalance,
    newClosingBalance,
    existingSnapshots,
  } = params;

  if (existingSnapshots.length === 0) {
    if (accountOpeningBalance !== undefined) {
      const diff = roundMoney(newOpeningBalance - accountOpeningBalance);
      if (Math.abs(diff) <= 0.01) {
        return {
          status: "matched",
          message: "Opening balance matches your initial account opening balance.",
          previousSnapshot: null,
          differenceAmount: 0,
          gapDays: 0,
        };
      }
    }
    return {
      status: "unverified",
      message: "First statement for this account. Future statements will verify continuity.",
      previousSnapshot: null,
      differenceAmount: 0,
      gapDays: 0,
    };
  }

  // Sort existing snapshots by period end ascending
  const sorted = [...existingSnapshots].sort((a, b) =>
    a.statement_period_end.localeCompare(b.statement_period_end)
  );

  // Check for duplicate or overlapping statements
  const exactOverlap = sorted.find(
    (s) => s.statement_period_start === newStart && s.statement_period_end === newEnd
  );
  if (exactOverlap) {
    return {
      status: "overlapping",
      message: `Exact period duplicate of previously imported statement (${exactOverlap.source_filename}). Transactions deduplicated.`,
      previousSnapshot: exactOverlap,
      differenceAmount: 0,
      gapDays: 0,
    };
  }

  // Find the immediate predecessor (statement that ended on or before this one started)
  const priorStatements = sorted.filter((s) => s.statement_period_end <= newStart);
  if (priorStatements.length > 0) {
    const prev = priorStatements[priorStatements.length - 1];
    const diff = roundMoney(newOpeningBalance - prev.closing_balance);
    const prevEndDate = new Date(prev.statement_period_end).getTime();
    const curStartDate = new Date(newStart).getTime();
    const gapDays = Math.max(0, Math.round((curStartDate - prevEndDate) / (1000 * 60 * 60 * 24)) - 1);

    if (Math.abs(diff) <= 0.01) {
      return {
        status: gapDays > 14 ? "gap" : "matched",
        message:
          gapDays > 14
            ? `Closing balance matched previous statement, but there is a ${gapDays}-day gap between statements.`
            : "Perfect continuity: Opening balance exactly matches previous statement closing balance.",
        previousSnapshot: prev,
        differenceAmount: 0,
        gapDays,
      };
    } else {
      return {
        status: "mismatch",
        message: `Continuity discrepancy: Opening balance (₹${newOpeningBalance}) does not match previous closing balance (₹${prev.closing_balance}) by ₹${Math.abs(diff)}.`,
        previousSnapshot: prev,
        differenceAmount: diff,
        gapDays,
      };
    }
  }

  // If this statement is older than all existing ones (e.g. uploading backlog)
  const subsequentStatements = sorted.filter((s) => s.statement_period_start >= newEnd);
  if (subsequentStatements.length > 0) {
    const next = subsequentStatements[0];
    const diff = roundMoney(next.opening_balance - newClosingBalance);
    return {
      status: Math.abs(diff) <= 0.01 ? "matched" : "mismatch",
      message:
        Math.abs(diff) <= 0.01
          ? "Continuity verified with subsequent statement."
          : `Closing balance does not match subsequent statement opening balance by ₹${Math.abs(diff)}.`,
      previousSnapshot: null,
      differenceAmount: diff,
      gapDays: 0,
    };
  }

  return {
    status: "overlapping",
    message: "Statement period partially overlaps with existing statements. Transactions deduplicated.",
    previousSnapshot: sorted[0],
    differenceAmount: 0,
    gapDays: 0,
  };
}
