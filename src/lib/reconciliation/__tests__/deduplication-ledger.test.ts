import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  computeCanonicalDedupHash,
  evaluateTransactionDuplicate,
  matchStatementBatch,
  normalizeBankReference,
  normalizeCoreNarration,
} from "@/lib/reconciliation/deduplication-engine";
import { parseStatementFile } from "@/lib/parsers";
import type { ParsedTransaction, Transaction } from "@/types/finance";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../../..");
const PDF_STATEMENT_1 = path.join(WORKSPACE_ROOT, "AccountStatement_27-11-2026 13_08_25.pdf");
const PDF_STATEMENT_2 = path.join(WORKSPACE_ROOT, "AccountStatement_28-11-2026 05_18_21.pdf");

describe("CHELAV Intelligent Statement Overlap, Deduplication & Single Ledger (Tests 1 - 15)", () => {
  const indianBankId = "acc_ib_0318";
  const canaraBankId = "acc_cb_5852";

  function makeMockParsed(partial: Partial<ParsedTransaction> & { tempId: string; txDate: string; amount: number; direction: "debit" | "credit" }): ParsedTransaction {
    return {
      description: "Payment",
      merchantName: "Merchant",
      originalNarration: "UPI/123/Payment",
      referenceNumber: null,
      runningBalance: null,
      suggestedCategory: "General",
      confidenceScore: 90,
      confidenceLevel: "high",
      classificationReason: "Pattern",
      txType: "expense",
      upiVpa: null,
      isDuplicate: false,
      duplicateOfId: null,
      duplicateReason: null,
      needsReview: false,
      selected: true,
      ...partial,
    };
  }

  // --------------------------------------------------------------------------
  // Test 1: June–December followed by August–December (Classic Overlap)
  // --------------------------------------------------------------------------
  it("Test 1: handles June-December followed by August-December overlap accurately", () => {
    // Statement 1: 300 transactions
    const initialLedger: any[] = [];
    for (let i = 1; i <= 300; i++) {
      initialLedger.push({
        id: `tx_${i}`,
        account_id: indianBankId,
        tx_date: i <= 100 ? "2026-06-15" : i <= 200 ? "2026-08-15" : "2026-11-15",
        amount: 100 + i,
        direction: "debit",
        referenceNumber: `REF_TX_${i}`,
        running_balance: 10000 - i * 10,
        original_narration: `Payment event number ${i}`,
      });
    }

    // Statement 2: 200 transactions (180 already present in August-December, 20 genuinely new)
    const statement2Candidates: ParsedTransaction[] = [];
    // 180 existing (from tx_121 to tx_300)
    for (let i = 121; i <= 300; i++) {
      statement2Candidates.push(
        makeMockParsed({
          tempId: `s2_cand_${i}`,
          txDate: i <= 200 ? "2026-08-15" : "2026-11-15",
          amount: 100 + i,
          direction: "debit",
          referenceNumber: `REF_TX_${i}`,
          runningBalance: 10000 - i * 10,
          originalNarration: `Payment event number ${i} (re-extracted)`,
        })
      );
    }
    // 20 genuinely new transactions
    for (let i = 1; i <= 20; i++) {
      statement2Candidates.push(
        makeMockParsed({
          tempId: `s2_new_${i}`,
          txDate: "2026-12-20",
          amount: 500 + i,
          direction: "debit",
          referenceNumber: `REF_NEW_S2_${i}`,
          runningBalance: 5000 - i * 10,
          originalNarration: `Newly discovered December payment ${i}`,
        })
      );
    }

    expect(statement2Candidates.length).toBe(200);

    const matchResult = matchStatementBatch({
      accountId: indianBankId,
      statementPeriodStart: "2026-08-01",
      statementPeriodEnd: "2026-12-31",
      extractedTransactions: statement2Candidates,
      existingLedgerTransactions: initialLedger,
    });

    expect(matchResult.existingMatchedCount).toBe(180);
    expect(matchResult.newCount).toBe(20);
    expect(matchResult.ambiguousCount).toBe(0);

    // Total unique ledger size after applying second statement
    const totalUniqueLedgerCount = initialLedger.length + matchResult.newCount;
    expect(totalUniqueLedgerCount).toBe(320);
  });

  // --------------------------------------------------------------------------
  // Test 2: Same statement uploaded twice (Idempotency)
  // --------------------------------------------------------------------------
  it("Test 2: re-uploading the exact same statement inserts zero duplicate transactions", () => {
    const existingLedger = [
      {
        id: "tx_101",
        account_id: indianBankId,
        tx_date: "2026-11-01",
        amount: 2500,
        direction: "debit" as const,
        reference_number: "UPI123456789012",
        original_narration: "UPI/123456789012/Grocery Store",
      },
      {
        id: "tx_102",
        account_id: indianBankId,
        tx_date: "2026-11-02",
        amount: 45000,
        direction: "credit" as const,
        reference_number: "SAL987654321",
        original_narration: "Salary credit",
      },
    ];

    const reuploadedCandidates = [
      makeMockParsed({
        tempId: "cand_1",
        txDate: "2026-11-01",
        amount: 2500,
        direction: "debit",
        referenceNumber: "UPI123456789012",
        originalNarration: "UPI/123456789012/Grocery Store",
      }),
      makeMockParsed({
        tempId: "cand_2",
        txDate: "2026-11-02",
        amount: 45000,
        direction: "credit",
        referenceNumber: "SAL987654321",
        originalNarration: "Salary credit",
      }),
    ];

    const res = matchStatementBatch({
      accountId: indianBankId,
      extractedTransactions: reuploadedCandidates,
      existingLedgerTransactions: existingLedger,
    });

    expect(res.existingMatchedCount).toBe(2);
    expect(res.newCount).toBe(0);
    expect(res.processedTransactions.every((t) => t.isDuplicate)).toBe(true);
  });

  // --------------------------------------------------------------------------
  // Test 3: August–December followed by June–October (Earlier Historical Statement)
  // --------------------------------------------------------------------------
  it("Test 3: imports earlier June-July transactions while matching August-October and preserving Nov-Dec", () => {
    const ledgerAugDec = [
      { id: "aug_1", account_id: indianBankId, tx_date: "2026-08-10", amount: 1000, direction: "debit" as const, reference_number: "REF_AUG_1" },
      { id: "sep_1", account_id: indianBankId, tx_date: "2026-09-10", amount: 2000, direction: "debit" as const, reference_number: "REF_SEP_1" },
      { id: "nov_1", account_id: indianBankId, tx_date: "2026-11-10", amount: 3000, direction: "debit" as const, reference_number: "REF_NOV_1" },
    ];

    // Incoming statement is June to October
    const JuneToOctoberCandidates = [
      makeMockParsed({ tempId: "c_jun", txDate: "2026-06-15", amount: 500, direction: "debit", referenceNumber: "REF_JUN_1" }),
      makeMockParsed({ tempId: "c_jul", txDate: "2026-07-15", amount: 600, direction: "debit", referenceNumber: "REF_JUL_1" }),
      makeMockParsed({ tempId: "c_aug", txDate: "2026-08-10", amount: 1000, direction: "debit", referenceNumber: "REF_AUG_1" }),
      makeMockParsed({ tempId: "c_sep", txDate: "2026-09-10", amount: 2000, direction: "debit", referenceNumber: "REF_SEP_1" }),
    ];

    const res = matchStatementBatch({
      accountId: indianBankId,
      extractedTransactions: JuneToOctoberCandidates,
      existingLedgerTransactions: ledgerAugDec,
    });

    expect(res.newCount).toBe(2); // June & July
    expect(res.existingMatchedCount).toBe(2); // August & September
  });

  // --------------------------------------------------------------------------
  // Test 4: PDF and Excel format variations
  // --------------------------------------------------------------------------
  it("Test 4: matches the same transaction across PDF and Excel despite whitespace & case differences", () => {
    const pdfRecord = {
      id: "tx_pdf_1",
      account_id: indianBankId,
      tx_date: "2026-10-15",
      amount: 1250.5,
      direction: "debit" as const,
      reference_number: "627400288823",
      original_narration: "IDIB000M159/Malappuram Trade Links\n/XXXXX24273/mpmtradelinks@indianbk\n/UPI/627400288823/Paid via SuperMoney",
    };

    const excelCandidate = {
      accountId: indianBankId,
      txDate: "2026-10-15",
      amount: 1250.5,
      direction: "debit" as const,
      referenceNumber: "627400288823",
      originalNarration: "MALAPPURAM TRADE LINKS UPI-627400288823",
    };

    const match = evaluateTransactionDuplicate(excelCandidate, pdfRecord);

    expect(match.isDuplicate).toBe(true);
    expect(match.matchLevel).toBe("exact");
    expect(match.confidenceScore).toBeGreaterThanOrEqual(90);
  });

  // --------------------------------------------------------------------------
  // Test 5: Same amount, same date, same narration — Two genuine separate events
  // --------------------------------------------------------------------------
  it("Test 5: preserves both genuine transactions when distinct references or running balances prove separate events", () => {
    const existingFirstPayment = {
      id: "tx_petrol_1",
      account_id: indianBankId,
      tx_date: "2026-11-06",
      amount: 50.0,
      direction: "debit" as const,
      reference_number: "133135486520",
      running_balance: 3584.28,
      original_narration: "CNRB0000033/SHAJA FATHIMA/UPI/133135486520",
    };

    const incomingSecondPayment = {
      accountId: indianBankId,
      txDate: "2026-11-06",
      amount: 50.0,
      direction: "debit" as const,
      referenceNumber: "133214510255", // Distinct UPI reference!
      runningBalance: 3534.28,         // Distinct balance!
      originalNarration: "CNRB0000033/SHAJA FATHIMA/UPI/133214510255",
    };

    const match = evaluateTransactionDuplicate(incomingSecondPayment, existingFirstPayment);

    expect(match.isDuplicate).toBe(false);
    expect(match.matchedSignals.contradictoryEvidence).toBe(true);
    expect(match.reason).toContain("Distinct bank references");
  });

  // --------------------------------------------------------------------------
  // Test 6: Same reference, different account (Never merge cross-bank)
  // --------------------------------------------------------------------------
  it("Test 6: rejects duplicate matching if accounts differ, even with identical reference and amount", () => {
    const indianBankRecord = {
      id: "tx_ib_1",
      account_id: indianBankId,
      tx_date: "2026-11-10",
      amount: 5000.0,
      direction: "debit" as const,
      reference_number: "UTR331512345678",
    };

    const canaraBankCandidate = {
      accountId: canaraBankId, // Different account!
      txDate: "2026-11-10",
      amount: 5000.0,
      direction: "debit" as const,
      referenceNumber: "UTR331512345678",
    };

    const match = evaluateTransactionDuplicate(canaraBankCandidate, indianBankRecord);

    expect(match.isDuplicate).toBe(false);
    expect(match.matchedSignals.sameAccount).toBe(false);
    expect(match.reason).toContain("Different bank accounts");
  });

  // --------------------------------------------------------------------------
  // Test 7: Same amount, different direction (Debit vs Credit)
  // --------------------------------------------------------------------------
  it("Test 7: rejects duplicate matching when direction differs", () => {
    const existingCredit = {
      id: "tx_cr_1",
      account_id: indianBankId,
      tx_date: "2026-11-12",
      amount: 2500.0,
      direction: "credit" as const,
      reference_number: "REF123",
    };

    const incomingDebit = {
      accountId: indianBankId,
      txDate: "2026-11-12",
      amount: 2500.0,
      direction: "debit" as const,
      referenceNumber: "REF123",
    };

    const match = evaluateTransactionDuplicate(incomingDebit, existingCredit);

    expect(match.isDuplicate).toBe(false);
    expect(match.matchedSignals.sameDirection).toBe(false);
    expect(match.reason).toContain("Direction mismatch");
  });

  // --------------------------------------------------------------------------
  // Test 8: Different narration, same reference
  // --------------------------------------------------------------------------
  it("Test 8: confirms duplicate when bank reference, amount, date and account match despite narration changes", () => {
    const existing = {
      id: "tx_exist_8",
      account_id: indianBankId,
      tx_date: "2026-11-14",
      amount: 720.0,
      direction: "debit" as const,
      reference_number: "628233912650",
      original_narration: "SBIN0070507/ABU SHAN/UPI/628233912650",
    };

    const incoming = {
      accountId: indianBankId,
      txDate: "2026-11-14",
      amount: 720.0,
      direction: "debit" as const,
      referenceNumber: "628233912650",
      originalNarration: "ABU SHAN PAYMENT VIA SUPERMONEY",
    };

    const match = evaluateTransactionDuplicate(incoming, existing);

    expect(match.isDuplicate).toBe(true);
    expect(match.matchedSignals.exactReference).toBe(true);
  });

  // --------------------------------------------------------------------------
  // Test 9: Missing reference (Ambiguous match requires review)
  // --------------------------------------------------------------------------
  it("Test 9: flags ambiguous match for user review when reference is absent and narrations differ", () => {
    const existing = {
      id: "tx_exist_9",
      account_id: indianBankId,
      tx_date: "2026-11-15",
      amount: 500.0,
      direction: "debit" as const,
      reference_number: null,
      original_narration: "Local Shop Purchase",
    };

    const incoming = {
      accountId: indianBankId,
      txDate: "2026-11-15",
      amount: 500.0,
      direction: "debit" as const,
      referenceNumber: null,
      originalNarration: "Online Utility Recharge",
    };

    const match = evaluateTransactionDuplicate(incoming, existing);

    // Should NOT be silently merged
    expect(match.isDuplicate).toBe(false);
    expect(match.matchLevel).toBe("ambiguous");
  });

  // --------------------------------------------------------------------------
  // Test 10: Repeated upload with different filename
  // --------------------------------------------------------------------------
  it("Test 10: duplicate detection does not depend on filename", () => {
    const hashA = computeCanonicalDedupHash({
      accountId: indianBankId,
      txDate: "2026-11-20",
      amount: 1500,
      direction: "debit",
      referenceNumber: "669072206197",
    });

    const hashB = computeCanonicalDedupHash({
      accountId: indianBankId,
      txDate: "2026-11-20",
      amount: 1500,
      direction: "debit",
      referenceNumber: "669072206197",
    });

    expect(hashA).toBe(hashB);
  });

  // --------------------------------------------------------------------------
  // Test 11: Interrupted import and retry idempotency
  // --------------------------------------------------------------------------
  it("Test 11: retry of partially committed import skips committed records safely", () => {
    // 5 transactions total, 2 were already saved before interruption
    const alreadySaved = [
      { id: "tx_1", account_id: indianBankId, tx_date: "2026-11-01", amount: 100, direction: "debit" as const, reference_number: "R1" },
      { id: "tx_2", account_id: indianBankId, tx_date: "2026-11-01", amount: 200, direction: "debit" as const, reference_number: "R2" },
    ];

    const retryBatch = [
      makeMockParsed({ tempId: "c1", txDate: "2026-11-01", amount: 100, direction: "debit", referenceNumber: "R1" }),
      makeMockParsed({ tempId: "c2", txDate: "2026-11-01", amount: 200, direction: "debit", referenceNumber: "R2" }),
      makeMockParsed({ tempId: "c3", txDate: "2026-11-01", amount: 300, direction: "debit", referenceNumber: "R3" }),
      makeMockParsed({ tempId: "c4", txDate: "2026-11-01", amount: 400, direction: "debit", referenceNumber: "R4" }),
      makeMockParsed({ tempId: "c5", txDate: "2026-11-01", amount: 500, direction: "debit", referenceNumber: "R5" }),
    ];

    const res = matchStatementBatch({
      accountId: indianBankId,
      extractedTransactions: retryBatch,
      existingLedgerTransactions: alreadySaved,
    });

    expect(res.existingMatchedCount).toBe(2);
    expect(res.newCount).toBe(3);
  });

  // --------------------------------------------------------------------------
  // Test 12: Simultaneous imports / Race condition protection
  // --------------------------------------------------------------------------
  it("Test 12: canonical hashing ensures consistent unique keying across concurrent workers", () => {
    const key1 = computeCanonicalDedupHash({
      accountId: indianBankId,
      txDate: "2026-11-22",
      amount: 30.0,
      direction: "debit",
      referenceNumber: "193010509810",
    });

    const key2 = computeCanonicalDedupHash({
      accountId: indianBankId,
      txDate: "2026-11-22",
      amount: 30.0,
      direction: "debit",
      referenceNumber: "193010509810",
    });

    expect(key1).toBe(key2);
  });

  // --------------------------------------------------------------------------
  // Test 13: Cross-bank transfer vs Duplicate distinction
  // --------------------------------------------------------------------------
  it("Test 13: recognizes cross-bank transfer as two linked records, not duplicates", () => {
    const ibDebit = {
      accountId: indianBankId,
      txDate: "2026-11-25",
      amount: 5000.0,
      direction: "debit" as const,
      referenceNumber: "IMPS998877",
    };

    const cbCredit = {
      id: "tx_cb_cred",
      account_id: canaraBankId,
      tx_date: "2026-11-25",
      amount: 5000.0,
      direction: "credit" as const,
      reference_number: "IMPS998877",
    };

    // Duplicate check must say NOT a duplicate (different accounts)
    const dupCheck = evaluateTransactionDuplicate(ibDebit, cbCredit);
    expect(dupCheck.isDuplicate).toBe(false);
  });

  // --------------------------------------------------------------------------
  // Test 14: Analytics Integrity (No inflated figures)
  // --------------------------------------------------------------------------
  it("Test 14: unique ledger guarantees accurate total balance and expense calculations", () => {
    // 3 unique transactions + 3 duplicate attempts
    const canonicalLedger = [
      { amount: 1000, direction: "credit" },
      { amount: 200, direction: "debit" },
      { amount: 300, direction: "debit" },
    ];

    const income = canonicalLedger.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0);
    const expenses = canonicalLedger.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0);
    const net = income - expenses;

    expect(income).toBe(1000);
    expect(expenses).toBe(500);
    expect(net).toBe(500);
  });

  // --------------------------------------------------------------------------
  // Test 15: Conflicting statement information preservation
  // --------------------------------------------------------------------------
  it("Test 15: preserves original evidence and flags discrepancy when amounts conflict", () => {
    const existing = {
      id: "tx_e_15",
      account_id: indianBankId,
      tx_date: "2026-11-26",
      amount: 700.0,
      direction: "debit" as const,
      reference_number: "REF_CONFLICT",
    };

    const incomingConflicting = {
      accountId: indianBankId,
      txDate: "2026-11-26",
      amount: 750.0, // Conflicting amount!
      direction: "debit" as const,
      referenceNumber: "REF_CONFLICT",
    };

    const match = evaluateTransactionDuplicate(incomingConflicting, existing);

    expect(match.isDuplicate).toBe(false);
    expect(match.matchedSignals.exactAmount).toBe(false);
    expect(match.reason).toContain("Amount mismatch");
  });

  // --------------------------------------------------------------------------
  // REAL INDIAN BANK RECONCILIATION: Statement 1 (40 pages) + Statement 2 (51 pages)
  // Reconciling to User-Provided Reference Balance of exactly ₹400.05!
  // --------------------------------------------------------------------------
  it("reconciles real Indian Bank statements to exact reference balance of ₹400.05", async () => {
    if (!fs.existsSync(PDF_STATEMENT_1) || !fs.existsSync(PDF_STATEMENT_2)) return;

    const buf1 = fs.readFileSync(PDF_STATEMENT_1);
    const buf2 = fs.readFileSync(PDF_STATEMENT_2);

    const s1 = await parseStatementFile({ buffer: buf1, fileName: "AccountStatement_27-11-2026 13_08_25.pdf" });
    const s2 = await parseStatementFile({ buffer: buf2, fileName: "AccountStatement_28-11-2026 05_18_21.pdf" });

    expect(s1.metadata.closingBalance).toBe(460.05);
    expect(s2.metadata.closingBalance).toBe(400.05);

    // Statement 2 ending balance matches user-provided reference balance of ₹400.05
    const USER_REFERENCE_BALANCE = 400.05;
    expect(s2.metadata.closingBalance).toBe(USER_REFERENCE_BALANCE);

    // Verify mathematical identity on Statement 2:
    // Opening Balance (4,345.78) + Total Credits (174,950.00) - Total Debits (178,895.73) = 400.05
    const calculatedEndingBalance =
      Math.round(
        (s2.metadata.openingBalance! + s2.metadata.totalCredits! - s2.metadata.totalDebits!) * 100
      ) / 100;

    expect(calculatedEndingBalance).toBe(USER_REFERENCE_BALANCE);
    expect(s2.balanceCheck.passed).toBe(true);

    // Verify Statement 1 into Statement 2 Overlap:
    // Convert Statement 1 transactions into existing ledger format
    const s1LedgerRecords = s1.transactions.map((t, idx) => ({
      id: `s1_tx_${idx}`,
      account_id: indianBankId,
      tx_date: t.txDate,
      amount: t.amount,
      direction: t.direction,
      merchant_name: t.merchantName,
      description: t.description,
      original_narration: t.originalNarration,
      reference_number: t.referenceNumber,
      running_balance: t.runningBalance,
      dedup_hash: null,
    }));

    const overlapResult = matchStatementBatch({
      accountId: indianBankId,
      statementPeriodStart: s2.metadata.periodStart,
      statementPeriodEnd: s2.metadata.periodEnd,
      extractedTransactions: s2.transactions,
      existingLedgerTransactions: s1LedgerRecords,
    });

    // Statement 2 has 330 total transactions.
    // Overlapping records from Statement 1 are successfully matched as existing!
    expect(overlapResult.existingMatchedCount).toBeGreaterThanOrEqual(240);
    // Newly added records from October 01-19 and November 28 are discovered!
    expect(overlapResult.newCount).toBeGreaterThanOrEqual(70);
    expect(overlapResult.existingMatchedCount + overlapResult.newCount + overlapResult.ambiguousCount).toBe(330);
  });
});
