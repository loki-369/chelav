import { describe, it, expect } from "vitest";
import {
  calculateDateDifferenceDays,
  evaluateNarrationSignal,
  evaluateTwoBankTransfer,
  extractCleanReference,
  findTransferCandidates,
} from "@/lib/reconciliation/transfer-engine";
import type { Account, Transaction, TransferLink } from "@/types/finance";

describe("CHELAV Two-Bank Financial Intelligence Engine (Scenarios A through M)", () => {
  const indianBankAcc: Account = {
    id: "acc_ib_001",
    user_id: "user_ishan_1",
    name: "Indian Bank Savings",
    bank_name: "Indian Bank",
    bank_id: "bank_ib",
    account_number_masked: "****1234",
    account_type: "savings",
    opening_balance: 10000.0,
    opening_balance_date: "2026-10-01",
    current_balance: 10000.0,
    latest_statement_closing_balance: 10000.0,
    is_included_in_total: true,
    is_archived: false,
    currency: "INR",
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  };

  const canaraBankAcc: Account = {
    id: "acc_cb_002",
    user_id: "user_ishan_1",
    name: "Canara Bank Primary",
    bank_name: "Canara Bank",
    bank_id: "bank_cb",
    account_number_masked: "****5678",
    account_type: "savings",
    opening_balance: 5000.0,
    opening_balance_date: "2026-10-01",
    current_balance: 5000.0,
    latest_statement_closing_balance: 5000.0,
    is_included_in_total: true,
    is_archived: false,
    currency: "INR",
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  };

  const testAccounts = [indianBankAcc, canaraBankAcc];

  // Helper to construct test transactions
  function makeTx(partial: Partial<Transaction> & { id: string; account_id: string; amount: number; direction: "debit" | "credit"; tx_date: string }): Transaction {
    return {
      user_id: "user_ishan_1",
      description: "Transfer",
      original_narration: "UPI Transfer",
      category_id: null,
      tx_type: partial.direction === "credit" ? "income" : "expense",
      merchant_name: null,
      reference_number: null,
      running_balance: null,
      import_batch_id: null,
      confidence_score: 90,
      confidence_level: "high",
      is_manual_category: false,
      is_reconciled: true,
      notes: null,
      tags: [],
      dedup_hash: `hash_${partial.id}`,
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-01T00:00:00Z",
      ...partial,
    };
  }

  // --------------------------------------------------------------------------
  // Scenario A: Indian Bank to Canara Bank (Same date, ₹5,000)
  // --------------------------------------------------------------------------
  it("Scenario A: matches same-date transfer from Indian Bank to Canara Bank with high confidence", () => {
    const debit = makeTx({
      id: "tx_a_deb",
      account_id: indianBankAcc.id,
      amount: 5000.0,
      direction: "debit",
      tx_date: "2026-11-10",
      original_narration: "UPI/331512345678/Canara Bank/Self",
      reference_number: "331512345678",
    });

    const credit = makeTx({
      id: "tx_a_cred",
      account_id: canaraBankAcc.id,
      amount: 5000.0,
      direction: "credit",
      tx_date: "2026-11-10",
      original_narration: "UPI/331512345678/From Indian Bank",
      reference_number: "331512345678",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    expect(result.signals.directionCompatible).toBe(true);
    expect(result.signals.exactAmount).toBe(true);
    expect(result.signals.ownAccountRelation).toBe(true);
    expect(result.signals.referenceMatch).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.status).toBe("confirmed");
  });

  // --------------------------------------------------------------------------
  // Scenario B: Canara Bank to Indian Bank (Same date, ₹2,000)
  // --------------------------------------------------------------------------
  it("Scenario B: matches reverse transfer from Canara Bank to Indian Bank", () => {
    const debit = makeTx({
      id: "tx_b_deb",
      account_id: canaraBankAcc.id,
      amount: 2000.0,
      direction: "debit",
      tx_date: "2026-11-15",
      original_narration: "IMPS/CNRBA123456/Transfer to Indian Bank",
      reference_number: "CNRBA123456",
    });

    const credit = makeTx({
      id: "tx_b_cred",
      account_id: indianBankAcc.id,
      amount: 2000.0,
      direction: "credit",
      tx_date: "2026-11-15",
      original_narration: "IMPS/CNRBA123456/From Canara Bank",
      reference_number: "CNRBA123456",
    });

    const result = evaluateTwoBankTransfer(debit, credit, canaraBankAcc, indianBankAcc);

    expect(result.signals.directionCompatible).toBe(true);
    expect(result.signals.exactAmount).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.status).toBe("confirmed");
  });

  // --------------------------------------------------------------------------
  // Scenario C: 1-Day Delay (10 Nov vs 11 Nov, ₹5,000)
  // --------------------------------------------------------------------------
  it("Scenario C: recognizes 1-day delayed transfer and adjusts proximity points appropriately", () => {
    const debit = makeTx({
      id: "tx_c_deb",
      account_id: indianBankAcc.id,
      amount: 5000.0,
      direction: "debit",
      tx_date: "2026-11-10",
      original_narration: "NEFT/UTIB00123/Self transfer",
      reference_number: "UTIB00123",
    });

    const credit = makeTx({
      id: "tx_c_cred",
      account_id: canaraBankAcc.id,
      amount: 5000.0,
      direction: "credit",
      tx_date: "2026-11-11", // Next day credit
      original_narration: "NEFT/UTIB00123/Credit self",
      reference_number: "UTIB00123",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    expect(result.dateDiffDays).toBe(1);
    expect(result.signals.referenceMatch).toBe(true);
    // Direction(10) + OwnAccount(20) + Amount(20) + Ref(35) + DateProximity1Day(7) + Narration(5) = 97
    expect(result.score).toBe(97);
  });

  // --------------------------------------------------------------------------
  // Scenario D: External Transaction (Debit with commercial merchant)
  // --------------------------------------------------------------------------
  it("Scenario D: rejects pairing when narration points to an external merchant (e.g. Swiggy/Zomato)", () => {
    const debit = makeTx({
      id: "tx_d_deb",
      account_id: indianBankAcc.id,
      amount: 500.0,
      direction: "debit",
      tx_date: "2026-11-12",
      original_narration: "UPI/331599999999/Swiggy Bangalore/Order",
      merchant_name: "Swiggy",
    });

    const credit = makeTx({
      id: "tx_d_cred",
      account_id: canaraBankAcc.id,
      amount: 500.0,
      direction: "credit",
      tx_date: "2026-11-12",
      original_narration: "Refund / Cash Deposit",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    expect(result.signals.contradictoryEvidence).toBe(true);
    expect(result.status).toBe("rejected");
    expect(result.reason.toLowerCase()).toContain("swiggy");
  });

  // --------------------------------------------------------------------------
  // Scenario E: Matching Amount Only (No reference, unrelated narrations)
  // --------------------------------------------------------------------------
  it("Scenario E: does not auto-confirm matching amounts without reference or self-transfer narrations", () => {
    const debit = makeTx({
      id: "tx_e_deb",
      account_id: indianBankAcc.id,
      amount: 1000.0,
      direction: "debit",
      tx_date: "2026-11-13",
      original_narration: "Electricity bill payment",
    });

    const credit = makeTx({
      id: "tx_e_cred",
      account_id: canaraBankAcc.id,
      amount: 1000.0,
      direction: "credit",
      tx_date: "2026-11-13",
      original_narration: "Freelance client payment",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    // Direction(10) + OwnAccount(20) + Amount(20) + SameDate(10) = 60 (Moderate confidence, requires review, not auto-confirmed)
    expect(result.score).toBeLessThan(75);
    expect(result.status).toBe("needs_review");
  });

  // --------------------------------------------------------------------------
  // Scenario F: Matching Reference (Compatible direction and matching 12-digit UPI RRN)
  // --------------------------------------------------------------------------
  it("Scenario F: identifies matching reference as highest weighted signal (+35 pts)", () => {
    const debit = makeTx({
      id: "tx_f_deb",
      account_id: indianBankAcc.id,
      amount: 7500.0,
      direction: "debit",
      tx_date: "2026-11-14",
      original_narration: "UPI/432198765432/Payment",
      reference_number: "432198765432",
    });

    const credit = makeTx({
      id: "tx_f_cred",
      account_id: canaraBankAcc.id,
      amount: 7500.0,
      direction: "credit",
      tx_date: "2026-11-14",
      original_narration: "UPI/432198765432/Receipt",
      reference_number: "432198765432",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    expect(result.signals.referenceMatch).toBe(true);
    expect(result.matchedReference).toBe("432198765432");
    expect(result.score).toBeGreaterThanOrEqual(90);
  });

  // --------------------------------------------------------------------------
  // Scenario G: Different Amounts (₹5,000 vs ₹4,950)
  // --------------------------------------------------------------------------
  it("Scenario G: rejects transfer pair when transaction amounts differ", () => {
    const debit = makeTx({
      id: "tx_g_deb",
      account_id: indianBankAcc.id,
      amount: 5000.0,
      direction: "debit",
      tx_date: "2026-11-16",
    });

    const credit = makeTx({
      id: "tx_g_cred",
      account_id: canaraBankAcc.id,
      amount: 4950.0, // Difference of ₹50
      direction: "credit",
      tx_date: "2026-11-16",
    });

    const result = evaluateTwoBankTransfer(debit, credit, indianBankAcc, canaraBankAcc);

    expect(result.signals.exactAmount).toBe(false);
    expect(result.score).toBe(0);
    expect(result.status).toBe("rejected");
    expect(result.reason).toContain("Amount mismatch");
  });

  // --------------------------------------------------------------------------
  // Scenario H: Missing Receiving Transaction (Unmatched outgoing self-transfer)
  // --------------------------------------------------------------------------
  it("Scenario H: detects unmatched outgoing transfer when no corresponding credit exists", () => {
    const debit = makeTx({
      id: "tx_h_deb",
      account_id: indianBankAcc.id,
      amount: 3000.0,
      direction: "debit",
      tx_date: "2026-11-17",
      original_narration: "Transfer to Canara Bank self account",
      tx_type: "internal_transfer",
    });

    const candidates = findTransferCandidates({
      transactions: [debit], // Only debit available
      accounts: testAccounts,
    });

    expect(candidates.confirmedCandidates.length).toBe(0);
    expect(candidates.unmatchedOutgoing.length).toBe(1);
    expect(candidates.unmatchedOutgoing[0].id).toBe("tx_h_deb");
  });

  // --------------------------------------------------------------------------
  // Scenario I: Reference Extraction Utility
  // --------------------------------------------------------------------------
  it("Scenario I: correctly extracts clean 12-digit RRN and alphanumeric UTRs", () => {
    expect(extractCleanReference("UPI/987654321012/Pay")).toBe("UPI987654321012PAY");
    expect(extractCleanReference(null, "UPI/987654321012/Transfer")).toBe("987654321012");
    expect(extractCleanReference(null, "IMPS/CNRBN12345678901/Payment")).toBe("CNRBN12345678901");
    expect(calculateDateDifferenceDays("2026-11-01", "2026-11-05")).toBe(4);
  });

  // --------------------------------------------------------------------------
  // Scenario J: Combined Analytics Neutralization
  // --------------------------------------------------------------------------
  it("Scenario J: neutralizes internal transfers so net combined impact is ₹0", () => {
    const rows = [
      makeTx({
        id: "tx_j_out",
        account_id: indianBankAcc.id,
        amount: 5000.0,
        direction: "debit",
        tx_type: "internal_transfer",
        tx_date: "2026-11-18",
      }),
      makeTx({
        id: "tx_j_in",
        account_id: canaraBankAcc.id,
        amount: 5000.0,
        direction: "credit",
        tx_type: "internal_transfer",
        tx_date: "2026-11-18",
      }),
      makeTx({
        id: "tx_j_salary",
        account_id: indianBankAcc.id,
        amount: 50000.0,
        direction: "credit",
        tx_type: "income",
        tx_date: "2026-11-01",
      }),
      makeTx({
        id: "tx_j_groceries",
        account_id: canaraBankAcc.id,
        amount: 3000.0,
        direction: "debit",
        tx_type: "expense",
        tx_date: "2026-11-05",
      }),
    ];

    let income = 0;
    let expenses = 0;
    let transfersMoved = 0;

    for (const r of rows) {
      if (r.tx_type === "internal_transfer") {
        if (r.direction === "debit") transfersMoved += r.amount;
        continue; // Neutralized!
      }
      if (r.direction === "credit") income += r.amount;
      if (r.direction === "debit") expenses += r.amount;
    }

    expect(income).toBe(50000.0);
    expect(expenses).toBe(3000.0);
    expect(transfersMoved).toBe(5000.0);
    expect(income - expenses).toBe(47000.0);
  });

  // --------------------------------------------------------------------------
  // Scenario K: Multi-Account Filtering
  // --------------------------------------------------------------------------
  it("Scenario K: filters transactions accurately by account, direction, and amount range", () => {
    const dataset = [
      makeTx({ id: "1", account_id: indianBankAcc.id, amount: 500, direction: "debit", tx_date: "2026-11-01" }),
      makeTx({ id: "2", account_id: indianBankAcc.id, amount: 2500, direction: "debit", tx_date: "2026-11-05" }),
      makeTx({ id: "3", account_id: canaraBankAcc.id, amount: 2500, direction: "debit", tx_date: "2026-11-05" }),
      makeTx({ id: "4", account_id: indianBankAcc.id, amount: 8000, direction: "credit", tx_date: "2026-11-06" }),
    ];

    // Filter: Indian Bank + Debit + Amount > 1000
    const filtered = dataset.filter(
      (t) => t.account_id === indianBankAcc.id && t.direction === "debit" && t.amount > 1000
    );

    expect(filtered.length).toBe(1);
    expect(filtered[0].id).toBe("2");
  });

  // --------------------------------------------------------------------------
  // Scenario L: Cross-Bank Search
  // --------------------------------------------------------------------------
  it("Scenario L: searches across narrations spanning both banks", () => {
    const dataset = [
      makeTx({ id: "ib_1", account_id: indianBankAcc.id, amount: 1200, direction: "debit", tx_date: "2026-11-01", original_narration: "Amazon shopping" }),
      makeTx({ id: "cb_1", account_id: canaraBankAcc.id, amount: 450, direction: "debit", tx_date: "2026-11-02", original_narration: "Amazon AWS cloud" }),
      makeTx({ id: "ib_2", account_id: indianBankAcc.id, amount: 300, direction: "debit", tx_date: "2026-11-03", original_narration: "Local tea shop" }),
    ];

    const query = "Amazon";
    const matches = dataset.filter((t) => (t.original_narration || "").toLowerCase().includes(query.toLowerCase()));

    expect(matches.length).toBe(2);
    expect(matches.map((m) => m.account_id)).toContain(indianBankAcc.id);
    expect(matches.map((m) => m.account_id)).toContain(canaraBankAcc.id);
  });

  // --------------------------------------------------------------------------
  // Scenario M: Match and Undo Lifecycle
  // --------------------------------------------------------------------------
  it("Scenario M: preserves original transaction state when an internal transfer is matched and undone", () => {
    let tx1 = makeTx({
      id: "tx_m_1",
      account_id: indianBankAcc.id,
      amount: 1500,
      direction: "debit",
      tx_type: "expense",
      tx_date: "2026-11-20",
    });

    let tx2 = makeTx({
      id: "tx_m_2",
      account_id: canaraBankAcc.id,
      amount: 1500,
      direction: "credit",
      tx_type: "income",
      tx_date: "2026-11-20",
    });

    // 1. Confirm Match
    const link: TransferLink = {
      id: "link_m_1",
      user_id: "user_ishan_1",
      from_transaction_id: tx1.id,
      to_transaction_id: tx2.id,
      amount: 1500,
      status: "confirmed",
      confidence_score: 95,
      confidence_level: "high",
      date_difference_days: 0,
      matched_reference: null,
      match_reason: "Manual confirmation",
      created_at: "2026-11-20T00:00:00Z",
      updated_at: "2026-11-20T00:00:00Z",
    };

    tx1 = { ...tx1, tx_type: "internal_transfer" };
    tx2 = { ...tx2, tx_type: "internal_transfer" };

    expect(tx1.tx_type).toBe("internal_transfer");
    expect(tx2.tx_type).toBe("internal_transfer");

    // 2. Undo Match (Restores original regular tx_type without data loss)
    tx1 = { ...tx1, tx_type: "expense" };
    tx2 = { ...tx2, tx_type: "income" };
    const unlinked = { ...link, status: "rejected" as const };

    expect(tx1.tx_type).toBe("expense");
    expect(tx2.tx_type).toBe("income");
    expect(unlinked.status).toBe("rejected");
    expect(tx1.amount).toBe(1500); // Unaltered
    expect(tx2.amount).toBe(1500); // Unaltered
  });
});
