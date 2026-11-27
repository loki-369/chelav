import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const CreateBankSchema = z.object({
  name: z.string().min(1).max(100),
  code: z.string().max(20).nullable().optional(),
  icon: z.string().max(50).nullable().optional(),
  country: z.string().max(10).default("IN"),
  currency: z.literal("INR").default("INR"),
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
    .from("banks")
    .select("*, accounts(id)")
    .eq("user_id", user.id)
    .order("name", { ascending: true });

  if (error) {
    // If table doesn't exist yet, return empty banks list gracefully
    return NextResponse.json({ banks: [] });
  }

  const banks = (data ?? []).map((b) => ({
    ...b,
    accounts_count: Array.isArray(b.accounts) ? b.accounts.length : 0,
  }));

  return NextResponse.json({ banks });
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
  const parsed = CreateBankSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid bank payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const { data, error } = await supabase
    .from("banks")
    .upsert(
      {
        user_id: user.id,
        name: payload.name.trim(),
        code: payload.code?.trim().toUpperCase() || null,
        icon: payload.icon || null,
        country: payload.country,
        currency: payload.currency,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,name" }
    )
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ bank: data }, { status: 201 });
}
