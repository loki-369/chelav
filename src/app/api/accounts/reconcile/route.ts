import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { reconcileAccountBalances } from "@/lib/reconciliation/account-balance";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const specificAccountId = body?.accountId as string | undefined;

  try {
    const results = await reconcileAccountBalances(supabase, user.id, specificAccountId);

    return NextResponse.json({
      success: true,
      reconciledCount: results.length,
      accounts: results,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Reconciliation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
