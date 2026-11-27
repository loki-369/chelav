# CHELAV (ചെലവ്) — Test Report & Verification Results

## 1. Test Suite Summary
- **Test Framework**: Vitest
- **Execution Date**: 2026-11-27
- **Test Files**: 2 passed (2)
- **Total Tests**: 9 passed (9)
- **TypeScript Strict Mode**: 0 errors (`tsc --noEmit`)
- **Next.js Production Build**: Compiled successfully (22 static & dynamic routes)

---

## 2. Test Details

### 2.1 Statement Parsing & Balance Integrity (`statements.test.ts`)
1. **Indian Bank 40-Page PDF (`AccountStatement_27-11-2026 13_08_25.pdf`)**:
   - Extraction of Opening Balance: ₹298.28 (Exact match)
   - Total Credits: ₹1,53,596.00 (Exact match)
   - Total Debits: ₹1,53,434.23 (Exact match)
   - Closing Balance: ₹460.05 (Exact match)
   - Arithmetic Balance Verification: PASSED (0 discrepancies)
   - Cross-page wrapped narration stitching: PASSED
   - Same-day ₹30 transfer deduplication safeguard: Distinct UPI reference numbers preserved.
2. **Reconciliation Workbook (`money_manager_reconciliation.xlsx`)**:
   - Extracted 217 transactions across sheets `Add - 6 to 27 Nov` and `Earlier items to review`.
   - Ignored non-transaction `Read me` sheet.

### 2.2 Balance Continuity Engine (`continuity.test.ts`)
- Consecutive statement perfect match: PASSED (`matched`)
- Mismatched opening vs previous closing: PASSED (`mismatch`, calculated exact difference)
- Statement period gap detection: PASSED (`gap`, >14 days)
- Statement period overlap detection: PASSED (`overlapping`)
