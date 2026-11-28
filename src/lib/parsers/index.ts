import crypto from "crypto";
import { classifyTransaction, toConfidenceLevel } from "@/lib/categorizer/engine";
import { isIndianBankStatement, parseIndianBankText, type RawParseOutput } from "@/lib/parsers/indian-bank-pdf";
import { isCanaraBankStatement, parseCanaraBankText } from "@/lib/parsers/canara-bank-pdf";
import { parseGenericBankPdfText } from "@/lib/parsers/generic-pdf";
import { parseCsvBuffer, parseXlsxBuffer } from "@/lib/parsers/spreadsheet";
import { computeDedupHash } from "@/lib/parsers/normalizer";
import {
  evaluateTransactionDuplicate,
  normalizeBankReference,
  normalizeCoreNarration,
  type ExistingTransactionRecord,
} from "@/lib/reconciliation/deduplication-engine";
import { roundMoney } from "@/lib/format";
import type {
  ParsedStatementResult,
  ParsedTransaction,
  TransactionRule,
} from "@/types/finance";

export interface ExistingTransactionRef {
  id: string;
  account_id?: string;
  tx_date: string;
  amount: number;
  direction: "debit" | "credit";
  merchant_name?: string | null;
  description?: string | null;
  original_narration?: string | null;
  reference_number: string | null;
  running_balance?: number | null;
  dedup_hash?: string | null;
}

export interface CandidateAccount {
  id: string;
  name: string;
  bank_name?: string | null;
  bank_id?: string | null;
  account_number_masked?: string | null;
}

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15MB

export async function parseStatementFile(params: {
  buffer: Buffer;
  fileName: string;
  userRules?: TransactionRule[];
  categoryMap?: Map<string, string>;
  existingTransactions?: ExistingTransactionRef[];
  candidateAccounts?: CandidateAccount[];
}): Promise<ParsedStatementResult> {
  const {
    buffer,
    fileName,
    userRules = [],
    categoryMap,
    existingTransactions = [],
    candidateAccounts = [],
  } = params;

  if (buffer.byteLength === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error("File exceeds maximum allowed size of 15 MB.");
  }

  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  let raw: RawParseOutput;

  if (ext === "pdf") {
    const pdfParseModule = await import("pdf-parse");
    const pdfParse = pdfParseModule.default ?? pdfParseModule;
    const pdfData = await pdfParse(buffer);
    const text = pdfData.text || "";

    if (text.trim().length < 20) {
      throw new Error(
        "This PDF appears to be scanned or image-only with no selectable text. Please upload a text-based PDF or export as XLSX/CSV."
      );
    }

    if (isIndianBankStatement(text)) {
      raw = parseIndianBankText(text, pdfData.numpages);
    } else if (isCanaraBankStatement(text)) {
      raw = parseCanaraBankText(text, pdfData.numpages);
    } else {
      raw = parseGenericBankPdfText(text, pdfData.numpages);
    }
  } else if (ext === "xlsx" || ext === "xls") {
    raw = parseXlsxBuffer(buffer, fileName);
  } else if (ext === "csv") {
    raw = parseCsvBuffer(buffer);
  } else {
    throw new Error(`Unsupported file format ".${ext}". Supported formats: PDF, XLSX, CSV.`);
  }

  // Build lookup structures for multi-signal duplicate detection
  const ledgerByRef = new Map<string, ExistingTransactionRef>();
  const ledgerByHash = new Map<string, ExistingTransactionRef>();
  const ledgerByDateAmt = new Map<string, ExistingTransactionRef[]>();

  for (const ex of existingTransactions) {
    const cleanRef = normalizeBankReference(ex.reference_number);
    if (cleanRef) {
      ledgerByRef.set(cleanRef, ex);
    }
    if (ex.dedup_hash) {
      ledgerByHash.set(ex.dedup_hash, ex);
    }
    const comp = `${ex.tx_date}|${roundMoney(Number(ex.amount)).toFixed(2)}|${ex.direction}`;
    const list = ledgerByDateAmt.get(comp) ?? [];
    list.push(ex);
    ledgerByDateAmt.set(comp, list);
  }

  const matchedExistingIds = new Set<string>();
  const seenBatchKeys = new Set<string>();
  const transactions: ParsedTransaction[] = [];

  for (let i = 0; i < raw.transactions.length; i++) {
    const item = raw.transactions[i];
    const dedupHash = computeDedupHash({
      txDate: item.txDate,
      amount: item.amount,
      direction: item.direction,
      referenceNumber: item.referenceNumber,
      narration: item.originalNarration,
    });

    const classification = classifyTransaction({
      merchantName: item.merchantName,
      narration: item.originalNarration,
      direction: item.direction,
      upiVpa: item.upiVpa,
      userRules,
      categoryMap,
    });

    // Respect spreadsheet's pre-suggested category if it's high confidence and no user rule matched
    const useHint =
      item.suggestedCategory &&
      classification.confidenceScore < 98 &&
      (item.confidenceHint ?? 0) >= 85;

    const suggestedCategory = useHint
      ? item.suggestedCategory!
      : classification.suggestedCategory;

    const confidenceScore = useHint
      ? item.confidenceHint!
      : classification.confidenceScore;

    const confidenceLevel = toConfidenceLevel(confidenceScore);
    const reason = useHint && item.reasonHint ? item.reasonHint : classification.reason;

    // Multi-signal duplicate detection
    let isDuplicate = false;
    let duplicateOfId: string | null = null;
    let duplicateReason: string | null = null;

    const cleanRef = normalizeBankReference(item.referenceNumber);

    // 1. Exact reference match in ledger
    if (cleanRef && ledgerByRef.has(cleanRef)) {
      const match = ledgerByRef.get(cleanRef)!;
      if (match.direction === item.direction && Math.abs(match.amount - item.amount) < 0.005) {
        isDuplicate = true;
        duplicateOfId = match.id;
        duplicateReason = `Exact bank reference match (${cleanRef})`;
        matchedExistingIds.add(match.id);
      }
    }

    // 2. Hash match
    if (!isDuplicate && ledgerByHash.has(dedupHash)) {
      const match = ledgerByHash.get(dedupHash)!;
      if (!matchedExistingIds.has(match.id)) {
        isDuplicate = true;
        duplicateOfId = match.id;
        duplicateReason = "Exact date, amount, direction and narration match";
        matchedExistingIds.add(match.id);
      }
    }

    // 3. Composite multi-signal match (same date + amount + direction)
    if (!isDuplicate) {
      const comp = `${item.txDate}|${roundMoney(item.amount).toFixed(2)}|${item.direction}`;
      const candidates = ledgerByDateAmt.get(comp) ?? [];

      for (const ex of candidates) {
        if (matchedExistingIds.has(ex.id)) continue;
        const evalRes = evaluateTransactionDuplicate(
          {
            txDate: item.txDate,
            amount: item.amount,
            direction: item.direction,
            merchantName: item.merchantName,
            description: item.merchantName,
            originalNarration: item.originalNarration,
            referenceNumber: item.referenceNumber,
            runningBalance: item.runningBalance,
            accountId: ex.account_id || "acc_same",
          },
          {
            id: ex.id,
            account_id: ex.account_id || "acc_same",
            tx_date: ex.tx_date,
            amount: Number(ex.amount),
            direction: ex.direction,
            merchant_name: ex.merchant_name,
            description: ex.description,
            original_narration: ex.original_narration,
            reference_number: ex.reference_number,
            running_balance: ex.running_balance,
            dedup_hash: ex.dedup_hash,
          }
        );

        if (evalRes.isDuplicate) {
          isDuplicate = true;
          duplicateOfId = ex.id;
          duplicateReason = evalRes.reason;
          matchedExistingIds.add(ex.id);
          break;
        }
      }
    }

    // 4. Intra-batch duplicate check
    const batchKey = cleanRef
      ? `REF:${cleanRef}`
      : `${item.txDate}|${roundMoney(item.amount).toFixed(2)}|${item.direction}|${item.runningBalance !== null && item.runningBalance !== undefined ? `BAL:${item.runningBalance}` : `NAR:${normalizeCoreNarration(item.originalNarration).slice(0, 40)}`}`;

    if (!isDuplicate && seenBatchKeys.has(batchKey)) {
      isDuplicate = true;
      duplicateReason = "Duplicate entry within the same statement file";
    }
    seenBatchKeys.add(batchKey);

    const needsReview = isDuplicate || confidenceLevel === "low";

    transactions.push({
      tempId: crypto.randomUUID(),
      txDate: item.txDate,
      amount: item.amount,
      direction: item.direction,
      txType: classification.txType,
      merchantName: item.merchantName,
      description: item.merchantName,
      originalNarration: item.originalNarration,
      referenceNumber: item.referenceNumber,
      runningBalance: item.runningBalance,
      suggestedCategory,
      confidenceScore,
      confidenceLevel,
      classificationReason: reason,
      upiVpa: item.upiVpa,
      isDuplicate,
      duplicateOfId,
      duplicateReason,
      needsReview,
      selected: !isDuplicate,
    });
  }

  // Validate running balances and opening/closing balance math
  let discrepanciesCount = 0;
  let running = raw.metadata.openingBalance;

  if (running !== null) {
    for (const tx of transactions) {
      running = roundMoney(
        running + (tx.direction === "credit" ? tx.amount : -tx.amount)
      );
      if (tx.runningBalance !== null && Math.abs(running - tx.runningBalance) > 0.01) {
        discrepanciesCount++;
        running = tx.runningBalance; // resync to bank balance to isolate discrepancy
      }
    }
  }

  const totalCredits = roundMoney(
    transactions.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0)
  );
  const totalDebits = roundMoney(
    transactions.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0)
  );

  const expectedEndingBalance =
    raw.metadata.openingBalance !== null
      ? roundMoney(raw.metadata.openingBalance + totalCredits - totalDebits)
      : null;

  const actualEndingBalance = raw.metadata.closingBalance;
  const differenceAmount =
    expectedEndingBalance !== null && actualEndingBalance !== null
      ? roundMoney(actualEndingBalance - expectedEndingBalance)
      : 0;

  const balanceMatched =
    expectedEndingBalance === null ||
    actualEndingBalance === null ||
    Math.abs(differenceAmount) <= 0.01;

  // Intelligent Account Matching
  let matchedAccountId: string | null = null;
  let matchedBankId: string | null = null;
  let confidence: "exact_account_number" | "bank_name_only" | "none" = "none";

  if (candidateAccounts.length > 0) {
    if (raw.metadata.accountNumberMasked) {
      const match = candidateAccounts.find(
        (a) => a.account_number_masked && a.account_number_masked.endsWith(raw.metadata.accountNumberMasked!.slice(-4))
      );
      if (match) {
        matchedAccountId = match.id;
        matchedBankId = match.bank_id || null;
        confidence = "exact_account_number";
      }
    }

    if (!matchedAccountId && raw.metadata.bankName) {
      const bname = raw.metadata.bankName.toLowerCase();
      const match = candidateAccounts.find(
        (a) => (a.bank_name && bname.includes(a.bank_name.toLowerCase())) || (a.name && bname.includes(a.name.toLowerCase()))
      );
      if (match) {
        matchedAccountId = match.id;
        matchedBankId = match.bank_id || null;
        confidence = "bank_name_only";
      }
    }
  }

  return {
    metadata: {
      ...raw.metadata,
      totalDebits: raw.metadata.totalDebits ?? totalDebits,
      totalCredits: raw.metadata.totalCredits ?? totalCredits,
    },
    transactions,
    warnings: raw.warnings,
    balanceCheck: {
      passed: balanceMatched && discrepanciesCount === 0,
      expectedEndingBalance,
      actualEndingBalance,
      discrepanciesCount,
      differenceAmount,
      source: raw.metadata.balanceSource || (raw.metadata.openingBalance !== null ? "explicit_statement" : "derived_arithmetic"),
    },
    detectedAccountMatch: {
      matchedAccountId,
      matchedBankId,
      confidence,
    },
  };
}
