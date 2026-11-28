# CHELAV (ചെലവ്) — Two-Bank Financial Architecture
## Indian Bank & Canara Bank Multi-Bank Configuration

### 1. Executive Summary
CHELAV is architected to recognize **Indian Bank** and **Canara Bank** as two independent financial institutions belonging to the same authenticated user. Rather than treating accounts as generic isolated silos, CHELAV's data layer, reconciliation engine, and UI provide seamless multi-bank intelligence:
- Individual balance tracking and statement continuity per account.
- Cross-bank money movement recognition (internal transfers).
- Combined consolidated net worth and cash flow analytics with zero transfer double-counting.

---

### 2. Entity Relationship Model & Hierarchy

```
User (auth.users)
 │
 ├── Banks (Indian Bank, Canara Bank)
 │     ├── Bank Name
 │     ├── Bank Code (e.g., "IDIB", "CNRB")
 │     └── Country / Currency ("INR")
 │
 ├── Accounts (e.g., Indian Bank Savings, Canara Bank Primary)
 │     ├── bank_id (FK -> banks.id)
 │     ├── account_number_masked (e.g. "****0318", "****7890")
 │     ├── opening_balance & opening_balance_date
 │     ├── current_balance
 │     └── is_included_in_total (Boolean)
 │
 ├── Transactions
 │     ├── account_id (FK -> accounts.id)
 │     ├── direction ("debit" | "credit")
 │     ├── tx_type ("expense" | "income" | "internal_transfer" | ...)
 │     ├── reference_number (UPI RRN, UTR, IMPS Ref)
 │     └── dedup_hash (SHA-256 over user_id + account_id + tx_date + amount + direction + ref/narration)
 │
 ├── Transfer Links (transfer_links)
 │     ├── from_transaction_id (Debit Tx in Indian Bank / Canara Bank)
 │     ├── to_transaction_id (Credit Tx in Canara Bank / Indian Bank)
 │     ├── amount (INR)
 │     ├── confidence_score (0 - 100)
 │     ├── status ("confirmed" | "suggested" | "needs_review" | "rejected")
 │     └── date_difference_days (0, 1, 2+)
 │
 └── Statement Snapshots (statement_snapshots)
       ├── account_id (FK -> accounts.id)
       ├── statement_period_start & statement_period_end
       ├── opening_balance & closing_balance
       ├── total_debits & total_credits
       └── continuity_status ("matched" | "mismatch" | "gap" | "overlapping")
```

---

### 3. Individual Bank Isolation vs. Combined Analytics

| Metric | Indian Bank Only | Canara Bank Only | Combined Dashboard View |
| :--- | :--- | :--- | :--- |
| **Balance** | Indian Bank Balance (e.g., ₹10,000) | Canara Bank Balance (e.g., ₹5,000) | Consolidated Sum (₹15,000) |
| **Debit Transfer** | Outflow from Indian Bank account | Outflow from Canara Bank account | **Neutralized (₹0 expense)** |
| **Credit Transfer** | Inflow to Indian Bank account | Inflow to Canara Bank account | **Neutralized (₹0 income)** |
| **Net Cash Flow** | True individual cash flow | True individual cash flow | Real external income − external expenses |
| **Statement Audit**| Verified against Indian Bank PDF | Verified against Canara Bank PDF | Cross-verified statement chain |

---

### 4. Statement Parser Integrations
1. **Indian Bank Parser (`src/lib/parsers/indian-bank-pdf.ts`)**:
   - Parses multi-column tabular PDF statements (Date, Description, Cheque/Ref, Debit, Credit, Balance).
   - Extracts account numbers, branch IFSC (`IDIB...`), statement dates, and opening/closing balances.
   - Calculates total debits, total credits, and checks mathematical identity:
     $$\text{Closing Balance} = \text{Opening Balance} + \sum \text{Credits} - \sum \text{Debits}$$
2. **Canara Bank Parser (`src/lib/parsers/canara-bank-pdf.ts`)**:
   - Parses Canara Bank statement layouts (Value Date, Txn Date, Narration, Chq No, Withdrawal, Deposit, Balance).
   - Handles IFSC prefix `CNRB...`, customer ID, and masked 14-digit account numbers.
   - Normalizes UPI/IMPS references embedded in Canara narration strings.
