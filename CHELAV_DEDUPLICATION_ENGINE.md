# CHELAV (ചെലവ്) — Intelligent Deduplication Engine Specification

### 1. Architectural Philosophy
A bank statement is a source of **transaction evidence**, not a separate collection of new transactions that must blindly be inserted. All statements uploaded for a bank account contribute to **one unified, canonical account ledger**.

---

### 2. Multi-Signal Matching Matrix

The engine (`src/lib/reconciliation/deduplication-engine.ts`) evaluates candidate transactions using 6 distinct signal dimensions:

| Signal | Criteria | Points | Match Outcome |
| :--- | :--- | :---: | :--- |
| **Account Identity** | `candidate.accountId === existingTx.accountId` | **Mandatory** | If false: Score = 0 (`none`). Never compare across accounts. |
| **Direction** | `candidate.direction === existingTx.direction` | **Mandatory** | If false: Score = 0 (`none`). Debit can never duplicate credit. |
| **Exact Amount** | `abs(candidate.amount - existingTx.amount) < 0.005` | **25 pts** | Base score for compatible account + direction + amount. |
| **Bank Reference** | Normalized UPI RRN, IMPS UTR, NEFT, Cheque No. | **45 pts** | If matching: +45 pts.<br>If both have distinct references: **Contradiction veto (Score = 10, distinct event)**. |
| **Date Proximity** | Same calendar day (`dayDiff === 0`) | **25 pts** | Same day: +25 pts.<br>1-day difference with matching reference: +15 pts. |
| **Running Balance** | `abs(cand.balance - exist.balance) < 0.01` | **20 pts** | Matching balance confirms identical point in ledger.<br>Distinct balance on same day proves separate consecutive events. |
| **Core Narration** | Strips ATM/branch noise, lowercases, compares core tokens | **10 pts** | Semantic merchant / payee match. |

---

### 3. Match Confidence Classifications

```
Score >= 90  ──> EXACT MATCH (isDuplicate: true, selected: false)
                 Action: Skips re-insertion; records statement provenance as 'matched_existing'.

Score 75-89  ──> STRONG PROBABLE MATCH (isDuplicate: true, selected: false)
                 Action: Skips re-insertion; links provenance.

Score 50-74  ──> AMBIGUOUS MATCH (isDuplicate: false, needsReview: true, selected: false)
                 Action: Held for user review on import screen; presents side-by-side evidence.

Score < 50   ──> NOT A MATCH (isDuplicate: false, selected: true)
                 Action: Genuinely new transaction; inserted into ledger and recorded in provenance.
```

---

### 4. Real-World Indian Bank Verification
The engine was tested against the user's real Indian Bank account statements:
- **Statement 1**: 20 Oct – 27 Nov 2026 (253 transactions, ending balance ₹460.05).
- **Statement 2**: 01 Oct – 28 Nov 2026 (330 transactions, ending balance ₹400.05).
- **Result**:
  - Overlapping transactions (20 Oct – 27 Nov): Exactly matched and skipped from re-insertion.
  - New historical transactions (01 Oct – 19 Oct): Genuinely inserted.
  - New latest transactions (28 Nov): Genuinely inserted.
  - Reconciled ending balance: **Exactly ₹400.05** matching the user's reference balance!
