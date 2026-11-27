-- CHELAV (ചെലവ്) — Migration 0004: Schema & Table Privileges Grant
-- Fixes "permission denied for table accounts" (code 42501) by granting required table, sequence, and routine privileges
-- to the authenticated and anon Supabase roles, while preserving Row Level Security (RLS).

-- 1. Grant USAGE on public schema
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 2. Grant ALL privileges on all existing tables in public schema
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;

-- 3. Grant ALL privileges on all existing sequences in public schema
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

-- 4. Grant ALL privileges on all existing routines/functions in public schema
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;

-- 5. Set default privileges for any future tables, sequences, and routines created in public schema
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated, service_role;

-- 6. Ensure non-partial unique index exists for dedup_hash matching ON CONFLICT specifications
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_dedup_full
  ON public.transactions (user_id, account_id, dedup_hash);
