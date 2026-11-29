import { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ReconcileResult {
  accountId: string;
  accountName: string;
  previousBalance: number;
  reconciledBalance: number;
  openingBalance: number;
  totalCredits: number;
  totalDebits: number;
  ledgerDelta: number;
  statementClosingVerified: number | null;
  source: string;
  txCount: number;
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

interface AccountRow {
  id: string;
  name: string;
  bank_name?: string | null;
  opening_balance: number;
  current_balance: number;
  latest_statement_closing_balance?: number | null;
  is_archived?: boolean;
}

export async function reconcileAccountBalances(
  supabase: SupabaseClient,
  userId: string,
  specificAccountId?: string
): Promise<ReconcileResult[]> {
  // 1. Fetch target account(s)
  let accQuery = supabase
    .from("accounts")
    .select("id, name, bank_name, opening_balance, current_balance, latest_statement_closing_balance, is_archived")
    .eq("user_id", userId);

  if (specificAccountId) {
    accQuery = accQuery.eq("id", specificAccountId);
  } else {
    accQuery = accQuery.eq("is_archived", false);
  }

  let accounts: AccountRow[] = [];
  const accResult = await accQuery;

  if (accResult.error) {
    // Fallback if latest_statement_closing_balance column doesn't exist
    const fallbackQuery = await supabase
      .from("accounts")
      .select("id, name, bank_name, opening_balance, current_balance, is_archived")
      .eq("user_id", userId)
      .eq("is_archived", false);
    accounts = (fallbackQuery.data ?? []) as AccountRow[];
  } else {
    accounts = (accResult.data ?? []) as AccountRow[];
  }

  if (!accounts || accounts.length === 0) {
    return [];
  }

  const results: ReconcileResult[] = [];

  for (const acc of accounts) {
    // 2. Fetch all transactions for this account
    const { data: txs } = await supabase
      .from("transactions")
      .select("id, amount, direction, running_balance, tx_date, created_at")
      .eq("account_id", acc.id)
      .eq("user_id", userId)
      .order("tx_date", { ascending: true })
      .order("created_at", { ascending: true });

    const totalCredits = (txs ?? [])
      .filter((t) => t.direction === "credit")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const totalDebits = (txs ?? [])
      .filter((t) => t.direction === "debit")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const ledgerDelta = roundMoney(totalCredits - totalDebits);

    // 3. Find latest verified statement closing balance / snapshot
    let latestClosingBalance: number | null =
      acc.latest_statement_closing_balance !== undefined &&
      acc.latest_statement_closing_balance !== null
        ? Number(acc.latest_statement_closing_balance)
        : null;
    let latestOpeningBalance: number | null = null;
    let source = latestClosingBalance !== null ? "account_verified_closing" : "transactions_delta";

    // A) Try statement_snapshots if not yet found
    if (latestClosingBalance === null) {
      try {
        const { data: snapshots } = await supabase
          .from("statement_snapshots")
          .select("closing_balance, opening_balance, statement_period_end")
          .eq("account_id", acc.id)
          .eq("user_id", userId)
          .order("statement_period_end", { ascending: false })
          .limit(1);

        if (snapshots && snapshots.length > 0 && snapshots[0].closing_balance !== null) {
          latestClosingBalance = Number(snapshots[0].closing_balance);
          latestOpeningBalance =
            snapshots[0].opening_balance !== null ? Number(snapshots[0].opening_balance) : null;
          source = "statement_snapshot";
        }
      } catch {
        // safe fallback
      }
    }

    // B) Try reconciliation_records if not found
    if (latestClosingBalance === null) {
      try {
        const { data: recs } = await supabase
          .from("reconciliation_records")
          .select("statement_closing_balance, statement_opening_balance, created_at")
          .eq("account_id", acc.id)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(1);

        if (recs && recs.length > 0 && recs[0].statement_closing_balance !== null) {
          latestClosingBalance = Number(recs[0].statement_closing_balance);
          latestOpeningBalance =
            recs[0].statement_opening_balance !== null
              ? Number(recs[0].statement_opening_balance)
              : null;
          source = "reconciliation_record";
        }
      } catch {
        // safe fallback
      }
    }

    // C) Try latest transaction with non-null running_balance
    if (latestClosingBalance === null && txs && txs.length > 0) {
      const txsWithBalance = [...txs]
        .reverse()
        .find(
          (t) =>
            t.running_balance !== null &&
            t.running_balance !== undefined &&
            !isNaN(Number(t.running_balance))
        );

      if (txsWithBalance) {
        latestClosingBalance = Number(txsWithBalance.running_balance);
        source = "latest_transaction_running_balance";
      }
    }

    // D) Try transaction_statement_sources if table exists
    if (latestClosingBalance === null) {
      try {
        const { data: sources } = await supabase
          .from("transaction_statement_sources")
          .select("extracted_running_balance, statement_period_end, created_at")
          .eq("account_id", acc.id)
          .eq("user_id", userId)
          .not("extracted_running_balance", "is", null)
          .order("statement_period_end", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1);

        if (sources && sources.length > 0 && sources[0].extracted_running_balance !== null) {
          latestClosingBalance = Number(sources[0].extracted_running_balance);
          source = "statement_source_provenance";
        }
      } catch {
        // safe fallback
      }
    }

    // 4. Calculate reconciled balances
    const currentOpening = Number(acc.opening_balance ?? 0);
    let newOpening = currentOpening;
    let newCurrentBalance = roundMoney(currentOpening + ledgerDelta);

    if (latestClosingBalance !== null) {
      // If opening balance was 0 or unanchored, or if there is a discrepancy with bank figure
      if (currentOpening === 0 || Math.abs(newCurrentBalance - latestClosingBalance) > 0.01) {
        if (currentOpening === 0) {
          // Implied opening balance to match bank verified closing:
          // Opening = Closing - (Credits - Debits)
          newOpening = roundMoney(latestClosingBalance - ledgerDelta);
        } else if (latestOpeningBalance !== null && (txs?.length ?? 0) > 0) {
          newOpening = latestOpeningBalance;
        }
        newCurrentBalance = latestClosingBalance;
      }
    }

    // 5. Update account in database if there is any difference
    const currentAccBal = Number(acc.current_balance ?? 0);
    const needsUpdate =
      Math.abs(currentAccBal - newCurrentBalance) > 0.001 ||
      Math.abs(currentOpening - newOpening) > 0.001;

    if (needsUpdate) {
      const updatePayload: Record<string, unknown> = {
        current_balance: newCurrentBalance,
        opening_balance: newOpening,
        updated_at: new Date().toISOString(),
      };
      if (latestClosingBalance !== null) {
        updatePayload.latest_statement_closing_balance = latestClosingBalance;
      }

      let updateRes = await supabase
        .from("accounts")
        .update(updatePayload)
        .eq("id", acc.id)
        .eq("user_id", userId);

      if (updateRes.error) {
        const adminClient = createAdminClient();
        if (adminClient) {
          await adminClient.from("accounts").update(updatePayload).eq("id", acc.id);
        }
      }
    }

    results.push({
      accountId: acc.id,
      accountName: acc.name,
      previousBalance: currentAccBal,
      reconciledBalance: newCurrentBalance,
      openingBalance: newOpening,
      totalCredits: roundMoney(totalCredits),
      totalDebits: roundMoney(totalDebits),
      ledgerDelta,
      statementClosingVerified: latestClosingBalance,
      source,
      txCount: txs?.length ?? 0,
    });
  }

  return results;
}
