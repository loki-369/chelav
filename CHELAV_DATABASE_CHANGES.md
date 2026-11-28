# CHELAV (ചെലവ്) — Database Changes & Migrations
## Migration 0006: Statement Provenance & Unified Transaction Ledger

### 1. Migrations Inventory

| Migration File | Description | Status |
| :--- | :--- | :---: |
| `0001_initial_schema.sql` | Accounts, transactions, categories, import batches, rules | Applied |
| `0002_seed_categories.sql` | Standard Indian personal finance category taxonomy | Applied |
| `0003_multi_bank_and_snapshots.sql` | `banks` table, bank foreign keys, `statement_snapshots` | Applied |
| `0004_fix_permissions.sql` | PostgreSQL table & sequence grants for `authenticated` and `service_role` | Applied |
| `0005_two_bank_transfer_engine.sql` | Upgraded `transfer_links` columns, `saved_filters` table, RLS | Applied |
| `0006_statement_provenance_and_ledger.sql` | `transaction_statement_sources` table for Many-to-One statement provenance | Ready for Execution |

---

### 2. Schema Changes in `0006_statement_provenance_and_ledger.sql`

```sql
-- Creates Many-to-One provenance tracking between multiple statement imports and canonical transactions
CREATE TABLE IF NOT EXISTS transaction_statement_sources (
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

CREATE INDEX IF NOT EXISTS idx_tx_sources_tx ON transaction_statement_sources(transaction_id);
CREATE INDEX IF NOT EXISTS idx_tx_sources_batch ON transaction_statement_sources(import_batch_id);
CREATE INDEX IF NOT EXISTS idx_tx_sources_account ON transaction_statement_sources(account_id);
CREATE INDEX IF NOT EXISTS idx_tx_sources_user ON transaction_statement_sources(user_id);

ALTER TABLE transaction_statement_sources ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tx_sources_user_all" ON transaction_statement_sources
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT ALL ON TABLE transaction_statement_sources TO authenticated, anon, service_role;
```

---

### 3. Graceful Application-Level Compatibility
The application code in `src/app/api/import/confirm/route.ts` contains a graceful try/catch block for provenance recording, ensuring that imports operate idempotently and smoothly even while migration 0006 is being executed in Supabase.
