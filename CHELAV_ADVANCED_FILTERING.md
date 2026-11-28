# CHELAV (ചെലവ്) — Advanced Transaction Filtering Matrix

### 1. Overview
The `/transactions` screen and API route (`src/app/api/transactions/route.ts`) have been upgraded to support a comprehensive multi-criteria filtering matrix designed for two-bank reconciliations and deep transaction auditing.

---

### 2. Supported Filter Dimensions

| Filter Dimension | Controls & Parameters |
| :--- | :--- |
| **Bank Selection** | All Banks, Indian Bank, Canara Bank |
| **Account Selection** | Multi-account picker (checkboxes) across accounts |
| **Transaction Type** | All, Expense, Income, Internal Transfer, Cash Withdrawal, Refund |
| **Direction** | All, Debit (Outflow), Credit (Inflow) |
| **Amount Range** | Min Amount (₹), Max Amount (₹), Exact Amount Match |
| **Date Scope** | Presets (This Month, Last Month, Last 30 Days, Last 90 Days, This Year, All Time) + Custom Start/End Date |
| **Category** | Multi-category selection |
| **Reference Presence**| Has Reference / UTR Only, Any |
| **Confidence Level** | High, Moderate, Low |
| **Full-Text Search** | Searches description, merchant name, original narration, and reference number |

---

### 3. User Saved Presets
Users can save frequent multi-criteria filter configurations as named presets (stored in `saved_filters` table):
- e.g. *"High Value Indian Bank Debits (> ₹5,000)"*
- e.g. *"Internal Transfers Pending Review"*
- e.g. *"Canara Bank UPI Spends"*

Presets are accessible via a 1-click pill bar at the top of the transaction view, with real-time active filter chip removal and one-click clear.
