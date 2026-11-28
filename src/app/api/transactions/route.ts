import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeDedupHash } from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";

const CreateTransactionSchema = z.object({
  account_id: z.string().uuid(),
  to_account_id: z.string().uuid().optional(),
  tx_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().positive().finite(),
  mode: z.enum(["expense", "income", "transfer"]).default("expense"),
  category_id: z.string().uuid().nullable().optional(),
  merchant_name: z.string().max(120).nullable().optional(),
  description: z.string().min(1).max(200),
  notes: z.string().max(500).nullable().optional(),
  tags: z.array(z.string().max(32)).max(10).optional(),
});

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page") || "1"));
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") || "30")));
  const search = searchParams.get("search")?.trim() || "";
  const month = searchParams.get("month")?.trim() || ""; // YYYY-MM
  const startDateParam = searchParams.get("startDate")?.trim() || "";
  const endDateParam = searchParams.get("endDate")?.trim() || "";
  const categoryId = searchParams.get("categoryId")?.trim() || "";
  const accountId = searchParams.get("accountId")?.trim() || "";
  const accountIds = searchParams.get("accountIds")?.split(",").map((s) => s.trim()).filter(Boolean) || [];
  const bankId = searchParams.get("bankId")?.trim() || "";
  const txType = searchParams.get("txType")?.trim() || "";
  const direction = searchParams.get("direction")?.trim() || ""; // debit | credit
  const amountMin = searchParams.get("amountMin") ? Number(searchParams.get("amountMin")) : null;
  const amountMax = searchParams.get("amountMax") ? Number(searchParams.get("amountMax")) : null;
  const amountExact = searchParams.get("amountExact") ? Number(searchParams.get("amountExact")) : null;
  const hasReference = searchParams.get("hasReference"); // true | false
  const confidenceLevel = searchParams.get("confidenceLevel")?.trim() || "";
  const sort = searchParams.get("sort") === "amount_desc" ? "amount_desc" : "date_desc";

  // If bankId is specified, resolve all account IDs under that bank
  let scopedAccountIds: string[] = [];
  if (accountIds.length > 0) {
    scopedAccountIds = accountIds;
  } else if (accountId) {
    scopedAccountIds = [accountId];
  } else if (bankId) {
    const { data: bankAccounts } = await supabase
      .from("accounts")
      .select("id")
      .eq("user_id", user.id)
      .eq("bank_id", bankId);
    scopedAccountIds = (bankAccounts ?? []).map((a) => a.id);
  }

  let query = supabase
    .from("transactions")
    .select(
      "*, categories(name), accounts(name, bank_name)",
      { count: "exact" }
    )
    .eq("user_id", user.id);

  // Date filters: custom range vs month vs preset
  if (startDateParam && endDateParam) {
    query = query.gte("tx_date", startDateParam).lte("tx_date", endDateParam);
  } else if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    const start = `${month}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${month}-${String(lastDay).padStart(2, "0")}`;
    query = query.gte("tx_date", start).lte("tx_date", end);
  }

  // Account / Bank filter
  if (scopedAccountIds.length > 0) {
    query = query.in("account_id", scopedAccountIds);
  } else if (bankId) {
    // Bank selected with 0 accounts
    query = query.eq("account_id", "00000000-0000-0000-0000-000000000000");
  }

  // Direction filter
  if (direction === "debit" || direction === "credit") {
    query = query.eq("direction", direction);
  }

  // Amount filters
  if (amountExact !== null && !isNaN(amountExact)) {
    query = query.eq("amount", roundMoney(amountExact));
  } else {
    if (amountMin !== null && !isNaN(amountMin)) query = query.gte("amount", roundMoney(amountMin));
    if (amountMax !== null && !isNaN(amountMax)) query = query.lte("amount", roundMoney(amountMax));
  }

  // Category & Type filters
  if (categoryId) query = query.eq("category_id", categoryId);
  if (txType) query = query.eq("tx_type", txType);
  if (confidenceLevel) query = query.eq("confidence_level", confidenceLevel);

  // Reference number presence
  if (hasReference === "true") {
    query = query.not("reference_number", "is", null).neq("reference_number", "");
  } else if (hasReference === "false") {
    query = query.or("reference_number.is.null,reference_number.eq.''");
  }

  // Global search across description, merchant, narration, and reference number
  if (search) {
    const safe = search.replace(/[%_,]/g, "");
    query = query.or(
      `description.ilike.%${safe}%,merchant_name.ilike.%${safe}%,original_narration.ilike.%${safe}%,reference_number.ilike.%${safe}%`
    );
  }

  if (sort === "amount_desc") {
    query = query.order("amount", { ascending: false }).order("tx_date", { ascending: false });
  } else {
    query = query.order("tx_date", { ascending: false }).order("created_at", { ascending: false });
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, count, error } = await query.range(from, to);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const transactions = (data ?? []).map((row) => ({
    ...row,
    amount: Number(row.amount),
    running_balance: row.running_balance !== null ? Number(row.running_balance) : null,
    category_name: (row.categories as { name?: string } | null)?.name ?? "Uncategorised",
    account_name: (row.accounts as { name?: string; bank_name?: string } | null)?.name ?? "",
    bank_name: (row.accounts as { name?: string; bank_name?: string } | null)?.bank_name ?? "",
  }));

  return NextResponse.json({
    transactions,
    total: count ?? 0,
    page,
    pageSize,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = CreateTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid transaction payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const p = parsed.data;
  const amount = roundMoney(p.amount);

  if (p.mode === "transfer") {
    if (!p.to_account_id || p.to_account_id === p.account_id) {
      return NextResponse.json(
        { error: "Please select a different destination account for transfers." },
        { status: 400 }
      );
    }

    const { data: debitTx, error: e1 } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        account_id: p.account_id,
        category_id: p.category_id ?? null,
        tx_date: p.tx_date,
        amount,
        direction: "debit",
        tx_type: "internal_transfer",
        merchant_name: p.merchant_name?.trim() || "Internal Transfer",
        description: p.description.trim(),
        notes: p.notes?.trim() || null,
        tags: p.tags ?? [],
        confidence_score: 100,
        confidence_level: "high",
        is_manual_category: true,
      })
      .select()
      .single();

    if (e1 || !debitTx) {
      return NextResponse.json({ error: e1?.message || "Failed to create transfer" }, { status: 500 });
    }

    const { data: creditTx, error: e2 } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        account_id: p.to_account_id,
        category_id: p.category_id ?? null,
        tx_date: p.tx_date,
        amount,
        direction: "credit",
        tx_type: "internal_transfer",
        merchant_name: p.merchant_name?.trim() || "Internal Transfer",
        description: p.description.trim(),
        notes: p.notes?.trim() || null,
        tags: p.tags ?? [],
        confidence_score: 100,
        confidence_level: "high",
        is_manual_category: true,
      })
      .select()
      .single();

    if (e2 || !creditTx) {
      await supabase.from("transactions").delete().eq("id", debitTx.id);
      return NextResponse.json({ error: e2?.message || "Failed to create destination transfer" }, { status: 500 });
    }

    await supabase.from("transfer_links").insert({
      user_id: user.id,
      from_transaction_id: debitTx.id,
      to_transaction_id: creditTx.id,
      amount,
    });

    return NextResponse.json({ transaction: debitTx, linkedTransaction: creditTx }, { status: 201 });
  }

  const direction = p.mode === "income" ? "credit" : "debit";
  const txType = p.mode === "income" ? "income" : "expense";
  const dedupHash = computeDedupHash({
    txDate: p.tx_date,
    amount,
    direction,
    referenceNumber: null,
    narration: `${p.description}-${Date.now()}`,
  });

  let { data, error } = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      account_id: p.account_id,
      category_id: p.category_id ?? null,
      tx_date: p.tx_date,
      amount,
      direction,
      tx_type: txType,
      merchant_name: p.merchant_name?.trim() || p.description.trim(),
      description: p.description.trim(),
      notes: p.notes?.trim() || null,
      tags: p.tags ?? [],
      confidence_score: 100,
      confidence_level: "high",
      is_manual_category: true,
      dedup_hash: dedupHash,
    })
    .select()
    .single();

  if (error) {
    const adminClient = createAdminClient();
    if (adminClient) {
      const adminRes = await adminClient
        .from("transactions")
        .insert({
          user_id: user.id,
          account_id: p.account_id,
          category_id: p.category_id ?? null,
          tx_date: p.tx_date,
          amount,
          direction,
          tx_type: txType,
          merchant_name: p.merchant_name?.trim() || p.description.trim(),
          description: p.description.trim(),
          notes: p.notes?.trim() || null,
          tags: p.tags ?? [],
          confidence_score: 100,
          confidence_level: "high",
          is_manual_category: true,
          dedup_hash: dedupHash,
        })
        .select()
        .single();
      if (!adminRes.error) {
        data = adminRes.data;
        error = null;
      }
    }
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ transaction: data }, { status: 201 });
}
