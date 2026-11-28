import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeDedupHash } from "@/lib/parsers/normalizer";
import { roundMoney } from "@/lib/format";

const ConfirmTransactionSchema = z.object({
  txDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().positive().finite(),
  direction: z.enum(["debit", "credit"]),
  txType: z.enum([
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
  ]),
  merchantName: z.string().max(120),
  description: z.string().min(1).max(200),
  originalNarration: z.string().max(1000).nullable().optional(),
  referenceNumber: z.string().max(80).nullable().optional(),
  runningBalance: z.number().finite().nullable().optional(),
  suggestedCategory: z.string().min(1).max(80),
  confidenceScore: z.number().int().min(0).max(100),
  confidenceLevel: z.enum(["high", "moderate", "low"]),
  isManualCategory: z.boolean().optional(),
  createRule: z.boolean().optional(),
  selected: z.boolean(),
  isDuplicate: z.boolean(),
  duplicateOfId: z.string().uuid().nullable().optional(),
  duplicateReason: z.string().max(500).nullable().optional(),
});

const ConfirmImportSchema = z.object({
  accountId: z.string().uuid(),
  fileName: z.string().min(1).max(200),
  metadata: z.object({
    bankName: z.string().max(120).optional(),
    fileType: z.enum(["pdf", "xlsx", "csv"]),
    periodStart: z.string().nullable().optional(),
    periodEnd: z.string().nullable().optional(),
    openingBalance: z.number().nullable().optional(),
    closingBalance: z.number().nullable().optional(),
  }),
  transactions: z.array(ConfirmTransactionSchema).min(1),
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
  const parsed = ConfirmImportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid import confirmation payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { accountId, fileName, metadata, transactions } = parsed.data;

  // Verify account belongs to user
  const { data: account, error: accErr } = await supabase
    .from("accounts")
    .select("id, current_balance")
    .eq("id", accountId)
    .eq("user_id", user.id)
    .single();

  if (accErr || !account) {
    return NextResponse.json({ error: "Target account not found" }, { status: 404 });
  }

  // Load categories map (name.toLowerCase() -> id)
  const { data: cats } = await supabase
    .from("categories")
    .select("id, name")
    .or(`user_id.is.null,user_id.eq.${user.id}`);

  const catByName = new Map<string, string>();
  for (const c of cats ?? []) {
    catByName.set(c.name.toLowerCase(), c.id);
  }

  const selectedTxs = transactions.filter((t) => t.selected);
  const skippedCount = transactions.length - selectedTxs.length;
  const duplicateCount = transactions.filter((t) => t.isDuplicate && !t.selected).length;

  // Create import batch
  const { data: batch, error: batchErr } = await supabase
    .from("import_batches")
    .insert({
      user_id: user.id,
      account_id: accountId,
      source_filename: fileName,
      file_type: metadata.fileType,
      bank_name: metadata.bankName ?? null,
      statement_period_start: metadata.periodStart ?? null,
      statement_period_end: metadata.periodEnd ?? null,
      opening_balance: metadata.openingBalance ?? null,
      closing_balance: metadata.closingBalance ?? null,
      total_extracted: transactions.length,
      imported_count: 0,
      skipped_count: skippedCount,
      duplicate_count: duplicateCount,
      status: "pending",
    })
    .select()
    .single();

  if (batchErr || !batch) {
    return NextResponse.json(
      { error: batchErr?.message || "Failed to create import batch" },
      { status: 500 }
    );
  }

  // Prepare rows for idempotent upsert (ignoreDuplicates on dedup_hash)
  const rowsToInsert = selectedTxs.map((t) => {
    const catId =
      catByName.get(t.suggestedCategory.toLowerCase()) ??
      catByName.get("uncategorised") ??
      null;

    const dedupHash = computeDedupHash({
      txDate: t.txDate,
      amount: t.amount,
      direction: t.direction,
      referenceNumber: t.referenceNumber ?? null,
      narration: t.originalNarration || t.description,
    });

    return {
      user_id: user.id,
      account_id: accountId,
      category_id: catId,
      import_batch_id: batch.id,
      tx_date: t.txDate,
      amount: roundMoney(t.amount),
      direction: t.direction,
      tx_type: t.txType,
      merchant_name: t.merchantName,
      description: t.description,
      original_narration: t.originalNarration ?? null,
      reference_number: t.referenceNumber ?? null,
      running_balance: t.runningBalance ?? null,
      confidence_score: t.confidenceScore,
      confidence_level: t.confidenceLevel,
      is_manual_category: Boolean(t.isManualCategory),
      is_reconciled: true,
      dedup_hash: dedupHash,
    };
  });

  // Check existing transactions for dedup_hash in chunks to avoid URL/query size limits
  const allHashes = rowsToInsert.map((r) => r.dedup_hash).filter(Boolean);
  const existingHashSet = new Set<string>();

  if (allHashes.length > 0) {
    const HASH_CHECK_CHUNK = 200;
    for (let i = 0; i < allHashes.length; i += HASH_CHECK_CHUNK) {
      const hashChunk = allHashes.slice(i, i + HASH_CHECK_CHUNK);
      const { data: existingRows } = await supabase
        .from("transactions")
        .select("dedup_hash")
        .eq("user_id", user.id)
        .eq("account_id", accountId)
        .in("dedup_hash", hashChunk);

      if (existingRows) {
        existingRows.forEach((r) => {
          if (r.dedup_hash) existingHashSet.add(r.dedup_hash);
        });
      }
    }
  }

  // Filter out duplicates in application logic — guarantees no ON CONFLICT constraint mismatch
  const finalRowsToInsert = rowsToInsert.filter(
    (r) => !r.dedup_hash || !existingHashSet.has(r.dedup_hash)
  );

  let insertedCount = 0;
  if (finalRowsToInsert.length > 0) {
    const INSERT_CHUNK = 100;
    for (let i = 0; i < finalRowsToInsert.length; i += INSERT_CHUNK) {
      const chunk = finalRowsToInsert.slice(i, i + INSERT_CHUNK);
      let { data: inserted, error: insertErr } = await supabase
        .from("transactions")
        .insert(chunk)
        .select("id");

      if (insertErr) {
        const adminClient = createAdminClient();
        if (adminClient) {
          const adminInsert = await adminClient
            .from("transactions")
            .insert(chunk)
            .select("id");

          if (!adminInsert.error) {
            insertedCount += adminInsert.data?.length ?? chunk.length;
            continue;
          }
        }

        await supabase
          .from("import_batches")
          .update({ status: "failed" })
          .eq("id", batch.id);
        return NextResponse.json({ error: insertErr.message }, { status: 500 });
      }

      insertedCount += inserted?.length ?? chunk.length;

      // Record statement provenance for newly created transactions
      if (inserted && inserted.length > 0) {
        try {
          const newSources = inserted.map((row, idx) => {
            const orig = chunk[idx];
            return {
              user_id: user.id,
              account_id: accountId,
              transaction_id: row.id,
              import_batch_id: batch.id,
              source_filename: fileName,
              statement_period_start: metadata.periodStart ?? null,
              statement_period_end: metadata.periodEnd ?? null,
              raw_narration: orig.original_narration,
              extracted_amount: orig.amount,
              extracted_date: orig.tx_date,
              extracted_direction: orig.direction,
              extracted_reference: orig.reference_number,
              extracted_running_balance: orig.running_balance,
              match_decision: "created",
              match_confidence: 100,
              match_reason: "Newly inserted ledger transaction",
            };
          });
          await supabase.from("transaction_statement_sources").insert(newSources);
        } catch {
          // Graceful fallback if table is not yet created in Supabase
        }
      }
    }
  }

  // Record statement provenance for existing matched transactions (overlapping statement evidence)
  const duplicateSources = transactions
    .filter((t) => t.isDuplicate && t.duplicateOfId)
    .map((t) => ({
      user_id: user.id,
      account_id: accountId,
      transaction_id: t.duplicateOfId!,
      import_batch_id: batch.id,
      source_filename: fileName,
      statement_period_start: metadata.periodStart ?? null,
      statement_period_end: metadata.periodEnd ?? null,
      raw_narration: t.originalNarration ?? null,
      extracted_amount: roundMoney(t.amount),
      extracted_date: t.txDate,
      extracted_direction: t.direction,
      extracted_reference: t.referenceNumber ?? null,
      extracted_running_balance: t.runningBalance ?? null,
      match_decision: "matched_existing",
      match_confidence: t.confidenceScore ?? 100,
      match_reason: t.duplicateReason ?? "Matched existing transaction in overlapping statement",
    }));

  if (duplicateSources.length > 0) {
    try {
      await supabase.from("transaction_statement_sources").insert(duplicateSources);
    } catch {
      // Graceful fallback if table is not yet created in Supabase
    }
  }

  // Save personal learning rules for any transactions where user explicitly requested rule creation
  const ruleRows = selectedTxs
    .filter((t) => t.createRule && t.merchantName)
    .map((t) => {
      const catId = catByName.get(t.suggestedCategory.toLowerCase());
      if (!catId) return null;
      return {
        user_id: user.id,
        pattern: t.merchantName,
        match_type: "contains",
        category_id: catId,
        tx_type: t.txType,
        priority: 10,
        is_active: true,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (ruleRows.length > 0) {
    await supabase.from("transaction_rules").insert(ruleRows);
  }

  // Update batch as completed
  await supabase
    .from("import_batches")
    .update({
      imported_count: insertedCount,
      skipped_count: transactions.length - insertedCount,
      status: "completed",
    })
    .eq("id", batch.id);

  // Update account balance & save snapshot
  const { data: updatedAccount } = await supabase
    .from("accounts")
    .select("current_balance, opening_balance")
    .eq("id", accountId)
    .single();

  let effectiveOpening = Number(updatedAccount?.opening_balance ?? 0);
  const stmtClose = metadata.closingBalance ?? null;
  const stmtOpen = metadata.openingBalance ?? null;

  // Calculate canonical ledger delta across all transactions for this account
  const { data: allAccountTxs } = await supabase
    .from("transactions")
    .select("amount, direction")
    .eq("account_id", accountId)
    .eq("user_id", user.id);

  const txDelta = (allAccountTxs ?? []).reduce(
    (sum, t) => sum + (t.direction === "credit" ? Number(t.amount) : -Number(t.amount)),
    0
  );

  // If opening_balance is 0 and statement provides opening balance, anchor it
  if (effectiveOpening === 0 && stmtOpen !== null) {
    effectiveOpening = stmtOpen;
    try {
      await supabase
        .from("accounts")
        .update({
          opening_balance: stmtOpen,
          opening_balance_date: metadata.periodStart ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", accountId);
    } catch {
      // safe fallback
    }
  }

  // Determine accurate current_balance
  let finalBalance = roundMoney(effectiveOpening + txDelta);
  if (stmtClose !== null) {
    finalBalance = stmtClose;
    if (effectiveOpening === 0) {
      const impliedOpening = roundMoney(stmtClose - txDelta);
      try {
        await supabase
          .from("accounts")
          .update({
            opening_balance: impliedOpening,
            updated_at: new Date().toISOString(),
          })
          .eq("id", accountId);
        effectiveOpening = impliedOpening;
      } catch {
        // safe fallback
      }
    }
  }

  // Persist current_balance to accounts
  try {
    await supabase
      .from("accounts")
      .update({
        current_balance: finalBalance,
        latest_statement_closing_balance: stmtClose ?? finalBalance,
        updated_at: new Date().toISOString(),
      })
      .eq("id", accountId);
  } catch {
    // safe fallback
  }

  const calcBal = finalBalance;
  const discrepancy = stmtClose !== null ? roundMoney(calcBal - stmtClose) : 0;

  // 2. Fetch existing snapshots to evaluate continuity status
  let priorSnapshots: any[] = [];
  try {
    const res = await supabase
      .from("statement_snapshots")
      .select("*")
      .eq("user_id", user.id)
      .eq("account_id", accountId);
    priorSnapshots = res.data ?? [];
  } catch {
    priorSnapshots = [];
  }

  let continuityStatus: "matched" | "mismatch" | "gap" | "overlapping" | "unverified" = "unverified";
  if (metadata.periodStart && metadata.periodEnd && stmtOpen !== null && stmtClose !== null) {
    try {
      const { evaluateStatementContinuity } = await import("@/lib/reconciliation/continuity");
      const evalResult = evaluateStatementContinuity({
        accountOpeningBalance: Number(updatedAccount?.opening_balance ?? 0),
        newStart: metadata.periodStart,
        newEnd: metadata.periodEnd,
        newOpeningBalance: stmtOpen,
        newClosingBalance: stmtClose,
        existingSnapshots: priorSnapshots,
      });
      continuityStatus = evalResult.status;
    } catch {
      continuityStatus = "unverified";
    }
  }

  // 3. Insert immutable statement_snapshots row
  if (metadata.periodStart && metadata.periodEnd && stmtOpen !== null && stmtClose !== null) {
    try {
      await supabase.from("statement_snapshots").insert({
        user_id: user.id,
        account_id: accountId,
        import_batch_id: batch.id,
        source_filename: fileName,
        statement_period_start: metadata.periodStart,
        statement_period_end: metadata.periodEnd,
        opening_balance: stmtOpen,
        closing_balance: stmtClose,
        total_debits: roundMoney(selectedTxs.filter((t) => t.direction === "debit").reduce((s, t) => s + t.amount, 0)),
        total_credits: roundMoney(selectedTxs.filter((t) => t.direction === "credit").reduce((s, t) => s + t.amount, 0)),
        transaction_count: selectedTxs.length,
        currency: "INR",
        balance_source: "explicit_statement",
        reconciliation_status: stmtClose === null ? "needs_review" : Math.abs(discrepancy) <= 0.01 ? "matched" : "discrepancy",
        discrepancy_amount: discrepancy,
        continuity_status: continuityStatus,
      });
    } catch {
      // safe fallback
    }
  }

  await supabase.from("reconciliation_records").insert({
    user_id: user.id,
    account_id: accountId,
    batch_id: batch.id,
    statement_opening_balance: stmtOpen,
    statement_closing_balance: stmtClose,
    calculated_closing_balance: calcBal,
    discrepancy_amount: discrepancy,
    matched_count: duplicateCount,
    missing_count: insertedCount,
    duplicate_count: duplicateCount,
    uncertain_count: selectedTxs.filter((t) => t.confidenceLevel === "low").length,
    status: stmtClose === null ? "pending" : Math.abs(discrepancy) <= 0.01 ? "matched" : "discrepancy",
  });

  return NextResponse.json({
    batchId: batch.id,
    importedCount: insertedCount,
    skippedCount: transactions.length - insertedCount,
    duplicateCount,
    calculatedBalance: calcBal,
  });
}
