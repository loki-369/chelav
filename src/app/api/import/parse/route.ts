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
  const accountId = String(formData.get("accountId") || "").trim();

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No statement file provided" }, { status: 400 });
  }
  if (!accountId) {
    return NextResponse.json({ error: "Target accountId is required" }, { status: 400 });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Load user's categories, rules, and existing transactions for duplicate detection & reconciliation
  const [catsRes, rulesRes, existingRes] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name")
      .or(`user_id.is.null,user_id.eq.${user.id}`),
    supabase
      .from("transaction_rules")
      .select("*, categories(name)")
      .eq("user_id", user.id)
      .eq("is_active", true),
    supabase
      .from("transactions")
      .select("id, tx_date, amount, direction, reference_number, dedup_hash")
      .eq("user_id", user.id)
      .eq("account_id", accountId),
  ]);

  const categoryMap = new Map<string, string>();
  for (const c of catsRes.data ?? []) {
    categoryMap.set(c.id, c.name);
  }

  const userRules: TransactionRule[] = (rulesRes.data ?? []).map((r) => ({
    ...r,
    category_name: (r.categories as { name?: string } | null)?.name,
  }));

  try {
    const parsed = await parseStatementFile({
      buffer,
      fileName: file.name,
      userRules,
      categoryMap,
      existingTransactions: (existingRes.data ?? []).map((t) => ({
        ...t,
        amount: Number(t.amount),
      })),
    });

    const duplicateCount = parsed.transactions.filter((t) => t.isDuplicate).length;
    const uncertainCount = parsed.transactions.filter(
      (t) => t.confidenceLevel === "low" && !t.isDuplicate
    ).length;
    const missingCount = parsed.transactions.length - duplicateCount;

    return NextResponse.json({
      ...parsed,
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
