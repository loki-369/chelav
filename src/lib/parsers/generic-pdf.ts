import {
  extractMerchantName,
  extractReferenceNumber,
  extractUpiVpa,
  parseAmount,
  parseFlexibleDate,
} from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";
import type { RawExtractedTransaction, RawParseOutput } from "@/lib/parsers/indian-bank-pdf";
import type { StatementMetadata, TransactionDirection } from "@/types/finance";

/**
 * Fallback generic text-PDF statement parser for other Indian banks
 * (HDFC, SBI, ICICI, Axis, Federal, Canara) when layout is line-based.
 */
export function parseGenericBankPdfText(
  rawText: string,
  pageCount?: number
): RawParseOutput {
  const warnings: string[] = [];
  const lines = rawText.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);

  let bankName = "Bank PDF Statement";
  if (/HDFC BANK/i.test(rawText)) bankName = "HDFC Bank";
  else if (/STATE BANK OF INDIA|SBI/i.test(rawText)) bankName = "State Bank of India";
  else if (/ICICI BANK/i.test(rawText)) bankName = "ICICI Bank";
  else if (/AXIS BANK/i.test(rawText)) bankName = "Axis Bank";
  else if (/FEDERAL BANK/i.test(rawText)) bankName = "Federal Bank";
  else if (/CANARA BANK/i.test(rawText)) bankName = "Canara Bank";

  const transactions: RawExtractedTransaction[] = [];
  const datePrefixRegex = /^(\d{2}[-/]\d{2}[-/]\d{4}|\d{2}\s+[A-Za-z]{3}\s+\d{4})\s+(.+)$/;

  for (const line of lines) {
    const m = line.match(datePrefixRegex);
    if (!m) continue;
    const txDate = parseFlexibleDate(m[1]);
    if (!txDate) continue;

    const rest = m[2];
    const amounts = rest.match(/[\d,]+\.\d{2}/g);
    if (!amounts || amounts.length === 0) continue;

    const amt = parseAmount(amounts[0]);
    if (!amt || amt <= 0) continue;

    const isCredit = /\b(CR|CREDIT|DEPOSIT)\b/i.test(rest);
    const direction: TransactionDirection = isCredit ? "credit" : "debit";
    const runningBalance = amounts.length >= 2 ? parseAmount(amounts[amounts.length - 1]) : null;
    const narration = rest.replace(/[\d,]+\.\d{2}/g, "").trim();

    transactions.push({
      txDate,
      amount: roundMoney(amt),
      direction,
      merchantName: extractMerchantName(narration),
      originalNarration: narration,
      referenceNumber: extractReferenceNumber(narration),
      runningBalance,
      upiVpa: extractUpiVpa(narration),
    });
  }

  if (transactions.length === 0) {
    warnings.push(
      "No text-based transactions could be extracted. If this is a scanned PDF, OCR support or CSV/XLSX export is recommended."
    );
  }

  const dates = transactions.map((t) => t.txDate).sort();
  const metadata: StatementMetadata = {
    bankName,
    fileType: "pdf",
    accountNumberMasked: null,
    accountHolder: null,
    currency: "INR",
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    openingBalance: null,
    closingBalance: null,
    totalDebits: roundMoney(transactions.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0)),
    totalCredits: roundMoney(transactions.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0)),
    pageCount,
  };

  return { metadata, transactions, warnings };
}
