import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseStatementFile } from "@/lib/parsers";
import type { TransactionRule } from "@/types/finance";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = formData.get("file");
  let accountId = String(formData.get("accountId") || "").trim();

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No statement file provided" }, { status: 400 });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Fetch candidate accounts, user categories, and rules
  const [accountsRes, catsRes, rulesRes] = await Promise.all([
    supabase
      .from("accounts")
      .select("id, name, bank_name, bank_id, account_number_masked, opening_balance, current_balance, is_archived")
      .eq("user_id", user.id)
      .eq("is_archived", false),
    supabase
      .from("categories")
      .select("id, name")
      .or(`user_id.is.null,user_id.eq.${user.id}`),
    supabase
      .from("transaction_rules")
      .select("*, categories(name)")
      .eq("user_id", user.id)
      .eq("is_active", true),
  ]);

  const candidateAccounts = (accountsRes.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    bank_name: a.bank_name,
    bank_id: a.bank_id,
    account_number_masked: a.account_number_masked,
  }));

  const categoryMap = new Map<string, string>();
  for (const c of catsRes.data ?? []) {
    categoryMap.set(c.id, c.name);
  }

  const userRules: TransactionRule[] = (rulesRes.data ?? []).map((r) => ({
    ...r,
    category_name: (r.categories as { name?: string } | null)?.name,
  }));

  try {
    // Preliminary parse to extract metadata and detect account if not provided
    const parsedInitial = await parseStatementFile({
      buffer,
      fileName: file.name,
      userRules,
      categoryMap,
      candidateAccounts,
    });

    if (!accountId && parsedInitial.detectedAccountMatch?.matchedAccountId) {
      accountId = parsedInitial.detectedAccountMatch.matchedAccountId;
    }

    // If an account is resolved, fetch its existing transactions and snapshots for continuity
    let existingTransactions: {
      id: string;
      account_id?: string;
      tx_date: string;
      amount: number;
      direction: "debit" | "credit";
      merchant_name?: string | null;
      description?: string | null;
      original_narration?: string | null;
      reference_number: string | null;
      running_balance?: number | null;
      dedup_hash?: string | null;
    }[] = [];
    let existingSnapshots: any[] = [];

    if (accountId) {
      const [txRes, snapRes] = await Promise.all([
        supabase
          .from("transactions")
          .select("id, account_id, tx_date, amount, direction, merchant_name, description, original_narration, reference_number, running_balance, dedup_hash")
          .eq("user_id", user.id)
          .eq("account_id", accountId),
        supabase
          .from("statement_snapshots")
          .select("*")
          .eq("user_id", user.id)
          .eq("account_id", accountId)
          .order("statement_period_end", { ascending: true }),
      ]);
      existingTransactions = (txRes.data ?? []).map((t) => ({ ...t, amount: Number(t.amount) }));
      existingSnapshots = snapRes.data ?? [];
    }

    // Re-parse with existing transactions for precise duplicate detection
    const parsed = await parseStatementFile({
      buffer,
      fileName: file.name,
      userRules,
      categoryMap,
      existingTransactions,
      candidateAccounts,
    });

    // Evaluate continuity
    let continuity = null;
    if (parsed.metadata.periodStart && parsed.metadata.periodEnd && parsed.metadata.openingBalance !== null && parsed.metadata.closingBalance !== null) {
      const selectedAccount = (accountsRes.data ?? []).find((a) => a.id === accountId);
      const { evaluateStatementContinuity } = await import("@/lib/reconciliation/continuity");
      continuity = evaluateStatementContinuity({
        accountOpeningBalance: selectedAccount ? Number(selectedAccount.opening_balance) : undefined,
        newStart: parsed.metadata.periodStart,
        newEnd: parsed.metadata.periodEnd,
        newOpeningBalance: parsed.metadata.openingBalance,
        newClosingBalance: parsed.metadata.closingBalance,
        existingSnapshots,
      });
    }

    const duplicateCount = parsed.transactions.filter((t) => t.isDuplicate).length;
    const uncertainCount = parsed.transactions.filter(
      (t) => t.confidenceLevel === "low" && !t.isDuplicate
    ).length;
    const missingCount = parsed.transactions.length - duplicateCount;

    return NextResponse.json({
      ...parsed,
      resolvedAccountId: accountId || null,
      continuity,
      reconciliation: {
        totalInStatement: parsed.transactions.length,
        matchedExisting: duplicateCount,
        missingRecords: missingCount,
        uncertainCategories: uncertainCount,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse statement";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
