import {
  extractMerchantName,
  extractReferenceNumber,
  extractUpiVpa,
  maskAccountNumber,
  parseAmount,
  parseFlexibleDate,
} from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";
import type { StatementMetadata, TransactionDirection } from "@/types/finance";

export interface RawExtractedTransaction {
  txDate: string;
  amount: number;
  direction: TransactionDirection;
  merchantName: string;
  originalNarration: string;
  referenceNumber: string | null;
  runningBalance: number | null;
  upiVpa: string | null;
  suggestedCategory?: string;
  confidenceHint?: number;
  reasonHint?: string;
}

export interface RawParseOutput {
  metadata: StatementMetadata;
  transactions: RawExtractedTransaction[];
  warnings: string[];
}

const DATE_LINE_REGEX = /^(\d{2}\s+[A-Za-z]{3}\s+\d{4})\s*(.*)$/;
const AMOUNT_PAIR_REGEX =
  /(INR\s*[\d,]+\.\d{2}|-)\s*(INR\s*[\d,]+\.\d{2}|-)\s*(INR\s*[\d,]+\.\d{2})\s*$/;

const IGNORE_LINE_PATTERNS = [
  /^Date\s*Transaction Details\s*Debits\s*Credits\s*Balance$/i,
  /^Indian Bank\s*\|\s*\|\s*\d+\/\d+$/i,
  /^Ending Balance\s*INR\s*[\d,]+\.\d{2}$/i,
  /^Total\s*INR\s*[\d,]+\.\d{2}\s*INR\s*[\d,]+\.\d{2}$/i,
];

export function isIndianBankStatement(text: string): boolean {
  return (
    /ACCOUNT STATEMENT/i.test(text) &&
    /ACCOUNT DETAILS/i.test(text) &&
    (/IDIB0/i.test(text) || /Indian Bank/i.test(text) || /ACCOUNT ACTIVITY/i.test(text))
  );
}

/**
 * Parses text extracted from Indian Bank multi-page PDF statements.
 * Handles transactions whose narration wraps across page boundaries.
 */
export function parseIndianBankText(
  rawText: string,
  pageCount?: number
): RawParseOutput {
  const warnings: string[] = [];
  const normalizedText = rawText.replace(/\r\n/g, "\n");

  // Extract header metadata
  const periodMatch = normalizedText.match(
    /For period:\s*(\d{2}\s+[A-Za-z]{3}\s+\d{4})\s*-\s*(\d{2}\s+[A-Za-z]{3}\s+\d{4})/i
  );
  const holderMatch = normalizedText.match(/Account Holder Name\s*([^\n]+)/i);
  const accNoMatch = normalizedText.match(/Account Number\s*(\d+)/i);
  const openBalMatch = normalizedText.match(/Opening Balance\s*INR\s*([\d,]+\.\d{2})/i);
  const totalCreditsMatch = normalizedText.match(/Total Credits\s*\+?\s*INR\s*([\d,]+\.\d{2})/i);
  const totalDebitsMatch = normalizedText.match(/Total Debits\s*-?\s*INR\s*([\d,]+\.\d{2})/i);
  const endBalMatch = normalizedText.match(/Ending Balance\s*INR\s*([\d,]+\.\d{2})/i);

  const metadata: StatementMetadata = {
    bankName: "Indian Bank",
    bankCode: "IDIB",
    fileType: "pdf",
    accountNumberMasked: maskAccountNumber(accNoMatch?.[1]),
    accountHolder: holderMatch?.[1]?.trim() ?? null,
    currency: "INR",
    periodStart: periodMatch ? parseFlexibleDate(periodMatch[1]) : null,
    periodEnd: periodMatch ? parseFlexibleDate(periodMatch[2]) : null,
    openingBalance: openBalMatch ? parseAmount(openBalMatch[1]) : null,
    closingBalance: endBalMatch ? parseAmount(endBalMatch[1]) : null,
    totalDebits: totalDebitsMatch ? parseAmount(totalDebitsMatch[1]) : null,
    totalCredits: totalCreditsMatch ? parseAmount(totalCreditsMatch[1]) : null,
    balanceSource: openBalMatch && endBalMatch ? "explicit_statement" : "derived_running_balance",
    confidenceScore: 98,
    pageCount,
  };

  const activityIdx = normalizedText.search(/ACCOUNT ACTIVITY/i);
  const bodyText = activityIdx >= 0 ? normalizedText.slice(activityIdx) : normalizedText;
  const lines = bodyText.split("\n").map((l) => l.trim()).filter(Boolean);

  interface Block {
    dateStr: string;
    lines: string[];
  }

  const blocks: Block[] = [];
  let current: Block | null = null;

  for (const line of lines) {
    if (/^ACCOUNT ACTIVITY$/i.test(line)) continue;
    if (IGNORE_LINE_PATTERNS.some((p) => p.test(line))) continue;

    const dateMatch = line.match(DATE_LINE_REGEX);
    if (dateMatch) {
      if (current) blocks.push(current);
      current = {
        dateStr: dateMatch[1],
        lines: dateMatch[2] ? [dateMatch[2]] : [],
      };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  const transactions: RawExtractedTransaction[] = [];

  for (const block of blocks) {
    const txDate = parseFlexibleDate(block.dateStr);
    if (!txDate) {
      warnings.push(`Skipped row with invalid date: ${block.dateStr}`);
      continue;
    }

    let debit: number | null = null;
    let credit: number | null = null;
    let balance: number | null = null;
    const narrationLines: string[] = [];

    for (const l of block.lines) {
      const amtMatch = l.match(AMOUNT_PAIR_REGEX);
      if (amtMatch && debit === null && credit === null && balance === null) {
        debit = parseAmount(amtMatch[1]);
        credit = parseAmount(amtMatch[2]);
        balance = parseAmount(amtMatch[3]);
        const prefix = l.slice(0, amtMatch.index).trim();
        if (prefix) narrationLines.push(prefix);
      } else {
        narrationLines.push(l);
      }
    }

    // Fallback: sometimes pdf-parse joins amounts across lines or without trailing space
    if (debit === null && credit === null) {
      const joined = block.lines.join(" ");
      const fallbackMatch = joined.match(
        /(INR\s*[\d,]+\.\d{2}|-)\s*(INR\s*[\d,]+\.\d{2}|-)\s*(INR\s*[\d,]+\.\d{2})/
      );
      if (fallbackMatch) {
        debit = parseAmount(fallbackMatch[1]);
        credit = parseAmount(fallbackMatch[2]);
        balance = parseAmount(fallbackMatch[3]);
        const cleanedNarration = joined
          .replace(fallbackMatch[0], " ")
          .replace(/\s+/g, " ")
          .trim();
        narrationLines.length = 0;
        if (cleanedNarration) narrationLines.push(cleanedNarration);
      }
    }

    const originalNarration = narrationLines.join(" ").replace(/\s+/g, " ").trim();

    let direction: TransactionDirection;
    let amount: number;

    if (debit !== null && debit > 0 && (credit === null || credit === 0)) {
      direction = "debit";
      amount = roundMoney(debit);
    } else if (credit !== null && credit > 0 && (debit === null || debit === 0)) {
      direction = "credit";
      amount = roundMoney(credit);
    } else {
      warnings.push(`Could not determine debit/credit amount on ${block.dateStr}: ${originalNarration.slice(0, 50)}`);
      continue;
    }

    transactions.push({
      txDate,
      amount,
      direction,
      merchantName: extractMerchantName(originalNarration),
      originalNarration,
      referenceNumber: extractReferenceNumber(originalNarration),
      runningBalance: balance,
      upiVpa: extractUpiVpa(originalNarration),
    });
  }

  return { metadata, transactions, warnings };
}
