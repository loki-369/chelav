import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { parseStatementFile } from "@/lib/parsers";
import { classifyTransaction } from "@/lib/categorizer/engine";
import { formatINR } from "@/lib/format";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../../..");
const PDF_PATH = path.join(WORKSPACE_ROOT, "AccountStatement_27-11-2026 13_08_25.pdf");
const XLSX_PATH = path.join(WORKSPACE_ROOT, "money_manager_reconciliation.xlsx");

describe("Indian Number Formatting", () => {
  it("formats INR with lakh/crore grouping", () => {
    expect(formatINR(125000)).toBe("₹1,25,000.00");
    expect(formatINR(-450.5)).toBe("-₹450.50");
    expect(formatINR(2000, { showSign: true })).toBe("+₹2,000.00");
  });
});

describe("Hybrid Categorisation Engine", () => {
  it("classifies fuel, food, transport, UPI Lite, and P2P accurately", () => {
    const fuel = classifyTransaction({
      merchantName: "NASIR PETROLEUM AGENCY",
      narration: "YESB0MCHUPI/NASIR PETROLEUM AGENCY/paytm@pty/UPI/123456789012/Paid via SuperMoney",
      direction: "debit",
      upiVpa: "paytm@pty",
    });
    expect(fuel.suggestedCategory).toBe("Fuel");
    expect(fuel.confidenceLevel).toBe("high");

    const bus = classifyTransaction({
      merchantName: "Kerala State Road Transport Co",
      narration: "UTIB0AXLUPI/Kerala State Road Transport Co/chalokeralasrtcdqr01@axl/UPI/630440279897",
      direction: "debit",
      upiVpa: "chalokeralasrtcdqr01@axl",
    });
    expect(bus.suggestedCategory).toBe("Transportation");
    expect(bus.confidenceLevel).toBe("high");

    const upiLite = classifyTransaction({
      merchantName: "UPI Lite Top-up",
      narration: "UPI Lite Collection Account /TRANSFER TO 7200643749 IDIB000M159/Ishal/Lite top up",
      direction: "debit",
      upiVpa: "ishal.ahmed@indianbank",
    });
    expect(upiLite.suggestedCategory).toBe("UPI Lite Top-up");
    expect(upiLite.txType).toBe("internal_transfer");

    const p2p = classifyTransaction({
      merchantName: "SHAJA FATHIMA",
      narration: "CNRB0000033/SHAJA FATHIMA/XXXXX62189/shajasakeer@okhdfcbank/UPI/133135486520/NO REMARK",
      direction: "debit",
      upiVpa: "shajasakeer@okhdfcbank",
    });
    expect(p2p.confidenceLevel).toBe("low");
    expect(p2p.suggestedCategory).toBe("Personal Transfer");
  });

  it("prioritizes user-created rules over generic predictions", () => {
    const res = classifyTransaction({
      merchantName: "ABC PETROL PUMP",
      narration: "UPI/123/ABC PETROL PUMP",
      direction: "debit",
      upiVpa: null,
      userRules: [
        {
          id: "r1",
          user_id: "u1",
          pattern: "ABC PETROL PUMP",
          match_type: "contains",
          category_id: "cat-fuel",
          category_name: "Fuel",
          tx_type: "expense",
          priority: 1,
          hit_count: 0,
          is_active: true,
          created_at: new Date().toISOString(),
        },
      ],
    });
    expect(res.suggestedCategory).toBe("Fuel");
    expect(res.confidenceScore).toBe(98);
  });
});

describe("Real Bank Statement Parsing", () => {
  it("extracts Indian Bank 40-page PDF with 100% balance accuracy", async () => {
    if (!fs.existsSync(PDF_PATH)) return;
    const buffer = fs.readFileSync(PDF_PATH);
    const result = await parseStatementFile({
      buffer,
      fileName: "AccountStatement_27-11-2026 13_08_25.pdf",
    });

    expect(result.metadata.bankName).toBe("Indian Bank");
    expect(result.metadata.accountNumberMasked).toBe("••••0318");
    expect(result.metadata.openingBalance).toBe(298.28);
    expect(result.metadata.closingBalance).toBe(460.05);
    expect(result.metadata.totalDebits).toBe(153434.23);
    expect(result.metadata.totalCredits).toBe(153596.0);
    expect(result.balanceCheck.passed).toBe(true);
    expect(result.balanceCheck.discrepanciesCount).toBe(0);
    expect(result.transactions.length).toBeGreaterThan(200);

    // Verify no false duplicate flags on distinct UPI ref numbers for same-day ₹30 transfers
    const nov18Rahil = result.transactions.filter(
      (t) => t.txDate === "2026-11-18" && t.amount === 30 && t.merchantName.includes("RAHIL")
    );
    expect(nov18Rahil.length).toBeGreaterThan(5);
    expect(nov18Rahil.every((t) => !t.isDuplicate)).toBe(true);
  });

  it("extracts Indian Bank 51-page PDF (01 Oct - 28 Nov 2026) with Ending Balance ₹400.05", async () => {
    const pdf2Path = path.join(WORKSPACE_ROOT, "AccountStatement_28-11-2026 05_18_21.pdf");
    if (!fs.existsSync(pdf2Path)) return;
    const buffer = fs.readFileSync(pdf2Path);
    const result = await parseStatementFile({
      buffer,
      fileName: "AccountStatement_28-11-2026 05_18_21.pdf",
    });

    console.log("PDF 2 Result:", {
      bankName: result.metadata.bankName,
      accountNo: result.metadata.accountNumberMasked,
      periodStart: result.metadata.periodStart,
      periodEnd: result.metadata.periodEnd,
      opening: result.metadata.openingBalance,
      closing: result.metadata.closingBalance,
      debits: result.metadata.totalDebits,
      credits: result.metadata.totalCredits,
      txCount: result.transactions.length,
      passed: result.balanceCheck.passed,
    });

    expect(result.metadata.bankName).toBe("Indian Bank");
    expect(result.metadata.accountNumberMasked).toBe("••••0318");
    expect(result.metadata.openingBalance).toBe(4345.78);
    expect(result.metadata.closingBalance).toBe(400.05);
    expect(result.metadata.totalCredits).toBe(174950.0);
    expect(result.metadata.totalDebits).toBe(178895.73);
    expect(result.balanceCheck.passed).toBe(true);
  });

  it("extracts money_manager_reconciliation.xlsx across both sheets", async () => {
    if (!fs.existsSync(XLSX_PATH)) return;
    const buffer = fs.readFileSync(XLSX_PATH);
    const result = await parseStatementFile({
      buffer,
      fileName: "money_manager_reconciliation.xlsx",
    });

    expect(result.metadata.fileType).toBe("xlsx");
    expect(result.transactions.length).toBe(217); // 175 + 42
  });
});
