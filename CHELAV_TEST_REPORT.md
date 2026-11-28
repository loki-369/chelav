# CHELAV (ചെലവ്) — Test & Verification Report
## Two-Bank Financial Intelligence & Reconciliation Engine

### 1. Test Execution Summary
- **Test Runner**: Vitest v2.1.9
- **TypeScript Typecheck**: Clean (0 errors across entire workspace)
- **Next.js Production Build**: Clean (25 static & dynamic routes compiled)
- **Total Tests Passed**: 22 tests across 3 suites (100% pass rate)

---

### 2. Scenario Coverage Matrix (Scenarios A through M)

| Scenario | Description | Result | Details |
| :---: | :--- | :---: | :--- |
| **A** | Indian Bank to Canara Bank (Same Date ₹5,000) | **PASS** | Auto-paired with score ≥ 90, status `confirmed`. Direction, amount, and reference matched. |
| **B** | Canara Bank to Indian Bank (Same Date ₹2,000) | **PASS** | Reverse transfer matched with score ≥ 90, status `confirmed`. |
| **C** | 1-Day Delay (10 Nov vs 11 Nov ₹5,000) | **PASS** | Matched with score = 97 (proximity 7 pts). Validated next-day bank settlement. |
| **D** | External Commercial Transaction (Swiggy / Amazon) | **PASS** | Contradiction veto triggered. Scored 25, status `rejected`. Prevented false positive. |
| **E** | Matching Amount Only (₹1,000 debit & credit, unrelated) | **PASS** | Score = 60, status `needs_review`. Requires explicit user confirmation. |
| **F** | Matching Reference Number (UPI RRN / UTR) | **PASS** | Reference match awarded +35 pts. Resulted in high-confidence match. |
| **G** | Amount Mismatch (₹5,000 vs ₹4,950) | **PASS** | Hard veto triggered. Score = 0, status `rejected`. |
| **H** | Missing Receiving Transaction | **PASS** | Unmatched outgoing transfer detected in Indian Bank awaiting Canara statement. |
| **I** | Reference Extraction Utility | **PASS** | Cleaned 12-digit RRN and alphanumeric UTRs from raw Indian banking narrations. |
| **J** | Combined Analytics Neutralization | **PASS** | Internal transfers neutralized to ₹0 income and ₹0 expense impact on combined view. |
| **K** | Multi-Account Filtering | **PASS** | Isolated transactions by bank, direction, amount threshold (> ₹1,000), and date. |
| **L** | Cross-Bank Search | **PASS** | Search query accurately returned matching transactions from both bank accounts. |
| **M** | Match & Undo Lifecycle Integrity | **PASS** | Linked transfer confirmed and undone. Original transaction types and amounts perfectly restored. |

---

### 3. Additional Test Suites
- `continuity.test.ts`: Statement continuity engine (4/4 tests passed):
  - Exact matched continuity between consecutive monthly statements.
  - Mismatch detection when opening balance does not equal previous closing balance.
  - Statement gap detection when a month is skipped.
  - Exact overlapping/duplicate statement detection.
- `statements.test.ts`: Real bank statement parsing (5/5 tests passed):
  - 40-page real Indian Bank PDF statement extraction with 100% balance accuracy.
