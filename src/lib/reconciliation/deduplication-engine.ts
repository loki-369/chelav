import crypto from "crypto";
import { roundMoney } from "@/lib/format";
import type {
  DuplicateMatchLevel,
  DuplicateMatchResult,
  ParsedTransaction,
  StatementOverlapSummary,
  Transaction,
  TransactionDirection,
} from "@/types/finance";

export interface CandidateTransactionInput {
  tempId?: string;
  txDate: string;
  amount: number;
  direction: TransactionDirection;
  merchantName?: string | null;
  description?: string | null;
  originalNarration?: string | null;
  referenceNumber?: string | null;
  runningBalance?: number | null;
  accountId: string;
}

export interface ExistingTransactionRecord {
  id: string;
  account_id: string;
  tx_date: string;
  amount: number;
  direction: TransactionDirection;
  merchant_name?: string | null;
  description?: string | null;
  original_narration?: string | null;
  reference_number?: string | null;
  running_balance?: number | null;
  dedup_hash?: string | null;
}

/**
 * Normalizes banking reference numbers (UPI RRN, IMPS UTR, NEFT, Cheque)
 * by stripping non-alphanumeric noise and standardizing prefixes.
 */
export function normalizeBankReference(ref?: string | null): string | null {
  if (!ref) return null;
  const clean = ref.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (clean.length < 2) return null;

  // Strip leading standard protocol tags if attached
  const stripped = clean.replace(/^(?:UPI|IMPS|NEFT|RTGS|RRN)/i, "");
  return stripped.length >= 2 ? stripped : clean;
}

/**
 * Strips statement-specific boilerplate noise, branch signatures, and formatting artifacts
 * to compare the underlying semantic transaction event.
 */
export function normalizeCoreNarration(narration?: string | null): string {
  if (!narration) return "";

  let s = narration.toLowerCase();

  // Strip common Indian banking narration noise
  s = s.replace(/branch\s*:\s*atm\s*service\s*branch/g, " ");
  s = s.replace(/atm\s*service\s*branch/g, " ");
  s = s.replace(/no\s*remarks?/g, " ");
  s = s.replace(/paid\s*via\s*supermoney/g, " ");
  s = s.replace(/upi\s*intent/g, " ");
  s = s.replace(/\/upi\/\d+/g, " ");
  s = s.replace(/bna\s*seq\s*no\s*\d+/g, " ");
  s = s.replace(/tran\s*date\s*-\s*\(mmdd\)\s*\d+/g, " ");
  s = s.replace(/tran\s*time\s*-\s*\(hhmmss\)\s*\d+/g, " ");
  s = s.replace(/atm\s*id\s*[a-z0-9]+/g, " ");
  s = s.replace(/xxxxx\d+/g, " "); // masked card/account numbers

  // Keep alphanumeric tokens only
  return s
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes deterministic canonical hash incorporating account ID, date, amount,
 * direction, and normalized reference (or normalized core narration).
 */
export function computeCanonicalDedupHash(params: {
  accountId: string;
  txDate: string;
  amount: number;
  direction: TransactionDirection;
  referenceNumber?: string | null;
  narration?: string | null;
  runningBalance?: number | null;
}): string {
  const { accountId, txDate, amount, direction, referenceNumber, narration, runningBalance } = params;
  const amtStr = roundMoney(amount).toFixed(2);
  const cleanRef = normalizeBankReference(referenceNumber);

  let key: string;
  if (cleanRef) {
    key = `${accountId}|${txDate}|${amtStr}|${direction}|REF:${cleanRef}`;
  } else if (runningBalance !== null && runningBalance !== undefined) {
    const balStr = roundMoney(runningBalance).toFixed(2);
    key = `${accountId}|${txDate}|${amtStr}|${direction}|BAL:${balStr}|NAR:${normalizeCoreNarration(narration).slice(0, 40)}`;
  } else {
    key = `${accountId}|${txDate}|${amtStr}|${direction}|NAR:${normalizeCoreNarration(narration).slice(0, 60)}`;
  }

  return crypto.createHash("sha256").update(key).digest("hex");
}

/**
 * Multi-Signal duplicate evaluator for comparing an imported candidate against an existing ledger record.
 */
export function evaluateTransactionDuplicate(
  candidate: CandidateTransactionInput,
  existingTx: ExistingTransactionRecord
): DuplicateMatchResult {
  const matchedSignals = {
    sameAccount: candidate.accountId === existingTx.account_id,
    sameDirection: candidate.direction === existingTx.direction,
    exactAmount: Math.abs(candidate.amount - existingTx.amount) < 0.005,
    exactReference: false,
    sameDate: candidate.txDate === existingTx.tx_date,
    normalizedNarrationMatch: false,
    runningBalanceMatch: false,
    contradictoryEvidence: false,
  };

  // 1. Mandatory Account Match: Cross-bank or cross-account records are NEVER duplicates!
  if (!matchedSignals.sameAccount) {
    return {
      isDuplicate: false,
      matchLevel: "none",
      confidenceScore: 0,
      existingTransactionId: null,
      reason: "Different bank accounts (cross-account transfers are separate ledger entries).",
      matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
    };
  }

  // 2. Mandatory Direction Match: Debit cannot duplicate Credit
  if (!matchedSignals.sameDirection) {
    return {
      isDuplicate: false,
      matchLevel: "none",
      confidenceScore: 0,
      existingTransactionId: null,
      reason: "Direction mismatch (Debit vs Credit).",
      matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
    };
  }

  // 3. Exact Amount Match
  if (!matchedSignals.exactAmount) {
    return {
      isDuplicate: false,
      matchLevel: "none",
      confidenceScore: 0,
      existingTransactionId: null,
      reason: `Amount mismatch (₹${candidate.amount} vs ₹${existingTx.amount}).`,
      matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
    };
  }

  let score = 25; // Base score for same account, same direction, exact amount
  const reasons: string[] = ["Account, direction, and exact amount match (+25)"];

  // 4. Bank Reference Comparison (Strongest Signal)
  const candRef = normalizeBankReference(candidate.referenceNumber);
  const existRef = normalizeBankReference(existingTx.reference_number);

  if (candRef && existRef) {
    if (candRef === existRef || candRef.includes(existRef) || existRef.includes(candRef)) {
      matchedSignals.exactReference = true;
      score += 45;
      reasons.push(`Exact bank reference match (${candRef}) (+45)`);
    } else {
      // Both have distinct valid references!
      // This is proof of TWO GENUINE DISTINCT TRANSACTIONS (e.g. multiple ₹30 UPI transfers to Rahil on same date)
      return {
        isDuplicate: false,
        matchLevel: "none",
        confidenceScore: 10,
        existingTransactionId: null,
        reason: `Distinct bank references (${candRef} vs ${existRef}). Legitimate separate transaction.`,
        matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
      };
    }
  }

  // 5. Date Comparison
  const d1 = new Date(candidate.txDate + "T00:00:00Z").getTime();
  const d2 = new Date(existingTx.tx_date + "T00:00:00Z").getTime();
  const dayDiff = Math.abs(d2 - d1) / (1000 * 60 * 60 * 24);

  if (dayDiff === 0) {
    matchedSignals.sameDate = true;
    score += 25;
    reasons.push("Exact same transaction date (+25)");
  } else if (dayDiff === 1 && matchedSignals.exactReference) {
    // 1-day value date vs booking date variance with verified reference
    score += 15;
    reasons.push("1-day settlement date variance with matching reference (+15)");
  } else if (dayDiff > 1 && !matchedSignals.exactReference) {
    // Large date gap without reference is not a duplicate
    return {
      isDuplicate: false,
      matchLevel: "none",
      confidenceScore: 15,
      existingTransactionId: null,
      reason: `Date difference of ${dayDiff} days without reference evidence.`,
      matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
    };
  }

  // 6. Running Balance Comparison (Supporting Signal)
  if (
    candidate.runningBalance !== null &&
    candidate.runningBalance !== undefined &&
    existingTx.running_balance !== null &&
    existingTx.running_balance !== undefined
  ) {
    if (Math.abs(candidate.runningBalance - existingTx.running_balance) < 0.01) {
      matchedSignals.runningBalanceMatch = true;
      score += 20;
      reasons.push(`Matching post-transaction balance: ₹${candidate.runningBalance} (+20)`);
    } else if (matchedSignals.sameDate && !matchedSignals.exactReference) {
      // Same date, same amount, but distinct running balances prove they are consecutive separate payments!
      return {
        isDuplicate: false,
        matchLevel: "none",
        confidenceScore: 15,
        existingTransactionId: null,
        reason: `Distinct running balance (₹${candidate.runningBalance} vs ₹${existingTx.running_balance}). Proves separate consecutive payments.`,
        matchedSignals: { ...matchedSignals, contradictoryEvidence: true },
      };
    }
  }

  // 7. Normalized Narration Comparison
  const candNarrNorm = normalizeCoreNarration(candidate.originalNarration || candidate.description);
  const existNarrNorm = normalizeCoreNarration(existingTx.original_narration || existingTx.description);

  if (candNarrNorm && existNarrNorm) {
    if (candNarrNorm === existNarrNorm || candNarrNorm.includes(existNarrNorm) || existNarrNorm.includes(candNarrNorm)) {
      matchedSignals.normalizedNarrationMatch = true;
      score += 10;
      reasons.push("Normalized core narration matches (+10)");
    } else {
      // Check merchant name similarity
      const m1 = (candidate.merchantName || "").toLowerCase().trim();
      const m2 = (existingTx.merchant_name || "").toLowerCase().trim();
      if (m1 && m2 && (m1.includes(m2) || m2.includes(m1))) {
        matchedSignals.normalizedNarrationMatch = true;
        score += 8;
        reasons.push(`Merchant identity matches (${m1}) (+8)`);
      }
    }
  }

  score = Math.min(100, Math.max(0, score));

  let matchLevel: DuplicateMatchLevel = "none";
  let isDuplicate = false;

  if (score >= 90) {
    matchLevel = "exact";
    isDuplicate = true;
  } else if (score >= 75) {
    matchLevel = "strong_probable";
    isDuplicate = true;
  } else if (score >= 50) {
    matchLevel = "ambiguous";
    isDuplicate = false; // Ambiguous is held for review, not blindly marked duplicate
  } else {
    matchLevel = "none";
    isDuplicate = false;
  }

  return {
    isDuplicate,
    matchLevel,
    confidenceScore: score,
    existingTransactionId: existingTx.id,
    reason: reasons.join(" · "),
    matchedSignals,
  };
}

/**
 * Deduplicates an entire parsed statement batch against existing database ledger records.
 * Identifies:
 * 1. Already existing ledger transactions (preserves evidence & updates provenance)
 * 2. Genuinely new transactions to insert
 * 3. Ambiguous matches requiring user review
 * 4. Inter-statement overlap statistics
 */
export function matchStatementBatch(params: {
  accountId: string;
  statementPeriodStart?: string | null;
  statementPeriodEnd?: string | null;
  extractedTransactions: ParsedTransaction[];
  existingLedgerTransactions: ExistingTransactionRecord[];
}): {
  processedTransactions: (ParsedTransaction & {
    duplicateMatch?: DuplicateMatchResult;
  })[];
  overlapSummary: StatementOverlapSummary;
  newCount: number;
  existingMatchedCount: number;
  ambiguousCount: number;
} {
  const { accountId, statementPeriodStart, statementPeriodEnd, extractedTransactions, existingLedgerTransactions } = params;

  // Filter existing ledger records to this specific account
  const accountLedger = existingLedgerTransactions.filter((tx) => tx.account_id === accountId);

  // Fast lookups by reference, dedup_hash, and date+amount
  const ledgerByRef = new Map<string, ExistingTransactionRecord>();
  const ledgerByHash = new Map<string, ExistingTransactionRecord>();
  const ledgerByDateAmt = new Map<string, ExistingTransactionRecord[]>();

  for (const tx of accountLedger) {
    const cleanRef = normalizeBankReference(tx.reference_number);
    if (cleanRef) {
      ledgerByRef.set(cleanRef, tx);
    }
    if (tx.dedup_hash) {
      ledgerByHash.set(tx.dedup_hash, tx);
    }
    const dateAmtKey = `${tx.tx_date}|${roundMoney(Number(tx.amount)).toFixed(2)}|${tx.direction}`;
    const list = ledgerByDateAmt.get(dateAmtKey) ?? [];
    list.push(tx);
    ledgerByDateAmt.set(dateAmtKey, list);
  }

  const matchedExistingTxIds = new Set<string>();
  const seenBatchKeys = new Set<string>();

  const processedTransactions: (ParsedTransaction & { duplicateMatch?: DuplicateMatchResult })[] = [];
  let existingMatchedCount = 0;
  let ambiguousCount = 0;
  let newCount = 0;

  for (const cand of extractedTransactions) {
    const candInput: CandidateTransactionInput = {
      tempId: cand.tempId,
      txDate: cand.txDate,
      amount: cand.amount,
      direction: cand.direction,
      merchantName: cand.merchantName,
      description: cand.description,
      originalNarration: cand.originalNarration,
      referenceNumber: cand.referenceNumber,
      runningBalance: cand.runningBalance,
      accountId,
    };

    let bestMatch: DuplicateMatchResult | null = null;

    // 1. Check exact reference lookup
    const candRef = normalizeBankReference(cand.referenceNumber);
    if (candRef && ledgerByRef.has(candRef)) {
      const matchCandidate = ledgerByRef.get(candRef)!;
      const res = evaluateTransactionDuplicate(candInput, matchCandidate);
      if (res.isDuplicate || res.matchLevel === "exact") {
        bestMatch = res;
      }
    }

    // 2. Check candidate pool matching same date + amount + direction
    if (!bestMatch) {
      const dateAmtKey = `${cand.txDate}|${roundMoney(cand.amount).toFixed(2)}|${cand.direction}`;
      const candidatesOnDate = ledgerByDateAmt.get(dateAmtKey) ?? [];

      for (const exTx of candidatesOnDate) {
        // Skip if this existing transaction was already paired to another candidate in this batch
        if (matchedExistingTxIds.has(exTx.id)) continue;

        const res = evaluateTransactionDuplicate(candInput, exTx);
        if (res.isDuplicate) {
          bestMatch = res;
          break;
        } else if (res.matchLevel === "ambiguous" && (!bestMatch || res.confidenceScore > bestMatch.confidenceScore)) {
          bestMatch = res;
        }
      }
    }

    // 3. Intra-batch duplicate detection (duplicate row inside the same file)
    const batchKey = candRef
      ? `REF:${candRef}`
      : `${cand.txDate}|${roundMoney(cand.amount).toFixed(2)}|${cand.direction}|${cand.runningBalance ?? normalizeCoreNarration(cand.originalNarration)}`;

    const isIntraBatchDuplicate = seenBatchKeys.has(batchKey);
    seenBatchKeys.add(batchKey);

    if (bestMatch && (bestMatch.isDuplicate || bestMatch.matchLevel === "exact" || bestMatch.matchLevel === "strong_probable")) {
      existingMatchedCount++;
      matchedExistingTxIds.add(bestMatch.existingTransactionId!);
      processedTransactions.push({
        ...cand,
        isDuplicate: true,
        duplicateOfId: bestMatch.existingTransactionId,
        duplicateReason: bestMatch.reason,
        selected: false, // Do not re-insert by default
        needsReview: false,
        duplicateMatch: bestMatch,
      });
    } else if (bestMatch && bestMatch.matchLevel === "ambiguous") {
      ambiguousCount++;
      processedTransactions.push({
        ...cand,
        isDuplicate: false,
        duplicateOfId: bestMatch.existingTransactionId,
        duplicateReason: bestMatch.reason,
        selected: false,
        needsReview: true,
        duplicateMatch: bestMatch,
      });
    } else if (isIntraBatchDuplicate) {
      existingMatchedCount++;
      processedTransactions.push({
        ...cand,
        isDuplicate: true,
        duplicateOfId: null,
        duplicateReason: "Duplicate transaction row within the same statement file",
        selected: false,
        needsReview: false,
      });
    } else {
      newCount++;
      processedTransactions.push({
        ...cand,
        isDuplicate: false,
        duplicateOfId: null,
        duplicateReason: null,
        selected: true, // Newly discovered transaction
        needsReview: cand.confidenceLevel === "low",
      });
    }
  }

  const totalExtracted = extractedTransactions.length;
  const exactOverlapRatio = totalExtracted > 0 ? roundMoney((existingMatchedCount / totalExtracted) * 100) : 0;

  return {
    processedTransactions,
    overlapSummary: {
      totalExtracted,
      existingMatched: existingMatchedCount,
      newToInsert: newCount,
      ambiguousCount,
      exactOverlapRatio,
      periodStart: statementPeriodStart ?? null,
      periodEnd: statementPeriodEnd ?? null,
    },
    newCount,
    existingMatchedCount,
    ambiguousCount,
  };
}
