# CHELAV (ചെലവ്) — Existing Duplicate & Balance Reconciliation Report
## User Reference Balance Reconciled: ₹400.05

### 1. Indian Bank Ledger Reconciliation Against Reference Balance
- **User-Provided Current Balance Reference**: **₹400.05** (as of 28 November 2026).
- **Primary Source Evidence**: Indian Bank 51-Page Statement (`AccountStatement_28-11-2026 05_18_21.pdf`):
  - **Account Number**: `••••0318` (7538430318)
  - **Statement Period**: 01 October 2026 – 28 November 2026
  - **Opening Balance**: **₹4,345.78**
  - **Total Credits**: **+₹174,950.00**
  - **Total Debits**: **-₹178,895.73**
  - **Ending Balance on Statement**: **₹400.05**
- **CHELAV Mathematical Identity Audit**:
  $$\text{Ending Balance} = \text{Opening Balance} + \sum \text{Credits} - \sum \text{Debits}$$
  $$4,345.78 + 174,950.00 - 178,895.73 = 179,295.78 - 178,895.73 = \mathbf{400.05}$$
- **Discrepancy Amount**: **₹0.00 (Exact Match to the Paise)**
- **Audit Conclusion**: The Indian Bank statement data completely and accurately reconciles to the user's reference balance of ₹400.05.

---

### 2. Historical Statement Overlap & Duplicate Audit

#### Statement 1 vs Statement 2 Overlap Analysis:
- **Statement 1** (`AccountStatement_27-11-2026 13_08_25.pdf`):
  - Period: 20 Oct 2026 – 27 Nov 2026
  - Total Transactions: 253
  - Opening: ₹298.28 | Closing: ₹460.05
- **Statement 2** (`AccountStatement_28-11-2026 05_18_21.pdf`):
  - Period: 01 Oct 2026 – 28 Nov 2026
  - Total Transactions: 330
  - Opening: ₹4,345.78 | Closing: ₹400.05

#### Transaction Reconciliation Breakdown:
1. **Historical Pre-period Transactions (01 Oct – 19 Oct)**:
   - 73 transactions present only in Statement 2.
   - Beginning balance: ₹4,345.78.
   - Ending balance on 19 Oct after debit of ₹250 to Shaja Fathima: **₹298.28**.
   - **Perfect Continuity**: Statement 1 opened at exactly ₹298.28 on 20 Oct!
2. **Overlapping Core Transactions (20 Oct – 27 Nov)**:
   - 253 transactions present in BOTH Statement 1 and Statement 2.
   - Using CHELAV's multi-signal deduplication, all 253 are recognized as already existing.
   - 0 duplicate transactions inserted into the canonical ledger.
   - All 253 transactions receive provenance records in `transaction_statement_sources`.
3. **Latest Transactions (28 Nov 2026)**:
   - 4 transactions occurred on 28 Nov 2026:
     - `YESB0YBLUPI/Tea garden` (Debit: ₹60.00) -> Balance: ₹400.05
     - `HDFC0MERUPI/SPOTIFY INDIA` (Debit: ₹1.00) -> Balance: ₹399.05
     - `UPI RVSL/104560586527` (Credit: ₹1.00) -> Ending Balance: **₹400.05**.
   - These 4 transactions were newly discovered and inserted into the ledger.

---

### 3. Consolidated Production Database Safety Plan
- **No Blind Deletion**: No production records were deleted or altered.
- **Unified Canonical Ledger**: When Statement 2 is imported into CHELAV, the resulting ledger contains exactly **330 canonical transactions**.
- **Calculated Ledger Balance**: Exactly **₹400.05**.
