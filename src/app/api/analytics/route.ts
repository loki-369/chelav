import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { roundMoney } from "@/lib/format";
import { reconcileAccountBalances } from "@/lib/reconciliation/account-balance";

const NON_EXPENSE_TYPES = new Set([
  "internal_transfer",
  "cash_withdrawal",
  "cash_deposit",
]);

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month") || new Date().toISOString().slice(0, 7); // YYYY-MM
  const period = searchParams.get("period") || "month"; // month | week | year
  const accountId = searchParams.get("accountId") || "";
  const bankId = searchParams.get("bankId") || "";

  const [y, m] = month.split("-").map(Number);
  let startDate: string;
  let endDate: string;

  if (period === "year") {
    startDate = `${y}-01-01`;
    endDate = `${y}-12-31`;
  } else if (period === "week") {
    const now = new Date();
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    startDate = start.toISOString().slice(0, 10);
    endDate = now.toISOString().slice(0, 10);
  } else {
    startDate = `${month}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    endDate = `${month}-${String(lastDay).padStart(2, "0")}`;
  }

  // Fetch accounts with fallback for missing 0003 columns/tables
  type AccountRow = {
    id: string;
    name: string;
    bank_id?: string | null;
    bank_name?: string | null;
    current_balance: number;
    opening_balance: number;
    is_included_in_total: boolean;
    banks?: { id?: string; name?: string; code?: string | null } | null;
  };

  let rawAccounts: AccountRow[] = [];

  const accountsQuery = await supabase
    .from("accounts")
    .select("id, name, bank_id, bank_name, current_balance, opening_balance, is_included_in_total, is_archived, banks(id, name, code)")
    .eq("user_id", user.id)
    .eq("is_archived", false);

  if (accountsQuery.error) {
    const fallbackAccounts = await supabase
      .from("accounts")
      .select("id, name, bank_name, current_balance, opening_balance, is_included_in_total")
      .eq("user_id", user.id);
    rawAccounts = (fallbackAccounts.data ?? []) as typeof rawAccounts;
  } else {
    rawAccounts = (accountsQuery.data ?? []) as typeof rawAccounts;
  }

  // Auto-heal: If any account has negative balance or unanchored opening balance (0),
  // reconcile against statement snapshots / transactions ledger immediately
  const hasUnreconciledAccount = rawAccounts.some(
    (a) => Number(a.current_balance) < 0 || Number(a.opening_balance) === 0
  );

  if (hasUnreconciledAccount) {
    try {
      const reconciled = await reconcileAccountBalances(supabase, user.id);
      if (reconciled.length > 0) {
        const recMap = new Map(reconciled.map((r) => [r.accountId, r]));
        rawAccounts = rawAccounts.map((a) => {
          const rec = recMap.get(a.id);
          if (rec) {
            return {
              ...a,
              current_balance: rec.reconciledBalance,
              opening_balance: rec.openingBalance,
            };
          }
          return a;
        });
      }
    } catch {
      // safe fallback
    }
  }

  const banksRes = await supabase
    .from("banks")
    .select("id, name, code, icon")
    .eq("user_id", user.id);

  const banks = banksRes.data ?? [];

  // Determine which accounts are in scope
  let scopedAccountIds: string[] = [];
  if (accountId) {
    scopedAccountIds = [accountId];
  } else if (bankId) {
    scopedAccountIds = rawAccounts.filter((a) => a.bank_id === bankId).map((a) => a.id);
  } else {
    scopedAccountIds = rawAccounts.map((a) => a.id);
  }

  let txQuery = supabase
    .from("transactions")
    .select("tx_date, amount, direction, tx_type, merchant_name, account_id, categories(name)")
    .eq("user_id", user.id)
    .gte("tx_date", startDate)
    .lte("tx_date", endDate)
    .order("tx_date", { ascending: true });

  if (scopedAccountIds.length > 0) {
    txQuery = txQuery.in("account_id", scopedAccountIds);
  } else if (accountId || bankId) {
    // Selected a bank or account with no accounts/txs
    txQuery = txQuery.eq("account_id", "00000000-0000-0000-0000-000000000000");
  }

  const { data: txRows, error: txError } = await txQuery;
  if (txError) {
    return NextResponse.json({ error: txError.message }, { status: 500 });
  }

  const rows = txRows ?? [];
  let totalIncome = 0;
  let totalExpenses = 0;
  let totalDebits = 0;
  let totalCredits = 0;
  let totalTransfersIn = 0;
  let totalTransfersOut = 0;

  const byCategory = new Map<string, number>();
  const byDay = new Map<string, number>();
  const byMerchant = new Map<string, { total: number; count: number }>();
  const byAccountMetrics = new Map<string, { income: number; expenses: number; transfersIn: number; transfersOut: number; txCount: number }>();

  for (const row of rows) {
    const amt = Number(row.amount);
    const accId = row.account_id;
    const accPrev = byAccountMetrics.get(accId) ?? { income: 0, expenses: 0, transfersIn: 0, transfersOut: 0, txCount: 0 };
    accPrev.txCount++;

    if (row.direction === "credit") {
      totalCredits = roundMoney(totalCredits + amt);
    } else {
      totalDebits = roundMoney(totalDebits + amt);
    }

    if (row.tx_type === "internal_transfer") {
      if (row.direction === "credit") {
        totalTransfersIn = roundMoney(totalTransfersIn + amt);
        accPrev.transfersIn = roundMoney(accPrev.transfersIn + amt);
      } else {
        totalTransfersOut = roundMoney(totalTransfersOut + amt);
        accPrev.transfersOut = roundMoney(accPrev.transfersOut + amt);
      }
      byAccountMetrics.set(accId, accPrev);
      continue; // Internal transfers are neutralized from combined income & expenses
    }

    if (NON_EXPENSE_TYPES.has(row.tx_type)) {
      byAccountMetrics.set(accId, accPrev);
      continue;
    }

    if (row.direction === "credit") {
      totalIncome = roundMoney(totalIncome + amt);
      accPrev.income = roundMoney(accPrev.income + amt);
    } else {
      totalExpenses = roundMoney(totalExpenses + amt);
      accPrev.expenses = roundMoney(accPrev.expenses + amt);
      const catName = (row.categories as { name?: string } | null)?.name ?? "Uncategorised";
      byCategory.set(catName, roundMoney((byCategory.get(catName) ?? 0) + amt));
      byDay.set(row.tx_date, roundMoney((byDay.get(row.tx_date) ?? 0) + amt));

      const merch = row.merchant_name || "Unknown";
      const prevM = byMerchant.get(merch) ?? { total: 0, count: 0 };
      byMerchant.set(merch, {
        total: roundMoney(prevM.total + amt),
        count: prevM.count + 1,
      });
    }
    byAccountMetrics.set(accId, accPrev);
  }

  // Build Bank Comparison Matrix
  const bankMetricsMap = new Map<string, {
    bankId: string;
    bankName: string;
    accountCount: number;
    balance: number;
    income: number;
    expenses: number;
    netCashFlow: number;
  }>();

  for (const acc of rawAccounts) {
    const bId = acc.bank_id || "unassigned";
    const bName = (acc.banks as { name?: string } | null)?.name || acc.bank_name || "Other / Unassigned";
    const prevB = bankMetricsMap.get(bId) ?? {
      bankId: bId,
      bankName: bName,
      accountCount: 0,
      balance: 0,
      income: 0,
      expenses: 0,
      netCashFlow: 0,
    };

    const accMetric = byAccountMetrics.get(acc.id) ?? { income: 0, expenses: 0, txCount: 0 };
    prevB.accountCount++;
    prevB.balance = roundMoney(prevB.balance + Number(acc.current_balance));
    prevB.income = roundMoney(prevB.income + accMetric.income);
    prevB.expenses = roundMoney(prevB.expenses + accMetric.expenses);
    prevB.netCashFlow = roundMoney(prevB.income - prevB.expenses);
    bankMetricsMap.set(bId, prevB);
  }

  const bankComparison = Array.from(bankMetricsMap.values()).sort((a, b) => b.balance - a.balance);

  const categoryBreakdown = Array.from(byCategory.entries())
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total);

  const dailySpending = Array.from(byDay.entries())
    .map(([date, total]) => ({ date, total }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const topMerchants = Array.from(byMerchant.entries())
    .map(([name, v]) => ({ name, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  const activeDays = Math.max(1, dailySpending.length);
  const avgDailySpending = roundMoney(totalExpenses / activeDays);

  const accounts = rawAccounts.map((a) => {
    const m = byAccountMetrics.get(a.id) ?? { income: 0, expenses: 0, txCount: 0 };
    return {
      id: a.id,
      name: a.name,
      bank_id: a.bank_id,
      bank_name: (a.banks as { name?: string } | null)?.name || a.bank_name || null,
      current_balance: Number(a.current_balance),
      is_included_in_total: a.is_included_in_total,
      periodIncome: m.income,
      periodExpenses: m.expenses,
      periodNetFlow: roundMoney(m.income - m.expenses),
      txCount: m.txCount,
    };
  });

  const scopedAccounts = accounts.filter((a) => scopedAccountIds.includes(a.id));
  const consolidatedBalance = roundMoney(
    scopedAccounts
      .filter((a) => (!accountId && !bankId ? a.is_included_in_total : true))
      .reduce((s, a) => s + a.current_balance, 0)
  );

  const observations: string[] = [];
  if (categoryBreakdown.length > 0) {
    const top = categoryBreakdown[0];
    observations.push(
      `${top.name} is your highest spending category at ₹${top.total.toLocaleString("en-IN")}.`
    );
  }
  if (rows.length >= 5 && avgDailySpending > 0) {
    observations.push(
      `Your average spending on active days is ₹${avgDailySpending.toLocaleString("en-IN")}.`
    );
  }
  if (bankComparison.length > 1 && !bankId && !accountId) {
    const highestBalBank = bankComparison[0];
    observations.push(
      `${highestBalBank.bankName} holds your highest balance (₹${highestBalBank.balance.toLocaleString("en-IN")}).`
    );
  }

  return NextResponse.json({
    period,
    startDate,
    endDate,
    selectedFilter: {
      type: accountId ? "account" : bankId ? "bank" : "all",
      id: accountId || bankId || null,
    },
    consolidatedBalance,
    totalIncome,
    totalExpenses,
    totalDebits,
    totalCredits,
    totalTransfersIn,
    totalTransfersOut,
    netCashFlow: roundMoney(totalIncome - totalExpenses),
    avgDailySpending,
    categoryBreakdown,
    dailySpending,
    topMerchants,
    accounts,
    banks,
    bankComparison,
    observations,
  });
}
