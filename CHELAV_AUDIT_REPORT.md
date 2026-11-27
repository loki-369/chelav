# CHELAV (ചെലവ്) — Comprehensive Application Audit Report

**Date**: 2026-11-27  
**Auditor**: Principal Fintech Software Architect & Senior Full-Stack Engineer  
**Scope**: Full codebase audit, architectural review, database schema evaluation, multi-bank management, statement parser accuracy, financial calculation verification, and mobile-first UI assessment.  
**Live Target**: https://chelav-omega.vercel.app/

---

## 1. Executive Summary

CHELAV is a personal financial management platform built using Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, and Supabase (PostgreSQL + Auth). While the initial foundation provides a clean minimal UI, fast statement parsing for Indian Bank PDFs and Excel reconciliation sheets, and core transaction management, several architectural deficiencies prevent it from operating as a production-grade multi-bank financial platform.

The most critical architectural gap is the **tight coupling of Banks and Accounts**:
1. Currently, there is no dedicated `banks` table. A user enters a string `bank_name` on an account, meaning multiple accounts at the same bank cannot be grouped or recognized consistently.
2. In the statement importer, users are forced to manually pre-select an account dropdown before uploading. If the uploaded statement contains account identifiers (e.g., Indian Bank `7538430318`, IFSC `IDIB000M159`), the system does not automatically detect or suggest linking/creating the bank and account during the import workflow.
3. Balance continuity across sequential or overlapping statements is not tracked in a dedicated statement snapshot history, making it impossible to audit opening-to-closing balance transitions across statements over time.
4. Analytics cannot be filtered by specific Banks or compared across multiple accounts.

---

## 2. Detailed Checklist & Status of Existing Features

| Area | Feature / Screen | Status | Issues Identified & Severity |
| :--- | :--- | :---: | :--- |
| **Auth** | Sign Up (`/register`) | Operational | Medium: Default email confirmation blocked immediate login without user knowing; sanitized URL to prevent invalid path. |
| **Auth** | Sign In (`/login`) | Operational | Low: Clean UI, needs clear error message for unconfirmed emails. |
| **Auth** | Password Recovery | Missing | Medium: No reset password route implemented. |
| **Dashboard** | Home Overview (`/`) | Operational | High: Shows consolidated balances across all accounts; lacks bank/account switcher. |
| **Dashboard** | Spending Breakdown | Operational | Low: Responsive horizontal bar chart works cleanly. |
| **Transactions** | Transaction List (`/transactions`) | Operational | Medium: Filterable by account and category, but cannot filter by Bank. |
| **Transactions** | Quick Add Sheet | Operational | Operational: Manual entry for expenses, income, and transfers. |
| **Transactions** | Detail Bottom Sheet | Operational | Operational: Edit category, personal rule learning, and deletion. |
| **Multi-Bank** | Bank Management | Incomplete | **Critical**: No `banks` entity. Bank is just an optional string on `accounts`. |
| **Multi-Bank** | Multiple Accounts | Partial | High: Accounts exist, but lack balance snapshots, opening balance date, or bank entity link. |
| **Importer** | Upload Screen (`/import`) | Operational | High: Forces manual account selection before upload instead of auto-detecting bank/account from file. |
| **Importer** | PDF Parsing | Operational | Operational: Indian Bank 40-page PDF parsed with 100% balance accuracy. |
| **Importer** | Excel / CSV Parsing | Operational | Operational: `money_manager_reconciliation.xlsx` extracts all 217 rows across sheets. |
| **Importer** | Duplicate Detection | Operational | Operational: SHA-256 hash + reference number prevents duplicates without merging distinct same-day transfers. |
| **Reconciliation** | Statement Verification | Partial | **Critical**: Only calculates discrepancy against account's live balance; does not store immutable statement snapshot or verify sequential statement continuity. |
| **Analytics** | Monthly Analytics (`/analytics`) | Operational | High: Filterable by month and single account; lacks "By Bank" grouping and multi-bank comparative view. |
| **Settings** | More & Settings (`/more`) | Operational | Medium: Account creation form is basic; no bank logo/metadata support. |
| **PWA** | Web App Manifest & Service Worker | Operational | Operational: Standalone mode, theme color, safe-bottom handling. |

---

## 3. Severity Classification of Identified Issues

### Critical Severity (Must Be Resolved)
1. **Lack of Dedicated Bank Entity & Bank-to-Account Relationship**:
   - *Problem*: Accounts store `bank_name TEXT`. If a user has two accounts in "Indian Bank" and one in "HDFC", there is no structured way to track banks, bank codes/IFSC, or aggregate by bank.
   - *Impact*: Fails the core requirement of true multi-bank architecture.
2. **Missing Statement Balance Snapshots & Continuity Engine**:
   - *Problem*: When statements are imported, closing and opening balances are only checked on the fly and discarded into a basic `reconciliation_records` row. Consecutive statements (e.g., Oct statement closing vs. Nov statement opening) cannot verify balance continuity over time.
   - *Impact*: Inability to detect missing statement periods or unexplained balance drift.
3. **Rigid Import Workflow (Forced Pre-Selection of Account)**:
   - *Problem*: In `/import`, the user must pick an account *before* file selection.
   - *Impact*: If the user uploads a statement for a new bank or another account, it can accidentally be imported into the wrong account. The system should auto-detect the bank and masked account number from the statement content and prompt to link or create the account inline.

### High Severity
1. **Analytics Dashboard Lacks Bank Grouping & Comparative View**:
   - The user cannot view "HDFC vs Indian Bank" or see bank-level spending/income breakdowns side by side.
2. **Transfer Tracking in Consolidated Analytics**:
   - While `internal_transfer` is filtered from expenses/income, transfers between accounts belonging to the *same* bank vs *different* banks should be clearly categorized and highlighted.

### Medium Severity
1. **Account Deletion / Archival Strategy**:
   - Accounts can be deleted via cascade, which permanently destroys all associated transactions and audit history. An `is_archived` status is required to preserve financial records.
2. **Missing Opening Balance Date**:
   - An account's opening balance has no `opening_balance_date`, making it difficult to establish where the account's historical ledger starts.

---

## 4. Architectural Remediation Plan

1. **Database Migration (`0003_multi_bank_and_snapshots.sql`)**:
   - Create `banks` table (`id`, `user_id`, `name`, `code`, `icon`, `country`, `currency`).
   - Upgrade `accounts` table: add `bank_id` (FK to `banks`), `opening_balance_date`, `latest_statement_closing_balance`, `is_archived`, `account_type` enum expansion (`savings`, `current`, `salary`, `cash`, `credit_card`, `other`).
   - Create `statement_snapshots` table: stores immutable statement period start/end, opening/closing balances, debits, credits, tx count, discrepancy, balance source, and continuity status.
   - Maintain full backward compatibility for existing user records.

2. **Parser & Detection Engine Upgrade**:
   - Enhance statement parsers to extract bank identifiers (IFSC, bank name) and masked account numbers directly.
   - Implement `detectBankAndAccount(metadata, existingAccounts)`: matches existing accounts by masked account number or bank name; if unmatched, offers one-click account creation during import.

3. **Statement Continuity & Reconciliation Assistant**:
   - Build a continuity verifier that queries consecutive statement snapshots for an account and flags:
     - `matched` (prev closing == next opening)
     - `mismatch` (balance difference)
     - `gap` (missing statement period)
     - `overlapping` (duplicate/overlapping date range)

4. **Multi-Bank Analytics & Account Switcher**:
   - Upgrade `/analytics` and `/` dashboard to support:
     - View: "All Accounts", "By Bank: [Bank Name]", or "Individual Account".
     - Minimal Bank Comparison table (Income, Expenses, Net Flow, Balance across banks).

5. **Refined UI & Mobile Touchpoints**:
   - Update navigation and selector components with minimal, calm styling following the design system.
