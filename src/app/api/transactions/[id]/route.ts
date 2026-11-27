import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const UpdateTransactionSchema = z.object({
  category_id: z.string().uuid().nullable().optional(),
  tx_type: z
    .enum([
      "expense",
      "income",
      "internal_transfer",
      "external_transfer",
      "cash_withdrawal",
      "cash_deposit",
      "refund",
      "reversal",
      "bank_charge",
      "investment",
      "loan_repayment",
      "credit_card_payment",
      "unknown",
    ])
    .optional(),
  merchant_name: z.string().max(120).optional(),
  description: z.string().min(1).max(200).optional(),
  notes: z.string().max(500).nullable().optional(),
  tags: z.array(z.string().max(32)).max(10).optional(),
  tx_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  amount: z.number().positive().finite().optional(),
  learnRule: z.boolean().optional(),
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
  const parsed = UpdateTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const { learnRule, ...updates } = parsed.data;

  const { data: updated, error } = await supabase
    .from("transactions")
    .update({
      ...updates,
      is_manual_category: updates.category_id !== undefined ? true : undefined,
      confidence_score: updates.category_id !== undefined ? 100 : undefined,
      confidence_level: updates.category_id !== undefined ? "high" : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || "Not found" }, { status: 404 });
  }

  // Personal learning: save user rule when category is manually corrected
  if (learnRule && updates.category_id && updated.merchant_name) {
    await supabase.from("transaction_rules").insert({
      user_id: user.id,
      pattern: updated.merchant_name,
      match_type: "contains",
      category_id: updates.category_id,
      tx_type: updated.tx_type,
      priority: 10,
      is_active: true,
    });
  }

  return NextResponse.json({ transaction: updated });
}

export async function DELETE(
  _request: Request,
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

  const { error } = await supabase
    .from("transactions")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
