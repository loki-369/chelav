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

function normalizeAccountType(raw?: string): string | undefined {
  if (!raw) return undefined;
  switch (raw) {
    case "savings":
    case "salary":
    case "bank_savings":
      return "bank_savings";
    case "current":
    case "bank_current":
      return "bank_current";
    case "cash":
    case "cash_wallet":
      return "cash_wallet";
    case "credit_card":
      return "credit_card";
    default:
      return "other";
  }
}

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

  // If a bank_name is passed but no bank_id, resolve it safely
  let resolvedBankId = payload.bank_id;
  if (resolvedBankId === undefined && payload.bank_name?.trim()) {
    try {
      const bankNameClean = payload.bank_name.trim();
      const { data: existingBank, error: bankFindError } = await supabase
        .from("banks")
        .select("id")
        .eq("user_id", user.id)
        .ilike("name", bankNameClean)
        .maybeSingle();

      if (!bankFindError && existingBank) {
        resolvedBankId = existingBank.id;
      } else if (!bankFindError) {
        const { data: newBank } = await supabase
          .from("banks")
          .insert({ user_id: user.id, name: bankNameClean })
          .select("id")
          .maybeSingle();
        if (newBank) resolvedBankId = newBank.id;
      }
    } catch {
      // Ignore if banks table not created
    }
  }

  const updateFields: Record<string, unknown> = {
    ...payload,
    account_type: normalizeAccountType(payload.account_type),
    updated_at: new Date().toISOString(),
  };
  if (resolvedBankId !== undefined) {
    updateFields.bank_id = resolvedBankId;
  }

  // Try updating with modern fields first
  let updateResult = await supabase
    .from("accounts")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*, banks(id, name, code, icon)")
    .single();

  // Fallback if banks join or modern columns failed
  if (updateResult.error) {
    const legacyFields = { ...updateFields };
    delete legacyFields.bank_id;
    delete legacyFields.is_archived;
    delete legacyFields.opening_balance_date;

    updateResult = await supabase
      .from("accounts")
      .update(legacyFields)
      .eq("id", id)
      .eq("user_id", user.id)
      .select("*")
      .single();
  }

  if (updateResult.error) {
    return NextResponse.json({ error: updateResult.error.message }, { status: 500 });
  }

  if (parsed.data.opening_balance !== undefined) {
    try {
      const { data: txs } = await supabase
        .from("transactions")
        .select("amount, direction")
        .eq("account_id", id)
        .eq("user_id", user.id);

      const delta = (txs ?? []).reduce(
        (sum, t) => sum + (t.direction === "credit" ? Number(t.amount) : -Number(t.amount)),
        0
      );
      const newCurrent = Math.round((parsed.data.opening_balance + delta) * 100) / 100;
      await supabase
        .from("accounts")
        .update({ current_balance: newCurrent, updated_at: new Date().toISOString() })
        .eq("id", id);

      if (updateResult.data) {
        (updateResult.data as Record<string, unknown>).current_balance = newCurrent;
      }

      await supabase.rpc("recalculate_account_balance", { p_account_id: id });
    } catch {
      // safe fallback
    }
  }

  return NextResponse.json({ account: updateResult.data });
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

  // Check if account has transactions
  const { count } = await supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("account_id", id)
    .eq("user_id", user.id);

  if (permanent || !count || count === 0) {
    if (count && count > 0 && !permanent) {
      // Has transactions, attempt archival
    } else {
      // Safe to delete completely
      const { error } = await supabase
        .from("accounts")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id);

      if (!error) {
        return NextResponse.json({ deleted: true, permanent: true });
      }
    }
  }

  // Safe Archival
  let archiveResult = await supabase
    .from("accounts")
    .update({ is_archived: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  // If is_archived column does not exist, fall back to permanent delete if 0 transactions or inform user
  if (archiveResult.error) {
    if (count && count > 0) {
      return NextResponse.json(
        { error: `Cannot delete account with ${count} transactions. Please run database migration 0003 to enable account archiving.` },
        { status: 400 }
      );
    }
    const delResult = await supabase
      .from("accounts")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (delResult.error) {
      return NextResponse.json({ error: delResult.error.message }, { status: 500 });
    }
    return NextResponse.json({ deleted: true });
  }

  return NextResponse.json({ archived: true, account: archiveResult.data });
}
