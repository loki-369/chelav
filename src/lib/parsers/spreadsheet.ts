import * as XLSX from "xlsx";
import Papa from "papaparse";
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

function findColumn(headers: string[], candidates: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const cand of candidates) {
    const idx = lower.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

function mapSuggestedCategory(raw: string | undefined, direction: TransactionDirection): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  if (s === "food" || s.includes("food")) return "Food & Dining";
  if (s === "fuel" || s.includes("fuel")) return "Fuel";
  if (s.includes("transport") || s.includes("travel")) return "Transportation";
  if (s.includes("shopping")) return "Shopping";
  if (s.includes("medical") || s.includes("health")) return "Healthcare";
  if (s.includes("education") || s.includes("work")) return "Education & Work";
  if (s.includes("bill") || s.includes("utilit")) return "Bills & Utilities";
  if (s.includes("entertain")) return "Entertainment";
  if (s.includes("upi lite")) return "UPI Lite Top-up";
  if (s.includes("cash") && direction === "credit") return "Cash Deposit";
  if (s.includes("cash") && direction === "debit") return "Cash Withdrawal";
  if (s.includes("reimbursement") || s.includes("transfer /")) return "Transfer / Reimbursement";
  if (s.includes("personal transfer")) return "Personal Transfer";
  if (s.includes("cashback")) return "Cashback";
  if (s.includes("salary")) return "Salary";
  if (s.includes("refund")) return "Refund";
  return raw.trim();
}

function parseRowsToTransactions(
  rows: unknown[][],
  sheetName: string,
  warnings: string[]
): RawExtractedTransaction[] {
  if (rows.length < 2) return [];

  // Find header row (first row with >= 3 non-empty string cells containing Date/Amount)
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const row = rows[i].map((c) => String(c ?? "").trim());
    const joined = row.join(" ").toLowerCase();
    if (joined.includes("date") && (joined.includes("amount") || joined.includes("debit") || joined.includes("narration") || joined.includes("description"))) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) return [];

  const headers = rows[headerIdx].map((c) => String(c ?? "").trim());
  const dateCol = findColumn(headers, ["date", "tx_date", "txn date", "value date"]);
  const typeCol = findColumn(headers, ["type", "dr/cr", "direction"]);
  const amountCol = findColumn(headers, ["amount"]);
  const debitCol = findColumn(headers, ["debit", "withdrawal", "dr"]);
  const creditCol = findColumn(headers, ["credit", "deposit", "cr"]);
  const balanceCol = findColumn(headers, ["balance", "closing"]);
  const payeeCol = findColumn(headers, ["payee", "merchant", "description", "particulars", "narration"]);
  const fullNarrationCol = findColumn(headers, ["full bank narration", "original narration", "narration", "remarks"]);
  const categoryCol = findColumn(headers, ["suggested category", "category"]);
  const reasonCol = findColumn(headers, ["note / reason", "reason", "note"]);
  const confCol = findColumn(headers, ["confidence"]);
  const refCol = findColumn(headers, ["reference", "ref", "utr", "chq"]);

  if (dateCol === -1) {
    warnings.push(`Sheet "${sheetName}" has no Date column; skipped.`);
    return [];
  }

  const out: RawExtractedTransaction[] = [];

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => c === null || c === undefined || String(c).trim() === "")) {
      continue;
    }

    const txDate = parseFlexibleDate(row[dateCol]);
    if (!txDate) continue; // Skip summary/footer rows

    let direction: TransactionDirection | null = null;
    let amount: number | null = null;

    if (amountCol !== -1) {
      const rawAmt = parseAmount(row[amountCol]);
      if (rawAmt !== null && rawAmt !== 0) {
        const typeStr = typeCol !== -1 ? String(row[typeCol] ?? "").toLowerCase() : "";
        if (typeStr.includes("income") || typeStr.includes("credit") || typeStr === "cr") {
          direction = "credit";
        } else if (typeStr.includes("expense") || typeStr.includes("debit") || typeStr === "dr") {
          direction = "debit";
        } else {
          direction = rawAmt < 0 ? "debit" : "credit";
        }
        amount = roundMoney(Math.abs(rawAmt));
      }
    } else if (debitCol !== -1 || creditCol !== -1) {
      const dr = debitCol !== -1 ? parseAmount(row[debitCol]) : null;
      const cr = creditCol !== -1 ? parseAmount(row[creditCol]) : null;
      if (dr && dr > 0) {
        direction = "debit";
        amount = roundMoney(dr);
      } else if (cr && cr > 0) {
        direction = "credit";
        amount = roundMoney(cr);
      }
    }

    if (!direction || amount === null || amount <= 0) continue;

    const fullNarration =
      fullNarrationCol !== -1 && row[fullNarrationCol]
        ? String(row[fullNarrationCol]).trim()
        : payeeCol !== -1 && row[payeeCol]
          ? String(row[payeeCol]).trim()
          : "";

    const payeeRaw =
      payeeCol !== -1 && row[payeeCol] ? String(row[payeeCol]).trim() : "";

    const merchantName =
      payeeRaw && payeeRaw.length <= 40
        ? payeeRaw
        : extractMerchantName(fullNarration || payeeRaw);

    const referenceNumber =
      (refCol !== -1 && row[refCol] ? String(row[refCol]).trim() : null) ||
      extractReferenceNumber(fullNarration);

    const runningBalance = balanceCol !== -1 ? parseAmount(row[balanceCol]) : null;
    const rawCat = categoryCol !== -1 ? String(row[categoryCol] ?? "") : undefined;
    const rawReason = reasonCol !== -1 ? String(row[reasonCol] ?? "").trim() : undefined;
    const rawConf = confCol !== -1 ? String(row[confCol] ?? "").toLowerCase() : "";

    let confidenceHint: number | undefined;
    if (rawConf.includes("high")) confidenceHint = 94;
    else if (rawConf.includes("mod") || rawConf.includes("med")) confidenceHint = 78;
    else if (rawConf.includes("low")) confidenceHint = 55;

    out.push({
      txDate,
      amount,
      direction,
      merchantName: merchantName || "Unknown",
      originalNarration: fullNarration || payeeRaw,
      referenceNumber,
      runningBalance,
      upiVpa: extractUpiVpa(fullNarration),
      suggestedCategory: mapSuggestedCategory(rawCat, direction),
      confidenceHint,
      reasonHint: rawReason || undefined,
    });
  }

  return out;
}

export function parseXlsxBuffer(buffer: Buffer, fileName: string): RawParseOutput {
  const warnings: string[] = [];
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });

  const allTransactions: RawExtractedTransaction[] = [];
  let bankName = "Spreadsheet Import";

  for (const sheetName of wb.SheetNames) {
    if (sheetName.toLowerCase() === "read me" || sheetName.toLowerCase() === "readme") {
      continue;
    }
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });
    const extracted = parseRowsToTransactions(rows, sheetName, warnings);
    if (extracted.length > 0) {
      allTransactions.push(...extracted);
    }
  }

  if (/reconciliation/i.test(fileName) || wb.SheetNames.some((s) => s.includes("Nov"))) {
    bankName = "Indian Bank Reconciliation";
  }

  const dates = allTransactions.map((t) => t.txDate).sort();
  const totalDebits = roundMoney(
    allTransactions.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0)
  );
  const totalCredits = roundMoney(
    allTransactions.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0)
  );

  // Check if first and last transaction have running balances to derive statement opening & closing
  const sortedByDate = [...allTransactions].sort((a, b) => a.txDate.localeCompare(b.txDate));
  let derivedOpening: number | null = null;
  let derivedClosing: number | null = null;
  let balanceSource: "explicit_statement" | "derived_running_balance" | "derived_arithmetic" = "derived_arithmetic";

  const firstWithBal = sortedByDate.find((t) => t.runningBalance !== null);
  const lastWithBal = [...sortedByDate].reverse().find((t) => t.runningBalance !== null);

  if (firstWithBal && firstWithBal.runningBalance !== null) {
    derivedOpening = roundMoney(
      firstWithBal.runningBalance + (firstWithBal.direction === "debit" ? firstWithBal.amount : -firstWithBal.amount)
    );
    balanceSource = "derived_running_balance";
  }
  if (lastWithBal && lastWithBal.runningBalance !== null) {
    derivedClosing = lastWithBal.runningBalance;
  }

  const metadata: StatementMetadata = {
    bankName,
    bankCode: bankName.includes("Indian Bank") ? "IDIB" : null,
    fileType: "xlsx",
    accountNumberMasked: null,
    accountHolder: null,
    currency: "INR",
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    openingBalance: derivedOpening,
    closingBalance: derivedClosing,
    totalDebits,
    totalCredits,
    balanceSource,
    confidenceScore: derivedClosing !== null ? 90 : 70,
  };

  return { metadata, transactions: allTransactions, warnings };
}

export function parseCsvBuffer(buffer: Buffer): RawParseOutput {
  const warnings: string[] = [];
  const text = buffer.toString("utf-8");
  const parsed = Papa.parse<string[]>(text, {
    skipEmptyLines: true,
  });

  if (parsed.errors.length > 0) {
    warnings.push(...parsed.errors.slice(0, 5).map((e) => e.message));
  }

  const transactions = parseRowsToTransactions(parsed.data, "CSV", warnings);
  const dates = transactions.map((t) => t.txDate).sort();
  const totalDebits = roundMoney(
    transactions.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0)
  );
  const totalCredits = roundMoney(
    transactions.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0)
  );

  const metadata: StatementMetadata = {
    bankName: "CSV Statement",
    fileType: "csv",
    accountNumberMasked: null,
    accountHolder: null,
    currency: "INR",
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    openingBalance: null,
    closingBalance: null,
    totalDebits,
    totalCredits,
  };

  return { metadata, transactions, warnings };
}
