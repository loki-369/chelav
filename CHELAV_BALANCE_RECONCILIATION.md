# CHELAV (ചെലവ്) — Statement Balance Reconciliation & Continuity Engine

## 1. Mathematical Balance Integrity
For every statement, the system extracts or derives:
$$\text{Expected Closing Balance} = \text{Opening Balance} + \sum \text{Credits} - \sum \text{Debits}$$

### 1.1 Balance Sources & Confidence Levels
- `explicit_statement` (98% confidence): Explicit opening and closing balances found in statement header/summary (e.g., Indian Bank PDF: Opening ₹298.28, Closing ₹460.05).
- `derived_running_balance` (90% confidence): Inferred from the first and last transaction running balances when headers are missing.
- `derived_arithmetic` (70% confidence): Derived solely from transaction arithmetic.
- `manual_verified` (100% confidence): Explicitly verified and entered by user.

---

## 2. Statement Balance Continuity Across Periods
When multiple statements are uploaded over time:

### Status Codes
- `matched`: Previous statement closing balance equals the next statement opening balance ($|\Delta| \le 0.01$).
- `mismatch`: Discrepancy detected between consecutive statements. The exact difference is highlighted for review.
- `gap`: Statement dates have an unaccounted period (> 14 days), alerting the user to upload missing statements.
- `overlapping`: Statement periods overlap. Duplicate transactions are prevented via deterministic SHA-256 deduplication.
- `unverified`: The account's first statement; baseline established for future continuity checks.
