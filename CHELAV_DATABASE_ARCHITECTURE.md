# CHELAV (ചെലവ്) — Database Architecture Specification

## 1. Overview & Data Model Design
CHELAV enforces strict multi-bank separation, account ownership, and immutable financial audit trails.

### Entity Relationship Diagram
```mermaid
erDiagram
    users ||--o{ banks : "owns"
    users ||--o{ accounts : "owns"
    banks ||--o{ accounts : "has"
    accounts ||--o{ transactions : "contains"
    accounts ||--o{ statement_snapshots : "tracks"
    accounts ||--o{ import_batches : "receives"
    import_batches ||--o{ transactions : "imports"
    import_batches ||--o{ statement_snapshots : "records"
    users ||--o{ categories : "creates"
    users ||--o{ transaction_rules : "defines"
```

---

## 2. Relational Schema Details

### 2.1 `banks`
Represents institutional banking entities distinct from individual financial accounts.
- `id` (UUID PK): Unique identifier.
- `user_id` (UUID FK -> auth.users): Isolation per user.
- `name` (TEXT): Display name (e.g. "Indian Bank", "HDFC Bank").
- `code` (TEXT): Bank code/IFSC prefix (e.g. `IDIB`, `HDFC`).
- `icon` (TEXT): Icon identifier.
- `country` (TEXT): Country code (`IN`).
- `currency` (TEXT): Default currency (`INR`).

### 2.2 `accounts`
Represents individual accounts (savings, current, salary, cash, credit card).
- `id` (UUID PK)
- `user_id` (UUID FK -> auth.users)
- `bank_id` (UUID FK -> banks.id, nullable)
- `name` (TEXT): Display name (e.g. "Primary Savings", "Personal Cash").
- `account_number_masked` (TEXT): Masked identifier (e.g. `••••0318`).
- `account_type` (TEXT): `savings` | `current` | `salary` | `cash` | `credit_card` | `other`.
- `opening_balance` (NUMERIC(14,2)): Initial ledger balance.
- `opening_balance_date` (DATE): Effective start date of initial balance.
- `current_balance` (NUMERIC(14,2)): Maintained by PostgreSQL trigger.
- `latest_statement_closing_balance` (NUMERIC(14,2)): Latest confirmed closing balance from bank statement.
- `is_included_in_total` (BOOLEAN): Toggle for consolidated balance calculation.
- `is_archived` (BOOLEAN): Soft-deletion to safeguard historical audit trails.

### 2.3 `statement_snapshots` (Immutable Boundary Records)
Every imported statement creates an immutable balance snapshot.
- `id` (UUID PK)
- `account_id` (UUID FK -> accounts.id)
- `import_batch_id` (UUID FK -> import_batches.id)
- `statement_period_start` (DATE)
- `statement_period_end` (DATE)
- `opening_balance` (NUMERIC(14,2))
- `closing_balance` (NUMERIC(14,2))
- `total_debits` (NUMERIC(14,2))
- `total_credits` (NUMERIC(14,2))
- `transaction_count` (INT)
- `balance_source` (TEXT): `explicit_statement` | `derived_running_balance` | `derived_arithmetic` | `manual_verified`
- `reconciliation_status` (TEXT): `matched` | `discrepancy` | `needs_review`
- `discrepancy_amount` (NUMERIC(14,2))
- `continuity_status` (TEXT): `matched` | `mismatch` | `gap` | `overlapping` | `unverified`

### 2.4 `transactions`
- `amount` (NUMERIC(14,2)): Always positive.
- `direction` (TEXT): `debit` | `credit`.
- `tx_type` (TEXT): `expense`, `income`, `internal_transfer`, `cash_withdrawal`, `cash_deposit`, `refund`, `reversal`, etc.
- `dedup_hash` (TEXT): SHA-256 hash incorporating transaction date, amount, direction, and bank reference/narration. Unique per `(user_id, account_id, dedup_hash)` to guarantee import idempotency.

---

## 3. Financial Integrity Triggers
Account balances are maintained deterministically using a PostgreSQL trigger (`trg_tx_balance_sync`) on `transactions` which recalculates `current_balance = opening_balance + SUM(credits) - SUM(debits)`.
