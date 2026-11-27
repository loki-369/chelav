import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const CreateRuleSchema = z.object({
  pattern: z.string().min(1).max(120),
  match_type: z.enum(["contains", "exact", "regex", "vpa"]).default("contains"),
  category_id: z.string().uuid(),
  priority: z.number().int().min(1).max(1000).default(50),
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
    .from("transaction_rules")
    .select("*, categories(name)")
    .eq("user_id", user.id)
    .order("priority", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rules = (data ?? []).map((r) => ({
    ...r,
    category_name: (r.categories as { name?: string } | null)?.name ?? "Uncategorised",
  }));

  return NextResponse.json({ rules });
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
  const parsed = CreateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid rule payload" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("transaction_rules")
    .insert({
      user_id: user.id,
      pattern: parsed.data.pattern.trim(),
      match_type: parsed.data.match_type,
      category_id: parsed.data.category_id,
      priority: parsed.data.priority,
      is_active: true,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ rule: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Rule id is required" }, { status: 400 });
  }

  const { error } = await supabase
    .from("transaction_rules")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
