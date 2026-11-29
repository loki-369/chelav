import { describe, it, expect } from "vitest";
import { reconcileAccountBalances, roundMoney } from "../account-balance";

describe("Account Balance Auto-Reconciliation Engine", () => {
  it("auto-reconciles unanchored negative balance (-₹3,817.96) to exact bank statement balance (₹400.05)", async () => {
    // Mock Supabase client
    const mockAccounts = [
      {
        id: "acc_ib_0318",
        name: "Indian Bank",
        bank_name: "Main Acc",
        opening_balance: 0,
        current_balance: -3817.96,
        latest_statement_closing_balance: 400.05,
        is_archived: false,
      },
    ];

    // Transactions sum to net -3,817.96 (Credits 48,191.00, Debits 52,008.96 or similar)
    const mockTxs = [
      { id: "tx1", amount: 48191.00, direction: "credit", running_balance: null, tx_date: "2026-11-01", created_at: "2026-11-01T00:00:00Z" },
      { id: "tx2", amount: 52008.96, direction: "debit", running_balance: 400.05, tx_date: "2026-11-28", created_at: "2026-11-28T00:00:00Z" },
    ];

    let updatedPayload: any = null;

    const mockSupabase = {
      from: (table: string) => {
        if (table === "accounts") {
          return {
            select: () => ({
              eq: (field1: string, val1: any) => ({
                eq: (field2: string, val2: any) => Promise.resolve({ data: mockAccounts, error: null }),
              }),
            }),
            update: (payload: any) => ({
              eq: () => ({
                eq: () => {
                  updatedPayload = payload;
                  return Promise.resolve({ error: null });
                },
              }),
            }),
          };
        }
        if (table === "transactions") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    order: () => Promise.resolve({ data: mockTxs, error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      },
    } as any;

    const results = await reconcileAccountBalances(mockSupabase, "user_123");

    expect(results).toHaveLength(1);
    const res = results[0];
    expect(res.accountName).toBe("Indian Bank");
    expect(res.previousBalance).toBe(-3817.96);
    expect(res.reconciledBalance).toBe(400.05);
    // Implied opening balance: 400.05 - (48191.00 - 52008.96) = 400.05 - (-3817.96) = 4218.01
    expect(res.openingBalance).toBe(4218.01);
    expect(res.ledgerDelta).toBe(-3817.96);
    expect(roundMoney(res.openingBalance + res.ledgerDelta)).toBe(400.05);

    // Database payload was updated
    expect(updatedPayload).not.toBeNull();
    expect(updatedPayload.current_balance).toBe(400.05);
    expect(updatedPayload.opening_balance).toBe(4218.01);
  });

  it("handles alternative statement closing balance of ₹460.05 accurately", async () => {
    const mockAccounts = [
      {
        id: "acc_ib_0318",
        name: "Indian Bank",
        bank_name: "Main Acc",
        opening_balance: 0,
        current_balance: -3817.96,
        latest_statement_closing_balance: 460.05,
        is_archived: false,
      },
    ];

    const mockTxs = [
      { id: "tx1", amount: 1000.00, direction: "credit", running_balance: null, tx_date: "2026-11-01", created_at: "2026-11-01T00:00:00Z" },
      { id: "tx2", amount: 4817.96, direction: "debit", running_balance: 460.05, tx_date: "2026-11-27", created_at: "2026-11-27T00:00:00Z" },
    ];

    const mockSupabase = {
      from: (table: string) => {
        if (table === "accounts") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ data: mockAccounts, error: null }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ error: null }),
              }),
            }),
          };
        }
        if (table === "transactions") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    order: () => Promise.resolve({ data: mockTxs, error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      },
    } as any;

    const results = await reconcileAccountBalances(mockSupabase, "user_123");
    expect(results).toHaveLength(1);
    expect(results[0].reconciledBalance).toBe(460.05);
    expect(results[0].openingBalance).toBe(4278.01);
    expect(roundMoney(results[0].openingBalance + results[0].ledgerDelta)).toBe(460.05);
  });
});
