# CHELAV (ചെലവ്) — Production Deployment Guide

## 1. Prerequisites
- GitHub Repository: `https://github.com/loki-369/chelav.git`
- Production Host: Vercel (`https://chelav-omega.vercel.app/`)
- Database: Supabase PostgreSQL (Asia-Pacific / South Asia Mumbai)

---

## 2. Supabase Migrations
Run these migration files in order in your Supabase project's **SQL Editor**:
1. `supabase/migrations/0001_initial_schema.sql` (Profiles, Accounts, Transactions, RLS)
2. `supabase/migrations/0002_seed_categories.sql` (Default system categories)
3. `supabase/migrations/0003_multi_bank_and_snapshots.sql` (Banks table, Statement Snapshots, Continuity tracking, and Account upgrade)

---

## 3. Environment Variables (Vercel Project Settings)
Configure these variables under **Vercel Settings → Environment Variables**:
- `NEXT_PUBLIC_SUPABASE_URL`: `https://yitvukwtezjoftcsmxah.supabase.co`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: `sb_publishable_...` (or legacy JWT anon key)
- `SUPABASE_SERVICE_ROLE_KEY`: `sb_secret_...` (or legacy JWT service_role key)
- `NEXT_PUBLIC_APP_URL`: `https://chelav-omega.vercel.app`

---

## 4. Supabase Auth Configuration
In Supabase Dashboard → **Authentication**:
1. **URL Configuration**:
   - Site URL: `https://chelav-omega.vercel.app`
   - Redirect URLs: `https://chelav-omega.vercel.app/**`
2. **Email Provider**:
   - If immediate login without email verification is desired, toggle **Confirm email** to **OFF** in *Authentication → Providers → Email*.
