import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const UpdateAccountSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  bank_id: z.string().uuid().nullable().optional(),
  bank_name: z.string().max(80).nullable().optional(),
  account_number_masked: z.string().max(24).nullable().optional(),
  account_type: z
    .enum(["savings", "current", "salary", "cash", "credit_card", "other", "bank_savings", "bank_current", "cash_wallet"])
    .optional(),
  opening_balance: z.number().finite().optional(),
  opening_balance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  is_included_in_total: z.boolean().optional(),
  is_archived: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  // If a bank_name is passed but no bank_id, resolve it
  let resolvedBankId = payload.bank_id;
  if (resolvedBankId === undefined && payload.bank_name?.trim()) {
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
        .insert({ user_id: user.id, name: bankNameClean })
        .select("id")
        .single();
      if (newBank) resolvedBankId = newBank.id;
    }
  }

  const updateFields: Record<string, unknown> = {
    ...payload,
    updated_at: new Date().toISOString(),
  };
  if (resolvedBankId !== undefined) {
    updateFields.bank_id = resolvedBankId;
  }

  const { data, error } = await supabase
    .from("accounts")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*, banks(id, name, code, icon)")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (parsed.data.opening_balance !== undefined) {
    await supabase.rpc("recalculate_account_balance", { p_account_id: id });
  }

  return NextResponse.json({ account: data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const permanent = searchParams.get("permanent") === "true";

  // Check if account has transactions before allowing permanent deletion
  if (permanent) {
    const { count } = await supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("account_id", id)
      .eq("user_id", user.id);

    if (count && count > 0) {
      return NextResponse.json(
        { error: `Cannot permanently delete account with ${count} transactions. Please archive it instead to preserve financial history.` },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("accounts")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ deleted: true, permanent: true });
  }

  // Default: Safe Archival
  const { data, error } = await supabase
    .from("accounts")
    .update({ is_archived: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ archived: true, account: data });
}
