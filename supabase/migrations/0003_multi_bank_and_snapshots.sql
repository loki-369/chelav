-- CHELAV (ചെലവ്) — Migration 0003: Multi-Bank Architecture & Statement Snapshots
-- Adds dedicated banks table, enhances accounts with bank links & archival,
-- and adds statement_snapshots for immutable historical balance tracking & continuity checking.

-- 1. Create Banks Table
CREATE TABLE IF NOT EXISTS public.banks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT, -- e.g. IFSC prefix like 'IDIB', 'HDFC', 'SBIN'
  icon TEXT, -- Lucide icon identifier or bank logo code
  country TEXT NOT NULL DEFAULT 'IN',
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_banks_user ON public.banks(user_id);

-- 2. Upgrade Accounts Table
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS bank_id UUID REFERENCES public.banks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS opening_balance_date DATE,
  ADD COLUMN IF NOT EXISTS latest_statement_closing_balance NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_accounts_bank ON public.accounts(bank_id);

-- Backfill Banks from existing distinct bank_names in accounts
DO $$
DECLARE
  rec RECORD;
  v_bank_id UUID;
BEGIN
  FOR rec IN
    SELECT DISTINCT user_id, TRIM(bank_name) AS bname
    FROM public.accounts
    WHERE bank_name IS NOT NULL AND TRIM(bank_name) <> ''
  LOOP
    INSERT INTO public.banks (user_id, name)
    VALUES (rec.user_id, rec.bname)
    ON CONFLICT (user_id, name) DO UPDATE SET updated_at = NOW()
    RETURNING id INTO v_bank_id;

    UPDATE public.accounts
    SET bank_id = v_bank_id
    WHERE user_id = rec.user_id AND TRIM(bank_name) = rec.bname AND bank_id IS NULL;
  END LOOP;
END $$;

-- 3. Statement Snapshots Table (Immutable record of each statement's financial boundary)
CREATE TABLE IF NOT EXISTS public.statement_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  import_batch_id UUID REFERENCES public.import_batches(id) ON DELETE SET NULL,
  source_filename TEXT NOT NULL,
  statement_period_start DATE NOT NULL,
  statement_period_end DATE NOT NULL,
  opening_balance NUMERIC(14, 2) NOT NULL,
  closing_balance NUMERIC(14, 2) NOT NULL,
  total_debits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  total_credits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  transaction_count INT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  balance_source TEXT NOT NULL DEFAULT 'explicit_statement'
    CHECK (balance_source IN ('explicit_statement', 'derived_arithmetic', 'derived_running_balance', 'manual_verified')),
  confidence_score INT NOT NULL DEFAULT 100,
  reconciliation_status TEXT NOT NULL DEFAULT 'matched'
    CHECK (reconciliation_status IN ('matched', 'discrepancy', 'needs_review')),
  discrepancy_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  continuity_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (continuity_status IN ('matched', 'mismatch', 'gap', 'overlapping', 'unverified')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_snapshots_account_period
  ON public.statement_snapshots(account_id, statement_period_start ASC, statement_period_end ASC);
CREATE INDEX IF NOT EXISTS idx_snapshots_user
  ON public.statement_snapshots(user_id);

-- 4. Enable Row Level Security
ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_snapshots ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies
CREATE POLICY "Users own banks" ON public.banks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users own statement snapshots" ON public.statement_snapshots
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
