# CHELAV (ചെലവ്) — Duplicate Import Audit & Root Cause Analysis

### 1. Executive Summary
An exhaustive audit was conducted on CHELAV's statement import pipeline (`/api/import/parse` and `/api/import/confirm`), database schema, and deduplication logic to investigate whether overlapping bank statements could create duplicate transactions in the user's financial ledger.

The audit verified that while basic hash-based deduplication existed in earlier commits, overlapping statements (such as **Statement A: 20 Oct – 27 Nov** followed by **Statement B: 01 Oct – 28 Nov**) suffered from architectural vulnerabilities that could lead to duplicate insertion or false duplicate suppression.

---

### 2. Audit Findings & Root Cause Analysis

#### Root Cause 1: Over-Reliance on Hash String Slicing (`slice(0, 80)`)
- **Vulnerability**: In `normalizer.ts`, `computeDedupHash` generated an SHA-256 hash using `${txDate}|${amtStr}|${direction}|NAR:${normalizeText(narration).slice(0, 80)}` whenever a bank reference was missing or not parsed.
- **Consequence**: If Statement A (PDF) formatted a multi-line narration with a line break at character 75, and Statement B (or Excel/CSV) formatted the same transaction with slightly different whitespace or punctuation, the 80-character slice differed. The hash mismatched, causing the import confirmation route to treat the same underlying transaction as newly discovered and insert it a second time.

#### Root Cause 2: False Deduplication of Genuine Same-Day Transactions
- **Vulnerability**: Two legitimate payments on the same date with the same amount (for example, two ₹30 UPI transfers to Rahil or two ₹50 fuel purchases) without reference numbers generated identical dedup hashes.
- **Consequence**: The second legitimate transaction was either flagged as an intra-batch duplicate and skipped, or rejected during database insertion.

#### Root Cause 3: Missing Statement Provenance Architecture
- **Vulnerability**: In the database schema (`transactions`), a transaction only possessed a single `import_batch_id UUID` column.
- **Consequence**: When Statement B arrived containing 253 transactions already present from Statement A, the application simply skipped them without recording that these transactions also appeared in Statement B. The ledger lacked a Many-to-One relationship between multiple statement imports and canonical financial transactions.

#### Root Cause 4: Account Isolation in Deduplication
- **Verification**: The audit confirmed that deduplication must strictly be scoped by `(user_id, account_id)`. Cross-bank transactions (e.g. Indian Bank debit ₹5,000 and Canara Bank credit ₹5,000) must NEVER be treated as duplicates; they represent distinct bank-side legs of an internal transfer.

---

### 3. Affected Tables and APIs
1. `src/app/api/import/parse/route.ts`: Parsing and initial duplicate classification.
2. `src/app/api/import/confirm/route.ts`: Batch insertion and deduplication enforcement.
3. `src/lib/parsers/index.ts`: Parsing orchestrator and duplicate flagging.
4. `src/lib/parsers/normalizer.ts`: `computeDedupHash` calculation.
5. `supabase/migrations/0001_initial_schema.sql`: `transactions` and `import_batches` tables.

---

### 4. Safe Repair & Architecture Strategy
1. **Multi-Signal Deduplication Engine (`src/lib/reconciliation/deduplication-engine.ts`)**:
   - Compares: Account identity (mandatory), Direction (mandatory), Exact amount (decimal-safe), Normalized bank reference (UPI RRN, UTR, IMPS), Normalized core narration (stripping branch noise), and Running balance (differentiating same-day events).
   - Introduces confidence levels: `exact`, `strong_probable`, `ambiguous` (held for side-by-side review), and `none` (new).
2. **Statement Provenance Table (`transaction_statement_sources`)**:
   - Tracks every appearance of a transaction across multiple statements with source filename, statement period, and match decision (`created` vs `matched_existing`).
3. **Idempotency & Race-Condition Safety**:
   - Re-running the same import produces 0 duplicate records while preserving complete import history.
