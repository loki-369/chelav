import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findTransferCandidates } from "@/lib/reconciliation/transfer-engine";
import { roundMoney } from "@/lib/format";
import type { Account, Transaction, TransferLink } from "@/types/finance";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 1. Fetch user accounts (especially Indian Bank and Canara Bank)
  let accounts: Account[] = [];
  const { data: accData, error: accErr } = await supabase
    .from("accounts")
    .select("*, banks(id, name, code, icon)")
    .eq("user_id", user.id);

  if (accErr) {
    const admin = createAdminClient();
    if (admin) {
      const res = await admin.from("accounts").select("*").eq("user_id", user.id);
      accounts = (res.data ?? []) as Account[];
    }
  } else {
    accounts = (accData ?? []).map((row) => ({
      ...row,
      bank: (row as Record<string, unknown>).banks || null,
      bank_name:
        ((row as Record<string, unknown>).banks as { name?: string } | null)?.name ||
        row.bank_name ||
        null,
    }));
  }

  // 2. Fetch all user transactions
  let transactions: Transaction[] = [];
  const { data: txData, error: txErr } = await supabase
    .from("transactions")
    .select("*, accounts(name, bank_name)")
    .eq("user_id", user.id)
    .order("tx_date", { ascending: false });

  if (txErr) {
    const admin = createAdminClient();
    if (admin) {
      const res = await admin.from("transactions").select("*").eq("user_id", user.id);
      transactions = (res.data ?? []) as Transaction[];
    }
  } else {
    transactions = (txData ?? []).map((t) => ({
      ...t,
      amount: Number(t.amount),
      running_balance: t.running_balance !== null ? Number(t.running_balance) : null,
      account_name: (t.accounts as { name?: string; bank_name?: string } | null)?.name ?? "",
    }));
  }

  // 3. Fetch existing transfer links
  let existingLinks: TransferLink[] = [];
  const { data: linkData, error: linkErr } = await supabase
    .from("transfer_links")
    .select("*")
    .eq("user_id", user.id);

  if (linkErr) {
    const admin = createAdminClient();
    if (admin) {
      const res = await admin.from("transfer_links").select("*").eq("user_id", user.id);
      existingLinks = (res.data ?? []) as TransferLink[];
    }
  } else {
    existingLinks = (linkData ?? []).map((l) => ({
      ...l,
      amount: Number(l.amount),
    }));
  }

  // Map transactions to existing links
  const txMap = new Map(transactions.map((t) => [t.id, t]));
  const confirmedTransfers: TransferLink[] = [];
  const rejectedTransfers: TransferLink[] = [];

  existingLinks.forEach((l) => {
    const enriched: TransferLink = {
      ...l,
      from_transaction: txMap.get(l.from_transaction_id),
      to_transaction: txMap.get(l.to_transaction_id),
    };
    if (l.status === "confirmed") {
      confirmedTransfers.push(enriched);
    } else if (l.status === "rejected") {
      rejectedTransfers.push(enriched);
    }
  });

  // 4. Run Two-Bank Matching Engine across candidates
  const {
    confirmedCandidates,
    suggestedCandidates,
    needsReviewCandidates,
    unmatchedOutgoing,
    unmatchedIncoming,
  } = findTransferCandidates({
    transactions,
    accounts,
    existingLinks,
  });

  return NextResponse.json({
    confirmed: confirmedTransfers,
    suggested: suggestedCandidates,
    needsReview: needsReviewCandidates,
    unmatchedOutgoing,
    unmatchedIncoming,
    rejected: rejectedTransfers,
    summary: {
      confirmedCount: confirmedTransfers.length,
      suggestedCount: suggestedCandidates.length,
      needsReviewCount: needsReviewCandidates.length,
      unmatchedOutgoingCount: unmatchedOutgoing.length,
      unmatchedIncomingCount: unmatchedIncoming.length,
      rejectedCount: rejectedTransfers.length,
      totalVolumeMoved: roundMoney(
        confirmedTransfers.reduce((sum, t) => sum + t.amount, 0)
      ),
    },
  });
}

const ManageTransferSchema = z.object({
  action: z.enum(["confirm", "reject", "undo", "mark_review"]),
  fromTransactionId: z.string().uuid(),
  toTransactionId: z.string().uuid(),
  amount: z.number().positive().finite(),
  reason: z.string().optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = ManageTransferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid transfer action payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { action, fromTransactionId, toTransactionId, amount, reason } = parsed.data;
  const admin = createAdminClient();
  const client = admin || supabase;

  if (action === "confirm") {
    // 1. Upsert transfer_links row with confirmed status
    const { data: link, error: linkErr } = await client
      .from("transfer_links")
      .upsert(
        {
          user_id: user.id,
          from_transaction_id: fromTransactionId,
          to_transaction_id: toTransactionId,
          amount: roundMoney(amount),
          status: "confirmed",
          confidence_score: 100,
          confidence_level: "high",
          match_reason: reason || "Confirmed by user",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "from_transaction_id,to_transaction_id" }
      )
      .select()
      .single();

    if (linkErr) {
      return NextResponse.json({ error: linkErr.message }, { status: 500 });
    }

    // 2. Mark both transactions as internal_transfer
    await client
      .from("transactions")
      .update({ tx_type: "internal_transfer", is_reconciled: true, updated_at: new Date().toISOString() })
      .in("id", [fromTransactionId, toTransactionId]);

    return NextResponse.json({ confirmed: true, link });
  }

  if (action === "reject") {
    // Record rejection so the engine won't repeatedly suggest it
    const { data: link, error: linkErr } = await client
      .from("transfer_links")
      .upsert(
        {
          user_id: user.id,
          from_transaction_id: fromTransactionId,
          to_transaction_id: toTransactionId,
          amount: roundMoney(amount),
          status: "rejected",
          confidence_score: 0,
          confidence_level: "low",
          match_reason: reason || "Rejected by user",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "from_transaction_id,to_transaction_id" }
      )
      .select()
      .single();

    if (linkErr) {
      return NextResponse.json({ error: linkErr.message }, { status: 500 });
    }

    return NextResponse.json({ rejected: true, link });
  }

  if (action === "undo") {
    // 1. Delete or set transfer_link to rejected
    await client
      .from("transfer_links")
      .delete()
      .eq("from_transaction_id", fromTransactionId)
      .eq("to_transaction_id", toTransactionId)
      .eq("user_id", user.id);

    // 2. Restore transactions: from_tx back to expense or external_transfer, to_tx back to income
    await client
      .from("transactions")
      .update({ tx_type: "expense", updated_at: new Date().toISOString() })
      .eq("id", fromTransactionId);

    await client
      .from("transactions")
      .update({ tx_type: "income", updated_at: new Date().toISOString() })
      .eq("id", toTransactionId);

    return NextResponse.json({ undone: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
