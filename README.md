# CHELAV (ചെലവ്)

**Your money. Your clarity.**

CHELAV is a minimal, mobile-first personal financial intelligence and bank statement reconciliation web application built with Next.js, TypeScript, Tailwind CSS, and Supabase.

## Features

- **Intelligent Statement Importer**: Upload bank statements in **PDF** (including multi-page Indian Bank statements with cross-page wrapped narrations), **XLSX** (including multi-sheet reconciliation workbooks), and **CSV**.
- **Hybrid Categorisation Engine**: Combines user-learned rules, bank-specific patterns (UPI Lite top-ups, BNA/ATM cash deposits, cashback, reversals), merchant/keyword matching, and P2P detection with confidence scoring.
- **Duplicate Detection & Idempotent Imports**: Uses bank reference numbers and deterministic SHA-256 hashes so legitimate same-day transfers are preserved while duplicate uploads are prevented.
- **Reconciliation Assistant**: Compares statement opening/closing/running balances and highlights matched, missing, and uncertain records.
- **Multiple Accounts & Transfers**: Tracks bank accounts and cash wallets with linked internal transfers that never double-count income or expenses.
- **Minimal Analytics**: Income, expenses, net cash flow, category breakdown, daily spending trend, and top merchants.
- **Mobile-First PWA**: Installable on iOS Safari and Android Chrome with safe-area support, light/dark/system themes, and Indian number formatting (`₹1,25,000.00`).

## Tech Stack

- **Frontend**: Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Lucide Icons, Recharts
- **Backend**: Next.js Route Handlers, Zod validation
- **Database & Auth**: Supabase PostgreSQL (with Row Level Security) & Supabase Auth
- **Parsing**: `pdf-parse`, `xlsx` (SheetJS), `papaparse`
- **Testing**: Vitest

## Setup & Installation

### 1. Clone and install

```bash
npm install
```

### 2. Configure Supabase

1. Create a new project at [supabase.com](https://supabase.com).
2. Run the SQL migrations in order in the Supabase SQL Editor:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_seed_categories.sql`
3. Copy `.env.example` to `.env.local` and fill in your Supabase credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Security**: Never commit `.env*` files, bank statements (`.pdf`, `.xlsx`, `.csv`), or `SUPABASE_SERVICE_ROLE_KEY`.

### 3. Development

```bash
npm run dev
```

### 4. Testing & Verification

```bash
npm run typecheck
npm test
npm run build
```

## Deployment (GitHub + Vercel)

1. Push this repository to GitHub (`git init && git add . && git commit -m "Initial CHELAV release"`).
2. Import the GitHub repository into [Vercel](https://vercel.com).
3. Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_APP_URL` in Vercel Project Environment Variables.
4. Deploy — pushes to `main` trigger production deployments and PRs generate preview deployments.
