import { roundMoney } from "@/lib/format";
import type {
  Account,
  ConfidenceLevel,
  InternalTransferCandidate,
  Transaction,
  TransferLink,
  TransferMatchStatus,
} from "@/types/finance";

export interface TransferMatchResult {
  score: number;
  level: ConfidenceLevel;
  status: TransferMatchStatus;
  reason: string;
  dateDiffDays: number;
  matchedReference: string | null;
  signals: {
    exactAmount: boolean;
    referenceMatch: boolean;
    ownAccountRelation: boolean;
    directionCompatible: boolean;
    dateProximityDays: number;
    narrationKeywordMatched: boolean;
    contradictoryEvidence: boolean;
    contradictoryReason?: string;
  };
}

const SELF_TRANSFER_KEYWORDS = [
  "self",
  "to self",
  "from self",
  "own acc",
  "own account",
  "interbank",
  "internal transfer",
  "transfer to",
  "transfer from",
  "fund transfer",
];

const EXTERNAL_MERCHANT_PATTERNS = [
  "swiggy",
  "zomato",
  "amazon",
  "flipkart",
  "uber",
  "ola",
  "petrol",
  "fuel",
  "dmart",
  "supermarket",
  "hospital",
  "pharmacy",
  "cinema",
  "netflix",
  "google play",
  "irctc",
];

/**
 * Normalizes reference numbers (UTR, UPI RRN, IMPS reference) by stripping prefixes and punctuation.
 */
export function extractCleanReference(ref?: string | null, narration?: string | null): string | null {
  if (ref && ref.trim().length >= 6) {
    const clean = ref.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    if (clean.length >= 6) return clean;
  }

  if (narration) {
    // 12-digit UPI RRN pattern (e.g. UPI/123456789012 or RRN: 123456789012)
    const rrnMatch = narration.match(/(?:RRN[:\s]*|UPI\/|IMPS\/)(\d{12})/i);
    if (rrnMatch) return rrnMatch[1];

    // Standard UTR pattern (16-22 chars starting with bank code or CMS)
    const utrMatch = narration.match(/\b([A-Z]{4}[A-Z0-9]{12,18})\b/i);
    if (utrMatch) return utrMatch[1].toUpperCase();
  }

  return null;
}

/**
 * Calculates calendar day difference between two YYYY-MM-DD date strings.
 */
export function calculateDateDifferenceDays(date1: string, date2: string): number {
  const d1 = new Date(date1 + "T00:00:00Z");
  const d2 = new Date(date2 + "T00:00:00Z");
  const diffMs = Math.abs(d2.getTime() - d1.getTime());
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Checks whether the narration has strong self-transfer or other-bank transfer signals.
 */
export function evaluateNarrationSignal(
  debitTx: Transaction,
  creditTx: Transaction,
  debitAccount?: Account,
  creditAccount?: Account
): { matched: boolean; contradiction: boolean; reason?: string } {
  const debNarr = (debitTx.original_narration || debitTx.description || "").toLowerCase();
  const credNarr = (creditTx.original_narration || creditTx.description || "").toLowerCase();

  // Check for obvious external merchants
  for (const m of EXTERNAL_MERCHANT_PATTERNS) {
    if (debNarr.includes(m) || credNarr.includes(m)) {
      return {
        matched: false,
        contradiction: true,
        reason: `Narration indicates external commercial merchant (${m}).`,
      };
    }
  }

  let matched = false;

  // Keyword check
  for (const kw of SELF_TRANSFER_KEYWORDS) {
    if (debNarr.includes(kw) || credNarr.includes(kw)) {
      matched = true;
      break;
    }
  }

  // Cross bank name mentions (e.g. Indian Bank narration mentioning Canara, or Canara mentioning Indian Bank)
  const debitBank = (debitAccount?.bank_name || "").toLowerCase();
  const creditBank = (creditAccount?.bank_name || "").toLowerCase();

  if (debitBank.includes("indian") && (credNarr.includes("indian") || debNarr.includes("canara"))) {
    matched = true;
  }
  if (creditBank.includes("canara") && (debNarr.includes("canara") || credNarr.includes("indian"))) {
    matched = true;
  }

  return { matched, contradiction: false };
}

/**
 * Evaluates whether two transactions represent an internal transfer.
 * Follows the 100-point multi-signal weight specification.
 */
export function evaluateTwoBankTransfer(
  debitTx: Transaction,
  creditTx: Transaction,
  debitAccount?: Account,
  creditAccount?: Account
): TransferMatchResult {
  // 1. Mandatory direction check
  if (debitTx.direction !== "debit" || creditTx.direction !== "credit") {
    return {
      score: 0,
      level: "low",
      status: "rejected",
      reason: "Directions incompatible (requires debit from one account and credit to another).",
      dateDiffDays: 0,
      matchedReference: null,
      signals: {
        exactAmount: false,
        referenceMatch: false,
        ownAccountRelation: false,
        directionCompatible: false,
        dateProximityDays: 0,
        narrationKeywordMatched: false,
        contradictoryEvidence: true,
        contradictoryReason: "Direction mismatch",
      },
    };
  }

  // 2. Different account check (cannot transfer to the exact same account)
  if (debitTx.account_id === creditTx.account_id) {
    return {
      score: 0,
      level: "low",
      status: "rejected",
      reason: "Same account transfer not allowed.",
      dateDiffDays: 0,
      matchedReference: null,
      signals: {
        exactAmount: false,
        referenceMatch: false,
        ownAccountRelation: false,
        directionCompatible: false,
        dateProximityDays: 0,
        narrationKeywordMatched: false,
        contradictoryEvidence: true,
        contradictoryReason: "Identical source and destination account",
      },
    };
  }

  let score = 0;
  const reasons: string[] = [];

  // Compatible direction: 10 pts
  score += 10;
  reasons.push("Compatible debit/credit direction (+10)");

  // Own-account relationship: 20 pts
  // Both accounts belong to the user (e.g. Indian Bank & Canara Bank)
  const isOwnAccount = Boolean(
    debitTx.user_id === creditTx.user_id && debitAccount && creditAccount
  );
  if (isOwnAccount) {
    score += 20;
    reasons.push(`Between verified own accounts: ${debitAccount?.name} → ${creditAccount?.name} (+20)`);
  }

  // Exact amount check: 20 pts
  const exactAmount = Math.abs(debitTx.amount - creditTx.amount) < 0.001;
  if (exactAmount) {
    score += 20;
    reasons.push(`Exact amount match: ₹${roundMoney(debitTx.amount)} (+20)`);
  } else {
    // Amount difference is a contradiction
    return {
      score: 0,
      level: "low",
      status: "rejected",
      reason: `Amount mismatch: Debit ₹${debitTx.amount} vs Credit ₹${creditTx.amount}`,
      dateDiffDays: calculateDateDifferenceDays(debitTx.tx_date, creditTx.tx_date),
      matchedReference: null,
      signals: {
        exactAmount: false,
        referenceMatch: false,
        ownAccountRelation: isOwnAccount,
        directionCompatible: true,
        dateProximityDays: calculateDateDifferenceDays(debitTx.tx_date, creditTx.tx_date),
        narrationKeywordMatched: false,
        contradictoryEvidence: true,
        contradictoryReason: "Amount mismatch",
      },
    };
  }

  // Reference number comparison: 35 pts
  const debitRef = extractCleanReference(debitTx.reference_number, debitTx.original_narration);
  const creditRef = extractCleanReference(creditTx.reference_number, creditTx.original_narration);

  let referenceMatch = false;
  let matchedRefString: string | null = null;

  if (debitRef && creditRef) {
    if (debitRef === creditRef || debitRef.includes(creditRef) || creditRef.includes(debitRef)) {
      referenceMatch = true;
      matchedRefString = debitRef;
      score += 35;
      reasons.push(`Matching reference (${debitRef}) (+35)`);
    } else {
      // Both have valid references but they are different!
      reasons.push(`Different reference numbers (${debitRef} vs ${creditRef})`);
    }
  }

  // Date proximity: 10 pts
  const dateDiffDays = calculateDateDifferenceDays(debitTx.tx_date, creditTx.tx_date);
  if (dateDiffDays === 0) {
    score += 10;
    reasons.push("Same transaction date (+10)");
  } else if (dateDiffDays === 1) {
    score += 7;
    reasons.push("1 calendar day apart (+7)");
  } else if (dateDiffDays === 2) {
    score += 4;
    reasons.push("2 calendar days apart (+4)");
  } else if (dateDiffDays > 2 && !referenceMatch) {
    // Large date gap without reference evidence is weak
    reasons.push(`Date gap of ${dateDiffDays} days without reference match`);
  }

  // Narration signal check: 5 pts
  const narrResult = evaluateNarrationSignal(debitTx, creditTx, debitAccount, creditAccount);
  if (narrResult.contradiction) {
    return {
      score: 25,
      level: "low",
      status: "rejected",
      reason: narrResult.reason || "External commercial transaction identified.",
      dateDiffDays,
      matchedReference: matchedRefString,
      signals: {
        exactAmount: true,
        referenceMatch,
        ownAccountRelation: isOwnAccount,
        directionCompatible: true,
        dateProximityDays: dateDiffDays,
        narrationKeywordMatched: false,
        contradictoryEvidence: true,
        contradictoryReason: narrResult.reason,
      },
    };
  }

  if (narrResult.matched) {
    score += 5;
    reasons.push("Narration reflects self/inter-bank transfer (+5)");
  }

  // Cap score at 100
  score = Math.min(100, Math.max(0, score));

  // Determine confidence level and status
  let level: ConfidenceLevel = "low";
  let status: TransferMatchStatus = "needs_review";

  if (score >= 90) {
    level = "high";
    status = "confirmed";
  } else if (score >= 75) {
    level = "high";
    status = "suggested";
  } else if (score >= 50) {
    level = "moderate";
    status = "needs_review";
  } else {
    level = "low";
    status = "rejected";
  }

  return {
    score,
    level,
    status,
    reason: reasons.join(" · "),
    dateDiffDays,
    matchedReference: matchedRefString,
    signals: {
      exactAmount: true,
      referenceMatch,
      ownAccountRelation: isOwnAccount,
      directionCompatible: true,
      dateProximityDays: dateDiffDays,
      narrationKeywordMatched: narrResult.matched,
      contradictoryEvidence: false,
    },
  };
}

/**
 * Scans a list of transactions across accounts (e.g. Indian Bank & Canara Bank)
 * to discover all confirmed, suggested, and unmatched transfer candidates.
 */
export function findTransferCandidates(params: {
  transactions: Transaction[];
  accounts: Account[];
  existingLinks?: TransferLink[];
}): {
  confirmedCandidates: InternalTransferCandidate[];
  suggestedCandidates: InternalTransferCandidate[];
  needsReviewCandidates: InternalTransferCandidate[];
  unmatchedOutgoing: Transaction[];
  unmatchedIncoming: Transaction[];
} {
  const { transactions, accounts, existingLinks = [] } = params;

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const linkedTxIds = new Set<string>();

  existingLinks.forEach((l) => {
    if (l.status === "confirmed") {
      linkedTxIds.add(l.from_transaction_id);
      linkedTxIds.add(l.to_transaction_id);
    }
  });

  const debits = transactions.filter(
    (t) => t.direction === "debit" && !linkedTxIds.has(t.id)
  );
  const credits = transactions.filter(
    (t) => t.direction === "credit" && !linkedTxIds.has(t.id)
  );

  const confirmedCandidates: InternalTransferCandidate[] = [];
  const suggestedCandidates: InternalTransferCandidate[] = [];
  const needsReviewCandidates: InternalTransferCandidate[] = [];

  const matchedDebitIds = new Set<string>();
  const matchedCreditIds = new Set<string>();

  // Compare candidates across accounts
  for (const deb of debits) {
    for (const cred of credits) {
      if (matchedCreditIds.has(cred.id)) continue;
      if (deb.account_id === cred.account_id) continue;

      const debAcc = accountMap.get(deb.account_id);
      const credAcc = accountMap.get(cred.account_id);

      const match = evaluateTwoBankTransfer(deb, cred, debAcc, credAcc);

      if (match.score >= 50 && !match.signals.contradictoryEvidence) {
        const candidate: InternalTransferCandidate = {
          fromTx: deb,
          toTx: cred,
          amount: deb.amount,
          confidenceScore: match.score,
          confidenceLevel: match.level,
          status: match.status,
          matchReason: match.reason,
          dateDiffDays: match.dateDiffDays,
          matchedReference: match.matchedReference,
          signals: match.signals,
        };

        if (match.score >= 90) {
          confirmedCandidates.push(candidate);
          matchedDebitIds.add(deb.id);
          matchedCreditIds.add(cred.id);
          break; // move to next debit
        } else if (match.score >= 75) {
          suggestedCandidates.push(candidate);
          matchedDebitIds.add(deb.id);
          matchedCreditIds.add(cred.id);
          break;
        } else {
          needsReviewCandidates.push(candidate);
        }
      }
    }
  }

  // Identify unmatched transfers
  // Outgoing: Any debit flagged as internal_transfer or with self-transfer narration without a matching credit
  const unmatchedOutgoing = debits.filter((d) => {
    if (matchedDebitIds.has(d.id)) return false;
    const isExplicit = d.tx_type === "internal_transfer";
    const narr = (d.original_narration || d.description || "").toLowerCase();
    const hasSelfKeyword = SELF_TRANSFER_KEYWORDS.some((kw) => narr.includes(kw));
    return isExplicit || hasSelfKeyword;
  });

  // Incoming: Any credit flagged as internal_transfer or with self-transfer narration without a matching debit
  const unmatchedIncoming = credits.filter((c) => {
    if (matchedCreditIds.has(c.id)) return false;
    const isExplicit = c.tx_type === "internal_transfer";
    const narr = (c.original_narration || c.description || "").toLowerCase();
    const hasSelfKeyword = SELF_TRANSFER_KEYWORDS.some((kw) => narr.includes(kw));
    return isExplicit || hasSelfKeyword;
  });

  return {
    confirmedCandidates,
    suggestedCandidates,
    needsReviewCandidates,
    unmatchedOutgoing,
    unmatchedIncoming,
  };
}
