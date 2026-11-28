# CHELAV (ചെലവ്) — Two-Bank Internal Transfer Detection Engine

### 1. Overview
The **Two-Bank Transfer Detection Engine** (`src/lib/reconciliation/transfer-engine.ts`) is designed to eliminate the most common problem in multi-bank personal finance: **double-counting transfers between own accounts as separate income and expenses**.

When a user moves ₹5,000 from **Indian Bank** to **Canara Bank**:
- Indian Bank records a **Debit of ₹5,000**.
- Canara Bank records a **Credit of ₹5,000**.
- **Without Transfer Intelligence**: The user's monthly expenses are overstated by ₹5,000, and income is overstated by ₹5,000.
- **With CHELAV Transfer Intelligence**: The pair is identified, linked in `transfer_links`, and classified as `internal_transfer`. Net cash flow impact is exactly **₹0.00**.

---

### 2. Multi-Signal Scoring System (Max: 100 Points)

The engine evaluates candidate pairs against 6 weighted signals:

| Signal | Description | Weight |
| :--- | :--- | :---: |
| **Exact Amount Match** | `abs(debit.amount - credit.amount) < 0.001` | **20 pts** |
| **Reference / UTR / RRN Match** | Matching 12-digit UPI RRN, 16-22 char UTR, or IMPS reference | **35 pts** |
| **Verified Own-Account Pair** | Source and destination belong to the same user (e.g. Indian Bank & Canara Bank) | **20 pts** |
| **Compatible Direction** | Source is `debit`, destination is `credit`, different accounts | **10 pts** |
| **Date Proximity** | Same calendar day: **+10 pts**<br>1 calendar day apart: **+7 pts**<br>2 calendar days apart: **+4 pts** | **10 pts** |
| **Narration Keywords** | Heuristic keywords ("self", "own account", "transfer to canara", "from indian bank") | **5 pts** |
| **Total Possible Score** | | **100 pts** |

---

### 3. Confidence Thresholds & Matching Actions

```
Score >= 90  ──> Confirmed Match (Auto-linked / 1-click confirmation)
Score 75-89  ──> Suggested Match (High confidence, user review recommended)
Score 50-74  ──> Needs Review (Moderate confidence, requires user attention)
Score < 50   ──> Rejected / Independent External Transactions
```

#### Contradiction Rules (Hard Veto):
- **Amount Mismatch**: Debit ₹5,000 vs Credit ₹4,950 ➔ Score = 0, Status = `rejected`.
- **Direction Mismatch**: Debit-to-Debit or Credit-to-Credit ➔ Score = 0, Status = `rejected`.
- **Same Account**: Source account === Destination account ➔ Score = 0, Status = `rejected`.
- **External Merchant Identification**: Narration contains commercial merchants (e.g. Swiggy, Zomato, Amazon, Petrol) ➔ Flagged with contradiction veto, preventing false-positive pairing.

---

### 4. Unmatched Transfer Discovery
The engine automatically detects:
1. **Unmatched Outgoing**: An Indian Bank debit with self-transfer indicators that has no corresponding credit in Canara Bank (e.g. Canara Bank statement has not yet been uploaded).
2. **Unmatched Incoming**: A Canara Bank credit indicating a self-transfer whose debit counterpart in Indian Bank is missing.
Both appear on the `/transfers` screen under dedicated tabs with 1-click actions to upload the missing statement or review.
