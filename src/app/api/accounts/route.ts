import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const CreateAccountSchema = z.object({
  name: z.string().min(1).max(80),
  bank_id: z.string().uuid().nullable().optional(),
  bank_name: z.string().max(80).nullable().optional(),
  account_number_masked: z.string().max(24).nullable().optional(),
  account_type: z
    .enum(["savings", "current", "salary", "cash", "credit_card", "other", "bank_savings", "bank_current", "cash_wallet"])
    .default("savings"),
  opening_balance: z.number().finite().default(0),
  opening_balance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  is_included_in_total: z.boolean().default(true),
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
  const includeArchived = searchParams.get("includeArchived") === "true";
  const bankId = searchParams.get("bankId");

  let query = supabase
    .from("accounts")
    .select("*, banks(id, name, code, icon)")
    .eq("user_id", user.id);

  if (!includeArchived) {
    query = query.eq("is_archived", false);
  }
  if (bankId) {
    query = query.eq("bank_id", bankId);
  }

  const { data, error } = await query.order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const accounts = (data ?? []).map((row) => ({
    ...row,
    bank: row.banks,
    bank_name: (row.banks as { name?: string } | null)?.name || row.bank_name || null,
  }));

  return NextResponse.json({ accounts });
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
  const parsed = CreateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid account payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  // If a bank_name is provided without bank_id, auto-resolve or create the Bank entity
  let resolvedBankId = payload.bank_id || null;
  if (!resolvedBankId && payload.bank_name?.trim()) {
    const bankNameClean = payload.bank_name.trim();
    const { data: existingBank } = await supabase
      .from("banks")
      .select("id")
      .eq("user_id", user.id)
      .ilike("name", bankNameClean)
      .maybeSingle();

    if (existingBank) {
      resolvedBankId = existingBank.id;
    } else {
      const { data: newBank } = await supabase
        .from("banks")
        .insert({
          user_id: user.id,
          name: bankNameClean,
        })
        .select("id")
        .single();
      if (newBank) {
        resolvedBankId = newBank.id;
      }
    }
  }

  const { data, error } = await supabase
    .from("accounts")
    .insert({
      user_id: user.id,
      bank_id: resolvedBankId,
      name: payload.name.trim(),
      bank_name: payload.bank_name?.trim() || null,
      account_number_masked: payload.account_number_masked?.trim() || null,
      account_type: payload.account_type,
      opening_balance: payload.opening_balance,
      opening_balance_date: payload.opening_balance_date || null,
      current_balance: payload.opening_balance,
      currency: "INR",
      is_included_in_total: payload.is_included_in_total,
      is_archived: false,
    })
    .select("*, banks(id, name, code, icon)")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ account: data }, { status: 201 });
}
