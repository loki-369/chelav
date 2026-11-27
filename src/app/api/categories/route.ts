import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const CreateCategorySchema = z.object({
  name: z.string().min(1).max(60),
  kind: z.enum(["expense", "income", "transfer"]).default("expense"),
  icon: z.string().max(40).nullable().optional(),
});

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let { data, error } = await supabase
    .from("categories")
    .select("*")
    .or(`user_id.is.null,user_id.eq.${user.id}`)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    const adminClient = createAdminClient();
    if (adminClient) {
      const adminRes = await adminClient
        .from("categories")
        .select("*")
        .or(`user_id.is.null,user_id.eq.${user.id}`)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (!adminRes.error) {
        data = adminRes.data;
        error = null;
      }
    }
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ categories: data ?? [] });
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
  const parsed = CreateCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid category payload" }, { status: 400 });
  }

  const newCat = {
    user_id: user.id,
    name: parsed.data.name.trim(),
    kind: parsed.data.kind,
    icon: parsed.data.icon ?? null,
    is_system: false,
    sort_order: 500,
  };

  let { data, error } = await supabase
    .from("categories")
    .insert(newCat)
    .select()
    .single();

  if (error) {
    const adminClient = createAdminClient();
    if (adminClient) {
      const adminRes = await adminClient
        .from("categories")
        .insert(newCat)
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

  return NextResponse.json({ category: data }, { status: 201 });
}
