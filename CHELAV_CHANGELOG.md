# CHELAV (ചെലവ്) — Technical Changelog

### [1.3.0] — 2026-11-28
#### Added
- **Intelligent Statement Overlap & Deduplication Engine** (`src/lib/reconciliation/deduplication-engine.ts`):
  - Multi-signal duplicate detection evaluating account identity, direction, exact amount, bank reference numbers (UPI RRN, UTR, IMPS), date proximity, running balances, and normalized core narrations.
  - Distinguishes legitimate same-day same-amount transactions with different bank references from duplicates.
  - Generates duplicate match levels: `exact`, `strong_probable`, `ambiguous`, and `none`.
- **Statement Provenance System**:
  - Many-to-One relationship tracking every bank statement file in which a transaction appears.
  - Database table `transaction_statement_sources` (Migration `0006_statement_provenance_and_ledger.sql`).
  - Records provenance with `match_decision: 'created'` for new records and `'matched_existing'` for overlapping statements.
- **Import Review Matrix & Filter Controls** (`src/app/import/page.tsx`):
  - Added filter pills for `All`, `New`, `Already in ledger`, and `Needs attention`.
  - Side-by-side duplicate evidence display and ambiguous candidate management.
- **Indian Bank Balance Reconciliation**:
  - Reconciled Indian Bank 51-page statement (01 Oct – 28 Nov 2026) to exact user-provided reference balance of **₹400.05** ($4345.78 + 174950.00 - 178895.73 = 400.05$).
  - Mathematical identity verified with ₹0.00 discrepancy.
- **Automated Test Suite (Tests 1 through 15)**:
  - 16 new automated tests in `src/lib/reconciliation/__tests__/deduplication-ledger.test.ts`.
  - Total automated test suite now covers 39 passing tests across 4 test suites.

---

### [1.2.0] — 2026-11-28
- Two-Bank Financial Intelligence upgrade for Indian Bank & Canara Bank.
- Multi-signal internal transfer matching engine and `/transfers` management interface.
- Advanced multi-criteria filtering drawer and saved presets on `/transactions`.
