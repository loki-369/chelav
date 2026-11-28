-- CHELAV (ചെലവ്) — Migration 0005: Two-Bank Financial Intelligence & Transfer Engine
-- Enhances transfer_links with matching evidence, confidence scores, and status lifecycle.
-- Adds saved_filters for user filter presets.

-- 1. Upgrade transfer_links table
ALTER TABLE public.transfer_links
  ADD COLUMN IF NOT EXISTS confidence_score INT NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS confidence_level TEXT NOT NULL DEFAULT 'high'
    CHECK (confidence_level IN ('high', 'moderate', 'low')),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'suggested', 'rejected', 'needs_review')),
  ADD COLUMN IF NOT EXISTS match_reason TEXT,
  ADD COLUMN IF NOT EXISTS date_difference_days INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS matched_reference TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_transfer_links_user_status
  ON public.transfer_links(user_id, status);

CREATE INDEX IF NOT EXISTS idx_transfer_links_from
  ON public.transfer_links(from_transaction_id);

CREATE INDEX IF NOT EXISTS idx_transfer_links_to
  ON public.transfer_links(to_transaction_id);

-- 2. Saved Filters Table for Advanced Filtering Presets
CREATE TABLE IF NOT EXISTS public.saved_filters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  filter_criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_filters_user ON public.saved_filters(user_id);

-- 3. Enable RLS
ALTER TABLE public.saved_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users own saved filters" ON public.saved_filters
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. Grant privileges
GRANT ALL ON TABLE public.saved_filters TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.transfer_links TO anon, authenticated, service_role;
