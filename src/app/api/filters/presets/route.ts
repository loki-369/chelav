import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const CreateFilterPresetSchema = z.object({
  name: z.string().min(1).max(80),
  filter_criteria: z.record(z.any()),
  is_favorite: z.boolean().default(false),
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
    .from("saved_filters")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    const admin = createAdminClient();
    if (admin) {
      const res = await admin
        .from("saved_filters")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      return NextResponse.json({ presets: res.data ?? [] });
    }
    return NextResponse.json({ presets: [] });
  }

  return NextResponse.json({ presets: data ?? [] });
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
  const parsed = CreateFilterPresetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid preset payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const client = createAdminClient() || supabase;
  const { data, error } = await client
    .from("saved_filters")
    .insert({
      user_id: user.id,
      name: parsed.data.name.trim(),
      filter_criteria: parsed.data.filter_criteria,
      is_favorite: parsed.data.is_favorite,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ preset: data }, { status: 201 });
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
    return NextResponse.json({ error: "Missing preset id" }, { status: 400 });
  }

  const client = createAdminClient() || supabase;
  await client.from("saved_filters").delete().eq("id", id).eq("user_id", user.id);

  return NextResponse.json({ deleted: true });
}
