# CHELAV (ചെലവ്) — Database Changes & Migrations

### 1. Migrations Overview

| Migration File | Description | Status |
| :--- | :--- | :---: |
| `0001_initial_schema.sql` | Accounts, transactions, categories, import batches, rules | Applied |
| `0002_seed_categories.sql` | Standard Indian personal finance category taxonomy | Applied |
| `0003_multi_bank_and_snapshots.sql` | `banks` table, bank foreign keys, `statement_snapshots` | Applied |
| `0004_fix_permissions.sql` | PostgreSQL table & sequence grants for `authenticated` and `service_role` | Applied |
| `0005_two_bank_transfer_engine.sql` | Upgraded `transfer_links` columns, `saved_filters` table, RLS | Applied |

---

### 2. Schema Enhancements in `0005_two_bank_transfer_engine.sql`

```sql
-- Upgraded transfer_links with multi-signal reconciliation metrics
ALTER TABLE transfer_links
  ADD COLUMN IF NOT EXISTS confidence_score INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status VARCHAR(32) DEFAULT 'needs_review',
  ADD COLUMN IF NOT EXISTS match_reason TEXT,
  ADD COLUMN IF NOT EXISTS date_difference_days INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS matched_reference TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- Saved user filter presets for advanced filtering
CREATE TABLE IF NOT EXISTS saved_filters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name VARCHAR(128) NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS & Grants
ALTER TABLE saved_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "saved_filters_user_all" ON saved_filters
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT ALL ON TABLE saved_filters TO authenticated, service_role;
```

---

### 3. Service Role Admin Fallback
To ensure maximum reliability across serverless Edge and Node runtimes in Vercel, `src/lib/supabase/admin.ts` provides elevated execution fallback when `SUPABASE_SERVICE_ROLE_KEY` is present, eliminating intermittent `permission denied` errors during statement imports and account setup.
