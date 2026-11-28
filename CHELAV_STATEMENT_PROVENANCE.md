# CHELAV (ചെലവ്) — Statement Provenance Architecture

### 1. Overview
When a financial transaction appears in multiple bank statements (e.g., a monthly statement and a quarterly statement), CHELAV maintains **one logical transaction in the unified ledger** while preserving **every source appearance and verification record** in the `transaction_statement_sources` table.

---

### 2. Database Schema: `transaction_statement_sources`

```sql
CREATE TABLE transaction_statement_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  import_batch_id UUID NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  source_filename VARCHAR(255) NOT NULL,
  statement_period_start DATE,
  statement_period_end DATE,
  raw_narration TEXT,
  extracted_amount NUMERIC(14,2) NOT NULL,
  extracted_date DATE NOT NULL,
  extracted_direction VARCHAR(16) NOT NULL,
  extracted_reference VARCHAR(128),
  extracted_running_balance NUMERIC(14,2),
  match_decision VARCHAR(32) NOT NULL DEFAULT 'created', -- 'created' | 'matched_existing' | 'manual_confirmed'
  match_confidence INTEGER NOT NULL DEFAULT 100,
  match_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_batch_transaction UNIQUE (import_batch_id, transaction_id)
);
```

---

### 3. Provenance Lifecycle

#### Case 1: First Statement Upload (e.g. Statement A: June–December)
1. Transaction is extracted from Statement A.
2. It does not exist in the ledger -> Inserted into `transactions`.
3. An entry is created in `transaction_statement_sources`:
   - `transaction_id`: `tx_123`
   - `import_batch_id`: `batch_A`
   - `source_filename`: `IndianBank_June_Dec.pdf`
   - `match_decision`: `'created'`

#### Case 2: Overlapping Statement Upload (e.g. Statement B: August–December)
1. The same transaction is extracted from Statement B.
2. The Deduplication Engine identifies it as an exact match to `tx_123`.
3. The transaction is **NOT** re-inserted into `transactions` (preventing duplicates).
4. A second provenance record is created in `transaction_statement_sources`:
   - `transaction_id`: `tx_123`
   - `import_batch_id`: `batch_B`
   - `source_filename`: `IndianBank_Aug_Dec.pdf`
   - `match_decision`: `'matched_existing'`
   - `match_reason`: `'Exact bank reference match (UPI627400288823)'`

#### Audit Invariant:
$$\text{Canonical Ledger Count} = \text{COUNT}(\text{DISTINCT transaction\_id})$$
Every transaction maintains full traceability back to every bank statement file that provided evidence for it.
