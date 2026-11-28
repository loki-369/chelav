import {
  extractMerchantName,
  extractReferenceNumber,
  extractUpiVpa,
  maskAccountNumber,
  parseAmount,
  parseFlexibleDate,
} from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";
import type { RawExtractedTransaction, RawParseOutput } from "@/lib/parsers/indian-bank-pdf";
import type { StatementMetadata } from "@/types/finance";

const CANARA_DATE_REGEX = /^(\d{2}[-/.]\d{2}[-/.]\d{4}|\d{2}\s+[A-Za-z]{3}\s+\d{4})\s*(.*)$/;

export function isCanaraBankStatement(text: string): boolean {
  return (
    /CANARA BANK/i.test(text) ||
    /CNRB\d{7}/i.test(text) ||
    (/Canara/i.test(text) && (/e-Passbook/i.test(text) || /Statement of Account/i.test(text)))
  );
}

/**
 * Parses Canara Bank PDF / e-passbook text extracts.
 */
export function parseCanaraBankText(
  rawText: string,
  pageCount?: number
): RawParseOutput {
  const warnings: string[] = [];
  const normalizedText = rawText.replace(/\r\n/g, "\n");

  // Metadata extraction
  const accNoMatch =
    normalizedText.match(/(?:Account\s*(?:No\.?|Number)|A\/C\s*NO\.?)\s*[:\-]?\s*(\d{10,16})/i) ||
    normalizedText.match(/\b(\d{13,14})\b/);

  const holderMatch =
    normalizedText.match(/(?:Name|Account\s*Holder(?:\s*Name)?|Customer\s*Name)\s*[:\-]?\s*([^\n\r]+)/i);

  const ifscMatch = normalizedText.match(/\b(CNRB\d{7})\b/i);

  const periodMatch =
    normalizedText.match(
      /(?:From\s*Date|From|Period)\s*[:\-]?\s*(\d{2}[-/.]\d{2}[-/.]\d{4})\s*(?:To\s*Date|To|-)\s*[:\-]?\s*(\d{2}[-/.]\d{2}[-/.]\d{4})/i
    );

  const openBalMatch =
    normalizedText.match(/(?:Opening\s*Balance|BROUGHT\s*FORWARD|B\/F)\s*[:\-]?\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d{2})/i);

  const closeBalMatch =
    normalizedText.match(/(?:Closing\s*Balance|CARRIED\s*FORWARD|C\/F)\s*[:\-]?\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d{2})/i);

  const metadata: StatementMetadata = {
    bankName: "Canara Bank",
    bankCode: ifscMatch ? ifscMatch[1].slice(0, 4).toUpperCase() : "CNRB",
    fileType: "pdf",
    accountNumberMasked: maskAccountNumber(accNoMatch?.[1]),
    accountHolder: holderMatch?.[1]?.trim() ?? null,
    currency: "INR",
    periodStart: periodMatch ? parseFlexibleDate(periodMatch[1]) : null,
    periodEnd: periodMatch ? parseFlexibleDate(periodMatch[2]) : null,
    openingBalance: openBalMatch ? parseAmount(openBalMatch[1]) : null,
    closingBalance: closeBalMatch ? parseAmount(closeBalMatch[1]) : null,
    totalDebits: null,
    totalCredits: null,
    balanceSource: openBalMatch && closeBalMatch ? "explicit_statement" : "derived_running_balance",
    confidenceScore: 98,
    pageCount,
  };

  const lines = normalizedText.split("\n").map((l) => l.trim()).filter(Boolean);
  const transactions: RawExtractedTransaction[] = [];

  let currentTx: {
    dateStr: string;
    narrationParts: string[];
    debit?: number;
    credit?: number;
    balance?: number;
  } | null = null;

  function commitCurrent() {
    if (!currentTx || (!currentTx.debit && !currentTx.credit)) return;
    const narration = currentTx.narrationParts.join(" ").replace(/\s+/g, " ").trim();
    if (!narration) return;

    const isoDate = parseFlexibleDate(currentTx.dateStr);
    if (!isoDate) return;

    const isCredit = Boolean(currentTx.credit && currentTx.credit > 0);
    const amount = roundMoney(isCredit ? currentTx.credit! : currentTx.debit!);

    transactions.push({
      txDate: isoDate,
      amount,
      direction: isCredit ? "credit" : "debit",
      merchantName: extractMerchantName(narration),
      originalNarration: narration,
      referenceNumber: extractReferenceNumber(narration),
      runningBalance: currentTx.balance ?? null,
      upiVpa: extractUpiVpa(narration),
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check if line starts with a date
    const dateMatch = line.match(CANARA_DATE_REGEX);
    if (dateMatch) {
      // Possible amounts pattern at end of line: [debit/credit] [running_balance] (e.g. 5000.00 15400.50)
      const amountMatches = line.match(/([\d,]+\.\d{2})\s*(?:(?:Cr|Dr)\s*)?([\d,]+\.\d{2})?\s*(?:Cr|Dr)?$/i);

      if (amountMatches) {
        commitCurrent();
        const dateStr = dateMatch[1];
        const remainder = line.slice(dateStr.length).trim();

        // Determine if debit or credit based on column position or markers
        const isCr = /Cr$/i.test(line) || /Deposit|Credit/i.test(remainder);
        const firstAmt = parseAmount(amountMatches[1]);
        const secondAmt = amountMatches[2] ? parseAmount(amountMatches[2]) : undefined;

        currentTx = {
          dateStr,
          narrationParts: [remainder.replace(/([\d,]+\.\d{2}).*$/, "").trim()],
          debit: isCr ? undefined : (firstAmt ?? undefined),
          credit: isCr ? (firstAmt ?? undefined) : undefined,
          balance: secondAmt ?? undefined,
        };
        continue;
      }
    }

    // Continuation line
    if (currentTx) {
      if (!/Page\s+\d+|Canara\s+Bank|Sl\s+No|Date\s+Particulars/i.test(line)) {
        currentTx.narrationParts.push(line);
      }
    }
  }

  commitCurrent();

  // If opening / closing balances were not explicitly in header, derive from transactions
  if (transactions.length > 0) {
    if (metadata.openingBalance === null && transactions[0].runningBalance !== null) {
      const first = transactions[0];
      const prevBal =
        first.direction === "credit"
          ? first.runningBalance! - first.amount
          : first.runningBalance! + first.amount;
      metadata.openingBalance = roundMoney(prevBal);
    }

    if (metadata.closingBalance === null && transactions[transactions.length - 1].runningBalance !== null) {
      metadata.closingBalance = roundMoney(transactions[transactions.length - 1].runningBalance!);
    }

    if (!metadata.periodStart) {
      metadata.periodStart = transactions[0].txDate;
    }
    if (!metadata.periodEnd) {
      metadata.periodEnd = transactions[transactions.length - 1].txDate;
    }
  }

  return {
    metadata,
    transactions,
    warnings,
  };
}
