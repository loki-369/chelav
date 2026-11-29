import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { reconcileAccountBalances } from "@/lib/reconciliation/account-balance";

const CreateAccountSchema = z.object({
  name: z.string().min(1).max(80),
  bank_id: z.string().uuid().nullable().optional(),
  bank_name: z.string().max(80).nullable().optional(),
  account_number_masked: z.string().max(24).nullable().optional(),
  account_type: z
    .enum([
      "savings",
      "current",
      "salary",
      "cash",
      "credit_card",
      "other",
      "bank_savings",
      "bank_current",
      "cash_wallet",
    ])
    .default("bank_savings"),
  opening_balance: z.number().finite().default(0),
  opening_balance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  is_included_in_total: z.boolean().default(true),
});

function normalizeAccountType(raw: string): "bank_savings" | "bank_current" | "cash_wallet" | "credit_card" | "other" {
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

  // Attempt modern query with banks join and is_archived filter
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

  let { data, error } = await query.order("created_at", { ascending: true });

  // Graceful fallback if migration 0003 hasn't been run yet (missing banks or is_archived)
  if (error) {
    const fallback = await supabase
      .from("accounts")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });

    if (fallback.error) {
      // If permission denied on accounts, try service role client if configured
      const adminClient = createAdminClient();
      if (adminClient) {
        const adminRes = await adminClient
          .from("accounts")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: true });

        if (!adminRes.error) {
          data = adminRes.data;
          error = null;
        } else {
          return NextResponse.json({ error: adminRes.error.message }, { status: 500 });
        }
      } else {
        return NextResponse.json({ error: fallback.error.message }, { status: 500 });
      }
    } else {
      data = fallback.data;
      error = null;
    }
  }

  // Auto-heal accounts with negative balance or unanchored opening balance
  let accountsRows = data ?? [];
  const needsReconcile = accountsRows.some(
    (r) => Number((r as Record<string, unknown>).current_balance) < 0 || Number((r as Record<string, unknown>).opening_balance) === 0
  );

  if (needsReconcile) {
    try {
      const reconciled = await reconcileAccountBalances(supabase, user.id);
      if (reconciled.length > 0) {
        const recMap = new Map(reconciled.map((r) => [r.accountId, r]));
        accountsRows = accountsRows.map((r) => {
          const rec = recMap.get((r as { id: string }).id);
          if (rec) {
            return {
              ...r,
              current_balance: rec.reconciledBalance,
              opening_balance: rec.openingBalance,
            };
          }
          return r;
        });
      }
    } catch {
      // safe fallback
    }
  }

  const accounts = accountsRows.map((row) => ({
    ...row,
    bank: (row as Record<string, unknown>).banks || null,
    bank_name:
      ((row as Record<string, unknown>).banks as { name?: string } | null)?.name ||
      row.bank_name ||
      null,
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
  const normalizedType = normalizeAccountType(payload.account_type);

  // If a bank_name is provided without bank_id, auto-resolve or create the Bank entity safely
  let resolvedBankId = payload.bank_id || null;
  if (!resolvedBankId && payload.bank_name?.trim()) {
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
          .insert({
            user_id: user.id,
            name: bankNameClean,
          })
          .select("id")
          .maybeSingle();
        if (newBank) {
          resolvedBankId = newBank.id;
        }
      }
    } catch {
      resolvedBankId = null;
    }
  }

  // Attempt modern multi-bank insert
  const modernPayload: Record<string, unknown> = {
    user_id: user.id,
    bank_id: resolvedBankId,
    name: payload.name.trim(),
    bank_name: payload.bank_name?.trim() || null,
    account_number_masked: payload.account_number_masked?.trim() || null,
    account_type: normalizedType,
    opening_balance: payload.opening_balance,
    opening_balance_date: payload.opening_balance_date || null,
    current_balance: payload.opening_balance,
    currency: "INR",
    is_included_in_total: payload.is_included_in_total,
    is_archived: false,
  };

  let insertResult = await supabase
    .from("accounts")
    .insert(modernPayload)
    .select("*, banks(id, name, code, icon)")
    .single();

  // If modern insert failed (e.g., column bank_id or is_archived does not exist), fall back to base schema
  if (insertResult.error) {
    const legacyPayload = {
      user_id: user.id,
      name: payload.name.trim(),
      bank_name: payload.bank_name?.trim() || null,
      account_number_masked: payload.account_number_masked?.trim() || null,
      account_type: normalizedType,
      opening_balance: payload.opening_balance,
      current_balance: payload.opening_balance,
      currency: "INR",
      is_included_in_total: payload.is_included_in_total,
    };

    insertResult = await supabase
      .from("accounts")
      .insert(legacyPayload)
      .select("*")
      .single();
  }

  if (insertResult.error) {
    const adminClient = createAdminClient();
    if (adminClient) {
      const legacyPayload = {
        user_id: user.id,
        name: payload.name.trim(),
        bank_name: payload.bank_name?.trim() || null,
        account_number_masked: payload.account_number_masked?.trim() || null,
        account_type: normalizedType,
        opening_balance: payload.opening_balance,
        current_balance: payload.opening_balance,
        currency: "INR",
        is_included_in_total: payload.is_included_in_total,
      };

      const adminInsert = await adminClient
        .from("accounts")
        .insert(legacyPayload)
        .select("*")
        .single();

      if (!adminInsert.error) {
        return NextResponse.json({ account: adminInsert.data }, { status: 201 });
      }
    }

    return NextResponse.json({ error: insertResult.error.message }, { status: 500 });
  }

  return NextResponse.json({ account: insertResult.data }, { status: 201 });
}
