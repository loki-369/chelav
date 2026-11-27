import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const CreateAccountSchema = z.object({
  name: z.string().min(1).max(80),
  bank_name: z.string().max(80).nullable().optional(),
  account_number_masked: z.string().max(24).nullable().optional(),
  account_type: z
    .enum(["bank_savings", "bank_current", "cash_wallet", "credit_card", "other"])
    .default("bank_savings"),
  opening_balance: z.number().finite().default(0),
  is_included_in_total: z.boolean().default(true),
});

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("accounts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ accounts: data ?? [] });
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
  const { data, error } = await supabase
    .from("accounts")
    .insert({
      user_id: user.id,
      name: payload.name.trim(),
      bank_name: payload.bank_name?.trim() || null,
      account_number_masked: payload.account_number_masked?.trim() || null,
      account_type: payload.account_type,
      opening_balance: payload.opening_balance,
      current_balance: payload.opening_balance,
      currency: "INR",
      is_included_in_total: payload.is_included_in_total,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ account: data }, { status: 201 });
}
