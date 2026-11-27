# CHELAV (ചെലവ്) — Multi-Bank Architecture

## 1. Principles of Multi-Bank Separation
1. **Banks are distinct from Accounts**: A single Bank (e.g., "Indian Bank") can have multiple accounts (e.g., "Salary Savings", "Business Current").
2. **Account Independence**: Transactions, balances, snapshots, and reconciliation records belong strictly to an individual account.
3. **Dual Analytics**: Users can toggle between **Consolidated View** ("All Accounts") and **Bank View** ("Indian Bank") or **Individual Account View**.

---

## 2. Bank Management Workflow

### 2.1 Adding a Bank & Account
Users can manage banks under **More → Banks & Accounts**:
- Create Bank: Name, IFSC Code prefix, Currency.
- Create Account: Display name, Bank association, Account Type (`savings`, `current`, `salary`, `cash`, `credit_card`), masked number (`••••0318`), opening balance, and opening balance date.
- Safe Archival: Accounts with transactions cannot be deleted by accident; archiving preserves financial records while hiding them from active selectors.

### 2.2 Intelligent Bank & Account Detection During Statement Import
Users no longer have to manually pre-select an account prior to uploading:
1. When a statement (PDF, XLSX, CSV) is uploaded, the parser extracts the bank name, IFSC, and account number.
2. The system checks existing accounts:
   - **Exact Match**: If the masked account number matches an existing account, it is auto-linked.
   - **Bank Match**: If the bank matches but multiple accounts exist, it suggests the bank accounts.
   - **New Account**: If no account matches, an inline prompt allows one-click creation: "Create & Link [Bank Name] Account" without navigating away from the import workflow.
