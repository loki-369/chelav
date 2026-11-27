-- CHELAV (ചെലവ്) — Initial PostgreSQL Schema & Row Level Security
-- Uses fixed-precision NUMERIC(14,2) for all monetary amounts.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  email TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User Preferences
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  default_currency TEXT NOT NULL DEFAULT 'INR',
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  number_format TEXT NOT NULL DEFAULT 'en-IN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Financial Accounts
CREATE TABLE IF NOT EXISTS public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  bank_name TEXT,
  account_number_masked TEXT,
  account_type TEXT NOT NULL DEFAULT 'bank_savings'
    CHECK (account_type IN ('bank_savings', 'bank_current', 'cash_wallet', 'credit_card', 'other')),
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  currency TEXT NOT NULL DEFAULT 'INR',
  is_included_in_total BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounts_user ON public.accounts(user_id);

-- 4. Categories (system defaults have user_id IS NULL)
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'income', 'transfer')),
  parent_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  icon TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_categories_user ON public.categories(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_system_name ON public.categories(LOWER(name), kind) WHERE user_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_name ON public.categories(user_id, LOWER(name), kind) WHERE user_id IS NOT NULL;

-- 5. Merchants
CREATE TABLE IF NOT EXISTS public.merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  default_category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  upi_vpa TEXT,
  transaction_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_merchants_user ON public.merchants(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_merchants_unique ON public.merchants(user_id, normalized_name);

-- 6. User Categorisation Rules
CREATE TABLE IF NOT EXISTS public.transaction_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pattern TEXT NOT NULL,
  match_type TEXT NOT NULL DEFAULT 'contains' CHECK (match_type IN ('contains', 'exact', 'regex', 'vpa')),
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  tx_type TEXT,
  priority INT NOT NULL DEFAULT 100,
  hit_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rules_user ON public.transaction_rules(user_id, is_active);

-- 7. Import Batches
CREATE TABLE IF NOT EXISTS public.import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  source_filename TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'xlsx', 'csv')),
  bank_name TEXT,
  statement_period_start DATE,
  statement_period_end DATE,
  opening_balance NUMERIC(14, 2),
  closing_balance NUMERIC(14, 2),
  total_extracted INT NOT NULL DEFAULT 0,
  imported_count INT NOT NULL DEFAULT 0,
  skipped_count INT NOT NULL DEFAULT 0,
  duplicate_count INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_batches_user ON public.import_batches(user_id, created_at DESC);

-- 8. Imported Statements (private storage metadata)
CREATE TABLE IF NOT EXISTS public.imported_statements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.import_batches(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT NOT NULL,
  mime_type TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_imported_statements_user ON public.imported_statements(user_id);

-- 9. Transactions
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  merchant_id UUID REFERENCES public.merchants(id) ON DELETE SET NULL,
  import_batch_id UUID REFERENCES public.import_batches(id) ON DELETE SET NULL,
  tx_date DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  tx_type TEXT NOT NULL DEFAULT 'expense' CHECK (
    tx_type IN (
      'expense', 'income', 'internal_transfer', 'external_transfer',
      'cash_withdrawal', 'cash_deposit', 'refund', 'reversal',
      'bank_charge', 'investment', 'loan_repayment', 'credit_card_payment', 'unknown'
    )
  ),
  merchant_name TEXT,
  description TEXT NOT NULL,
  original_narration TEXT,
  reference_number TEXT,
  running_balance NUMERIC(14, 2),
  confidence_score INT NOT NULL DEFAULT 100 CHECK (confidence_score >= 0 AND confidence_score <= 100),
  confidence_level TEXT NOT NULL DEFAULT 'high' CHECK (confidence_level IN ('high', 'moderate', 'low')),
  is_manual_category BOOLEAN NOT NULL DEFAULT FALSE,
  is_reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  dedup_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON public.transactions(user_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON public.transactions(account_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON public.transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_ref ON public.transactions(user_id, account_id, reference_number)
  WHERE reference_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_dedup ON public.transactions(user_id, account_id, dedup_hash)
  WHERE dedup_hash IS NOT NULL;

-- 10. Transfer Links (prevents double counting internal transfers)
CREATE TABLE IF NOT EXISTS public.transfer_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  to_transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_transaction_id, to_transaction_id)
);

-- 11. Reconciliation Records
CREATE TABLE IF NOT EXISTS public.reconciliation_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES public.import_batches(id) ON DELETE SET NULL,
  statement_opening_balance NUMERIC(14, 2),
  statement_closing_balance NUMERIC(14, 2),
  calculated_closing_balance NUMERIC(14, 2),
  discrepancy_amount NUMERIC(14, 2) DEFAULT 0.00,
  matched_count INT NOT NULL DEFAULT 0,
  missing_count INT NOT NULL DEFAULT 0,
  duplicate_count INT NOT NULL DEFAULT 0,
  uncertain_count INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('matched', 'discrepancy', 'pending')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigger to auto-recalculate account current_balance
CREATE OR REPLACE FUNCTION public.recalculate_account_balance(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_opening NUMERIC(14, 2);
  v_delta NUMERIC(14, 2);
BEGIN
  SELECT opening_balance INTO v_opening FROM public.accounts WHERE id = p_account_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(
    SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END),
    0.00
  )
  INTO v_delta
  FROM public.transactions
  WHERE account_id = p_account_id;

  UPDATE public.accounts
  SET current_balance = v_opening + v_delta,
      updated_at = NOW()
  WHERE id = p_account_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_transactions_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_account_balance(OLD.account_id);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.account_id <> NEW.account_id THEN
      PERFORM public.recalculate_account_balance(OLD.account_id);
    END IF;
    PERFORM public.recalculate_account_balance(NEW.account_id);
    RETURN NEW;
  ELSE
    PERFORM public.recalculate_account_balance(NEW.account_id);
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_tx_balance_sync ON public.transactions;
CREATE TRIGGER trg_tx_balance_sync
AFTER INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.trg_transactions_balance();

-- Auto-create profile and preferences on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable Row Level Security on ALL tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imported_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_records ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users own profile" ON public.profiles FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "Users own preferences" ON public.user_preferences FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own accounts" ON public.accounts FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Read system or own categories" ON public.categories FOR SELECT USING (user_id IS NULL OR auth.uid() = user_id);
CREATE POLICY "Manage own categories" ON public.categories FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Update own categories" ON public.categories FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Delete own categories" ON public.categories FOR DELETE USING (auth.uid() = user_id);
CREATE POLICY "Users own merchants" ON public.merchants FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own rules" ON public.transaction_rules FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own import batches" ON public.import_batches FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own statements" ON public.imported_statements FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own transactions" ON public.transactions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own transfer links" ON public.transfer_links FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users own reconciliation" ON public.reconciliation_records FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Private storage bucket for uploaded statements
INSERT INTO storage.buckets (id, name, public)
VALUES ('statements', 'statements', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Users upload own statements"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'statements' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "Users read own statements"
ON storage.objects FOR SELECT
USING (bucket_id = 'statements' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "Users delete own statements"
ON storage.objects FOR DELETE
USING (bucket_id = 'statements' AND auth.uid()::text = (storage.foldername(name))[1]);
