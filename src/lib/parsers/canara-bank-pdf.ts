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

const CANARA_DATE_REGEX = /^(\d{2}[-/.]\d{2}[-/.]\d{4}|\d{2}[-/.\s][A-Za-z]{3}[-/.\s]\d{4})(?!\d)/i;

export function isCanaraBankStatement(text: string): boolean {
  return (
    /CANARA BANK/i.test(text) ||
    /CNRB\d{7}/i.test(text) ||
    (/Canara/i.test(text) && (/e-Passbook/i.test(text) || /Statement of Account/i.test(text) || /Statement for A\/c/i.test(text)))
  );
}

/**
 * Parses Canara Bank PDF / e-passbook text extracts.
 * Supports both multi-line layout (Date on top line, narration in middle, amount+balance on bottom)
 * and single-line layout.
 */
export function parseCanaraBankText(
  rawText: string,
  pageCount?: number
): RawParseOutput {
  const warnings: string[] = [];
  const normalizedText = rawText.replace(/\r\n/g, "\n");

  // 1. Metadata extraction
  const accNoMatch =
    normalizedText.match(/(?:Account\s*(?:No\.?|Number)|A\/c(?:\s*No\.?)?)\s*[:\-]?\s*([X\d*]{10,24})/i) ||
    normalizedText.match(/\b(\d{10,16})\b/);

  const holderMatch =
    normalizedText.match(/(?:Name|Account\s*Holder(?:\s*Name)?|Customer\s*Name)\s*[:\-]?\s*([^\n\r]+)/i);

  const ifscMatch = normalizedText.match(/\b(CNRB\d{7})\b/i);

  const periodMatch =
    normalizedText.match(
      /(?:between|from|period)\s+(\d{2}[-/.\s][A-Za-z]{3}[-/.\s]\d{4}|\d{2}[-/.]\d{2}[-/.]\d{4})\s+(?:and|to|-)\s+(\d{2}[-/.\s][A-Za-z]{3}[-/.\s]\d{4}|\d{2}[-/.]\d{2}[-/.]\d{4})/i
    ) ||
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

  let runningBalanceTracker: number | null = metadata.openingBalance;

  let currentTx: {
    dateStr: string;
    narrationParts: string[];
    amount?: number;
    balance?: number;
    direction?: "credit" | "debit";
  } | null = null;

  function commitCurrent() {
    if (!currentTx || currentTx.amount === undefined) return;
    const narration = currentTx.narrationParts.join(" ").replace(/\s+/g, " ").trim();
    if (!narration) return;

    const isoDate = parseFlexibleDate(currentTx.dateStr);
    if (!isoDate) return;

    let isCredit = currentTx.direction === "credit";

    // Reconcile direction using balance arithmetic against running balance
    if (runningBalanceTracker !== null && currentTx.balance !== undefined) {
      const diff = roundMoney(currentTx.balance - runningBalanceTracker);
      if (Math.abs(diff - currentTx.amount) < 0.05) {
        isCredit = true;
      } else if (Math.abs(diff + currentTx.amount) < 0.05) {
        isCredit = false;
      }
    }

    if (currentTx.direction === undefined) {
      // Check narration keywords if balance wasn't conclusive
      if (/\b(?:UPI\/CR|NEFT[-/]CR|IMPS[-/]CR|RTGS[-/]CR|BY\s+TRF|BY\s+CLG|CREDIT|DEPOSIT)\b/i.test(narration)) {
        isCredit = true;
      } else if (/\b(?:UPI\/DR|NEFT[-/]DR|IMPS[-/]DR|RTGS[-/]DR|TO\s+TRF|TO\s+CLG|DEBIT|WITHDRAWAL|POS|ATM)\b/i.test(narration)) {
        isCredit = false;
      }
    }

    const direction: "credit" | "debit" = isCredit ? "credit" : "debit";
    const amount = roundMoney(currentTx.amount);

    if (currentTx.balance !== undefined) {
      runningBalanceTracker = currentTx.balance;
    } else if (runningBalanceTracker !== null) {
      runningBalanceTracker = roundMoney(
        direction === "credit" ? runningBalanceTracker + amount : runningBalanceTracker - amount
      );
    }

    transactions.push({
      txDate: isoDate,
      amount,
      direction,
      merchantName: extractMerchantName(narration),
      originalNarration: narration,
      referenceNumber: extractReferenceNumber(narration),
      runningBalance: currentTx.balance ?? runningBalanceTracker,
      upiVpa: extractUpiVpa(narration),
    });

    currentTx = null;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Filter out standard page headers and footers
    if (
      /^(?:Date\s*Particulars|Opening\s*Balance|Closing\s*Balance|Statement\s+for\s+A\/c|Customer\s+Id|Name\s+[A-Z]|Branch\s+|Product\s+|IFSC\s+|page\s+\d+|DISCLAIMER|UNLESS\s+THE|BEWARE\s+OF|IMB\s+USERS|CHANGE\s+IN|DO\s+NOT\s+SHARE|Details\s+of|The\s+Banking|COMPUTER\s+OUTPUT|-+\s*END)/i.test(
        line
      )
    ) {
      continue;
    }

    // Check if line begins with a Date
    const dateMatch = line.match(CANARA_DATE_REGEX);
    if (dateMatch) {
      // Commit previous transaction if it has amounts
      commitCurrent();

      const dateStr = dateMatch[1];
      const remainder = line.slice(dateStr.length).trim();

      // Check if line also has amounts inline at the end: e.g. "01-10-2026 Narration 4,100.00 4,153.98"
      const inlineAmounts = remainder.match(/(?:(?:Cr|Dr)\s*)?([\d,]+\.\d{2})\s*(?:(?:Cr|Dr)\s*)?([\d,]+\.\d{2})?\s*(?:Cr|Dr)?$/i);

      if (inlineAmounts) {
        const narrationOnLine = remainder.slice(0, remainder.length - inlineAmounts[0].length).trim();
        const amt1 = parseAmount(inlineAmounts[1]);
        const amt2 = inlineAmounts[2] ? parseAmount(inlineAmounts[2]) : undefined;

        currentTx = {
          dateStr,
          narrationParts: narrationOnLine ? [narrationOnLine] : [],
          amount: amt1 ?? undefined,
          balance: amt2 ?? undefined,
          direction: /Cr$/i.test(line) || /Deposit|Credit/i.test(narrationOnLine) ? "credit" : undefined,
        };
      } else {
        currentTx = {
          dateStr,
          narrationParts: remainder ? [remainder] : [],
        };
      }
      continue;
    }

    if (!currentTx) continue;

    // Check if line is a pure amounts line: e.g. "4,100.00 4,153.98" or "4,100.004,153.98" or "4,100.00 0.00 4,153.98"
    const pureAmountsMatch = line.match(
      /^([\d,]+\.\d{2})\s*([\d,]+\.\d{2})\s*(?:([\d,]+\.\d{2})\s*)?(?:Cr|Dr)?$/i
    );

    if (pureAmountsMatch) {
      const val1 = parseAmount(pureAmountsMatch[1]);
      const val2 = parseAmount(pureAmountsMatch[2]);
      const val3 = pureAmountsMatch[3] ? parseAmount(pureAmountsMatch[3]) : undefined;

      if (val3 !== undefined && val1 !== null && val2 !== null) {
        // 3 columns: deposit, withdrawal, balance
        if (val1 > 0) {
          currentTx.amount = val1;
          currentTx.direction = "credit";
        } else {
          currentTx.amount = val2;
          currentTx.direction = "debit";
        }
        currentTx.balance = val3 ?? undefined;
      } else if (val1 !== null && val2 !== null) {
        // 2 columns: amount, balance
        currentTx.amount = val1;
        currentTx.balance = val2 ?? undefined;
      }
      continue;
    }

    // Check if line has trailing amounts after text (e.g. "Chq: 183017729364 4,100.00 4,153.98" or "Chq: 183017729364 4,100.004,153.98")
    const trailingAmountsMatch = line.match(
      /^(.+?)\s*([\d,]+\.\d{2})\s*([\d,]+\.\d{2})\s*(?:Cr|Dr)?$/i
    );
    if (trailingAmountsMatch) {
      const leadingText = trailingAmountsMatch[1].trim();
      const val1 = parseAmount(trailingAmountsMatch[2]);
      const val2 = parseAmount(trailingAmountsMatch[3]);

      if (leadingText) {
        currentTx.narrationParts.push(leadingText);
      }
      if (val1 !== null && val2 !== null) {
        currentTx.amount = val1;
        currentTx.balance = val2 ?? undefined;
      }
      continue;
    }

    // Continuation narration line
    currentTx.narrationParts.push(line);
  }

  commitCurrent();

  // Compute totalDebits and totalCredits
  const totalDebits = roundMoney(
    transactions.filter((t) => t.direction === "debit").reduce((sum, t) => sum + t.amount, 0)
  );
  const totalCredits = roundMoney(
    transactions.filter((t) => t.direction === "credit").reduce((sum, t) => sum + t.amount, 0)
  );
  metadata.totalDebits = totalDebits;
  metadata.totalCredits = totalCredits;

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
