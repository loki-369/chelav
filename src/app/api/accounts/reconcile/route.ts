import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const specificAccountId = body?.accountId as string | undefined;

  // 1. Fetch target account(s)
  let accQuery = supabase
    .from("accounts")
    .select("id, name, bank_name, opening_balance, current_balance, is_archived")
    .eq("user_id", user.id);

  if (specificAccountId) {
    accQuery = accQuery.eq("id", specificAccountId);
  } else {
    accQuery = accQuery.eq("is_archived", false);
  }

  const { data: accounts, error: accErr } = await accQuery;
  if (accErr || !accounts || accounts.length === 0) {
    return NextResponse.json(
      { error: "No accounts found to reconcile", details: accErr?.message },
      { status: 404 }
    );
  }

  const results = [];

  for (const acc of accounts) {
    // 2. Fetch all transactions for this account to compute ledger delta
    const { data: txs } = await supabase
      .from("transactions")
      .select("id, amount, direction, running_balance, tx_date, created_at")
      .eq("account_id", acc.id)
      .eq("user_id", user.id)
      .order("tx_date", { ascending: true });

    const totalCredits = (txs ?? [])
      .filter((t) => t.direction === "credit")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const totalDebits = (txs ?? [])
      .filter((t) => t.direction === "debit")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const ledgerDelta = roundMoney(totalCredits - totalDebits);

    // 3. Find latest statement closing balance / snapshot
    let latestClosingBalance: number | null = null;
    let latestOpeningBalance: number | null = null;
    let source = "transactions_delta";

    // A) Try statement_snapshots
    try {
      const { data: snapshots } = await supabase
        .from("statement_snapshots")
        .select("closing_balance, opening_balance, statement_period_end")
        .eq("account_id", acc.id)
        .eq("user_id", user.id)
        .order("statement_period_end", { ascending: false })
        .limit(1);

      if (snapshots && snapshots.length > 0 && snapshots[0].closing_balance !== null) {
        latestClosingBalance = Number(snapshots[0].closing_balance);
        latestOpeningBalance = snapshots[0].opening_balance !== null ? Number(snapshots[0].opening_balance) : null;
        source = "statement_snapshot";
      }
    } catch {
      // safe fallback
    }

    // B) Try reconciliation_records if not found
    if (latestClosingBalance === null) {
      try {
        const { data: recs } = await supabase
          .from("reconciliation_records")
          .select("statement_closing_balance, statement_opening_balance, created_at")
          .eq("account_id", acc.id)
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(1);

        if (recs && recs.length > 0 && recs[0].statement_closing_balance !== null) {
          latestClosingBalance = Number(recs[0].statement_closing_balance);
          latestOpeningBalance = recs[0].statement_opening_balance !== null ? Number(recs[0].statement_opening_balance) : null;
          source = "reconciliation_record";
        }
      } catch {
        // safe fallback
      }
    }

    // C) Try latest transaction with running_balance
    if (latestClosingBalance === null && txs && txs.length > 0) {
      const txsWithBalance = [...txs]
        .reverse()
        .find((t) => t.running_balance !== null && t.running_balance !== undefined && !isNaN(Number(t.running_balance)));

      if (txsWithBalance) {
        latestClosingBalance = Number(txsWithBalance.running_balance);
        source = "latest_transaction_running_balance";
      }
    }

    // 4. Calculate reconciled balances
    let currentOpening = Number(acc.opening_balance ?? 0);
    let newOpening = currentOpening;
    let newCurrentBalance = roundMoney(currentOpening + ledgerDelta);

    if (latestClosingBalance !== null) {
      // If opening balance was 0 or unanchored, or if there's a discrepancy, anchor opening balance
      if (currentOpening === 0 || Math.abs(newCurrentBalance - latestClosingBalance) > 0.01) {
        if (currentOpening === 0) {
          // Implied opening balance to exactly match verified statement closing:
          newOpening = roundMoney(latestClosingBalance - ledgerDelta);
        } else if (latestOpeningBalance !== null && (txs?.length ?? 0) > 0) {
          // Use statement opening balance if provided
          newOpening = latestOpeningBalance;
        }
        newCurrentBalance = latestClosingBalance;
      }
    }

    // 5. Update account in database
    const updatePayload: Record<string, unknown> = {
      current_balance: newCurrentBalance,
      updated_at: new Date().toISOString(),
    };
    if (newOpening !== currentOpening) {
      updatePayload.opening_balance = newOpening;
    }

    let updateRes = await supabase
      .from("accounts")
      .update(updatePayload)
      .eq("id", acc.id)
      .eq("user_id", user.id);

    if (updateRes.error) {
      const adminClient = createAdminClient();
      if (adminClient) {
        await adminClient
          .from("accounts")
          .update(updatePayload)
          .eq("id", acc.id);
      }
    }

    results.push({
      accountId: acc.id,
      accountName: acc.name,
      previousBalance: Number(acc.current_balance),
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

  return NextResponse.json({
    success: true,
    reconciledCount: results.length,
    accounts: results,
  });
}
