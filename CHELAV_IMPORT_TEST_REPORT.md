# CHELAV (ചെലവ്) — Statement Import Test Execution Report
## Test Scenarios 1 Through 15

### 1. Test Summary
- **Test Runner**: Vitest v2.1.9
- **Total Tests**: 39 automated tests across 4 test suites
- **Overlap & Deduplication Test Suite**: `src/lib/reconciliation/__tests__/deduplication-ledger.test.ts` (16 tests passed)
- **Overall Pass Rate**: **100% (39/39 passing)**

---

### 2. Detailed Test Results (Scenarios 1 – 15)

| Test ID | Scenario Description | Expected Outcome | Actual Result |
| :---: | :--- | :--- | :---: |
| **Test 1** | June–Dec (300 txs) followed by Aug–Dec (200 txs: 180 existing, 20 new) | 300 initial, 180 skipped, 20 inserted. Total ledger = 320. | **PASS** |
| **Test 2** | Same statement uploaded twice | 0 duplicate transactions inserted. Idempotent import. | **PASS** |
| **Test 3** | Aug–Dec followed by June–Oct | Earlier June–July inserted; Aug–Oct matched; Nov–Dec preserved. | **PASS** |
| **Test 4** | PDF and Excel cross-format matching | Matches identical transaction despite formatting & whitespace variations. | **PASS** |
| **Test 5** | Same date, amount, narration — 2 genuine events | Distinct references / running balances prevent false duplicate merge. | **PASS** |
| **Test 6** | Same reference, different account | Cross-account transactions are never merged into one. | **PASS** |
| **Test 7** | Same amount, different direction | Debit and credit are never merged. | **PASS** |
| **Test 8** | Different narration, same bank reference | Matches existing transaction when bank reference & account agree. | **PASS** |
| **Test 9** | Missing reference with differing narration | Flagged as `ambiguous` for side-by-side user review. | **PASS** |
| **Test 10** | Repeated upload with different filename | Deduplication succeeds independently of file naming. | **PASS** |
| **Test 11** | Interrupted import retry | Retry resumes and skips already committed records without duplicates. | **PASS** |
| **Test 12** | Concurrent / Simultaneous imports | Deterministic canonical hash prevents race-condition duplicates. | **PASS** |
| **Test 13** | Cross-bank internal transfer | Indian Bank debit & Canara Bank credit remain two linked records. | **PASS** |
| **Test 14** | Analytics integrity | Canonical ledger guarantees un-inflated income, expense & balances. | **PASS** |
| **Test 15** | Conflicting statement information | Discrepancy is flagged without overwriting existing data. | **PASS** |
| **Real PDF** | Indian Bank 40-page + 51-page Overlap | Reconciles to exact user-provided reference balance of **₹400.05**. | **PASS** |
