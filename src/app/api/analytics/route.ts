import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { roundMoney } from "@/lib/format";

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

  let txQuery = supabase
    .from("transactions")
    .select("tx_date, amount, direction, tx_type, merchant_name, account_id, categories(name)")
    .eq("user_id", user.id)
    .gte("tx_date", startDate)
    .lte("tx_date", endDate)
    .order("tx_date", { ascending: true });

  if (accountId) {
    txQuery = txQuery.eq("account_id", accountId);
  }

  const [txRes, accountsRes] = await Promise.all([
    txQuery,
    supabase
      .from("accounts")
      .select("id, name, current_balance, is_included_in_total")
      .eq("user_id", user.id),
  ]);

  if (txRes.error) {
    return NextResponse.json({ error: txRes.error.message }, { status: 500 });
  }

  const rows = txRes.data ?? [];
  let totalIncome = 0;
  let totalExpenses = 0;

  const byCategory = new Map<string, number>();
  const byDay = new Map<string, number>();
  const byMerchant = new Map<string, { total: number; count: number }>();

  for (const row of rows) {
    const amt = Number(row.amount);
    if (NON_EXPENSE_TYPES.has(row.tx_type)) {
      continue; // Never double-count internal transfers or cash movements
    }

    if (row.direction === "credit") {
      totalIncome = roundMoney(totalIncome + amt);
    } else {
      totalExpenses = roundMoney(totalExpenses + amt);
      const catName =
        (row.categories as { name?: string } | null)?.name ?? "Uncategorised";
      byCategory.set(catName, roundMoney((byCategory.get(catName) ?? 0) + amt));
      byDay.set(row.tx_date, roundMoney((byDay.get(row.tx_date) ?? 0) + amt));

      const merch = row.merchant_name || "Unknown";
      const prev = byMerchant.get(merch) ?? { total: 0, count: 0 };
      byMerchant.set(merch, {
        total: roundMoney(prev.total + amt),
        count: prev.count + 1,
      });
    }
  }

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

  // Generate factual observations only when sufficient data exists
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

  const accounts = (accountsRes.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    current_balance: Number(a.current_balance),
    is_included_in_total: a.is_included_in_total,
  }));

  const consolidatedBalance = roundMoney(
    accounts
      .filter((a) => a.is_included_in_total)
      .reduce((s, a) => s + a.current_balance, 0)
  );

  return NextResponse.json({
    period,
    startDate,
    endDate,
    consolidatedBalance,
    totalIncome,
    totalExpenses,
    netCashFlow: roundMoney(totalIncome - totalExpenses),
    avgDailySpending,
    categoryBreakdown,
    dailySpending,
    topMerchants,
    accounts,
    observations,
  });
}
