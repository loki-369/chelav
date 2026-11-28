import crypto from "crypto";
import { classifyTransaction, toConfidenceLevel } from "@/lib/categorizer/engine";
import { isIndianBankStatement, parseIndianBankText, type RawParseOutput } from "@/lib/parsers/indian-bank-pdf";
import { isCanaraBankStatement, parseCanaraBankText } from "@/lib/parsers/canara-bank-pdf";
import { parseGenericBankPdfText } from "@/lib/parsers/generic-pdf";
import { parseCsvBuffer, parseXlsxBuffer } from "@/lib/parsers/spreadsheet";
import { computeDedupHash } from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";
import type {
  ParsedStatementResult,
  ParsedTransaction,
  TransactionRule,
} from "@/types/finance";

export interface ExistingTransactionRef {
  id: string;
  tx_date: string;
  amount: number;
  direction: "debit" | "credit";
  reference_number: string | null;
  dedup_hash: string | null;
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

  // Build fast lookup sets for duplicate detection
  const existingByRef = new Map<string, string>();
  const existingByHash = new Map<string, string>();
  const existingByComposite = new Map<string, string>();

  for (const ex of existingTransactions) {
    if (ex.reference_number) {
      existingByRef.set(ex.reference_number.trim(), ex.id);
    }
    if (ex.dedup_hash) {
      existingByHash.set(ex.dedup_hash, ex.id);
    }
    const comp = `${ex.tx_date}|${roundMoney(Number(ex.amount)).toFixed(2)}|${ex.direction}`;
    if (!existingByComposite.has(comp)) {
      existingByComposite.set(comp, ex.id);
    }
  }

  const seenHashesInBatch = new Set<string>();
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

    // Duplicate detection
    let isDuplicate = false;
    let duplicateOfId: string | null = null;
    let duplicateReason: string | null = null;

    if (item.referenceNumber && existingByRef.has(item.referenceNumber)) {
      isDuplicate = true;
      duplicateOfId = existingByRef.get(item.referenceNumber)!;
      duplicateReason = `Matching bank reference ${item.referenceNumber}`;
    } else if (existingByHash.has(dedupHash)) {
      isDuplicate = true;
      duplicateOfId = existingByHash.get(dedupHash)!;
      duplicateReason = "Identical date, amount, direction and narration";
    } else if (seenHashesInBatch.has(dedupHash)) {
      isDuplicate = true;
      duplicateReason = "Duplicate entry within the same file";
    } else if (!item.referenceNumber) {
      const comp = `${item.txDate}|${roundMoney(item.amount).toFixed(2)}|${item.direction}`;
      if (existingByComposite.has(comp)) {
        isDuplicate = true;
        duplicateOfId = existingByComposite.get(comp)!;
        duplicateReason = "Possible duplicate (same date, amount & direction; no ref no.)";
      }
    }

    seenHashesInBatch.add(dedupHash);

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
