import { describe, it, expect } from "vitest";
import { evaluateStatementContinuity } from "@/lib/reconciliation/continuity";
import type { StatementSnapshot } from "@/types/finance";

describe("Statement Balance Continuity & Reconciliation Engine", () => {
  const dummySnapshots: StatementSnapshot[] = [
    {
      id: "s1",
      user_id: "u1",
      account_id: "acc1",
      import_batch_id: "b1",
      source_filename: "statement_oct_2026.pdf",
      statement_period_start: "2026-10-01",
      statement_period_end: "2026-10-31",
      opening_balance: 10000.0,
      closing_balance: 15000.0,
      total_debits: 8000.0,
      total_credits: 13000.0,
      transaction_count: 24,
      currency: "INR",
      balance_source: "explicit_statement",
      confidence_score: 98,
      reconciliation_status: "matched",
      discrepancy_amount: 0.0,
      continuity_status: "unverified",
      created_at: "2026-11-01T00:00:00Z",
    },
  ];

  it("detects exact matched continuity between consecutive statements", () => {
    const res = evaluateStatementContinuity({
      newStart: "2026-11-01",
      newEnd: "2026-11-30",
      newOpeningBalance: 15000.0,
      newClosingBalance: 12000.0,
      existingSnapshots: dummySnapshots,
    });

    expect(res.status).toBe("matched");
    expect(res.differenceAmount).toBe(0);
    expect(res.message).toContain("Perfect continuity");
  });

  it("detects mismatch when opening balance does not equal previous closing balance", () => {
    const res = evaluateStatementContinuity({
      newStart: "2026-11-01",
      newEnd: "2026-11-30",
      newOpeningBalance: 14500.0, // Should be 15000.0
      newClosingBalance: 12000.0,
      existingSnapshots: dummySnapshots,
    });

    expect(res.status).toBe("mismatch");
    expect(Math.abs(res.differenceAmount)).toBe(500.0);
    expect(res.message).toContain("Continuity discrepancy");
  });

  it("detects gap when there is a significant missing statement period", () => {
    const res = evaluateStatementContinuity({
      newStart: "2026-12-01", // Missed November!
      newEnd: "2026-12-31",
      newOpeningBalance: 15000.0,
      newClosingBalance: 18000.0,
      existingSnapshots: dummySnapshots,
    });

    expect(res.status).toBe("gap");
    expect(res.gapDays).toBeGreaterThan(14);
  });

  it("detects exact duplicate/overlapping statement periods", () => {
    const res = evaluateStatementContinuity({
      newStart: "2026-10-01",
      newEnd: "2026-10-31",
      newOpeningBalance: 10000.0,
      newClosingBalance: 15000.0,
      existingSnapshots: dummySnapshots,
    });

    expect(res.status).toBe("overlapping");
    expect(res.message).toContain("Exact period duplicate");
  });
});
