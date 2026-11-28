# CHELAV (ചെലവ്) — Transaction Classification & Normalization

### 1. Classification Architecture
CHELAV uses a multi-stage classification pipeline for Indian banking narrations:
1. **Rule Engine Pre-evaluation**: Matches learned user rules by exact pattern, VPA (`*@upi`), regex, or substring.
2. **Indian Banking Narration Parser**: Extracts UPI VPA, 12-digit RRN, NEFT UTR, IMPS sender/receiver, POS merchant names, ATM withdrawal IDs, and bank service charges.
3. **Transaction Type Assignment**:
   - `expense`: Commercial payments, food, bills, utility, entertainment.
   - `income`: Salary credits, interest credits, business payouts.
   - `internal_transfer`: Movement between the user's verified own accounts (Indian Bank & Canara Bank).
   - `cash_withdrawal`: ATM cash withdrawals.
   - `cash_deposit`: Cash deposits via CDM / branch.
   - `bank_charge`: SMS charges, AMC fees, debit card annual charges.
   - `refund` / `reversal`: Reversal of failed UPI or merchant transactions.

---

### 2. Category Normalization
Default system categories are seeded via `0002_seed_categories.sql`:
- **Housing & Utilities**: Electricity, Water, Rent, Broadband.
- **Food & Dining**: Groceries, Supermarket, Restaurants, Delivery.
- **Transportation**: Fuel, Metro, Bus, Auto, Cab/Ride-hailing.
- **Healthcare**: Medicines, Hospital, Diagnostics, Doctor fees.
- **Personal Care**: Grooming, Clothing.
- **Financial**: Bank Charges, Taxes, Investment, Insurance.
- **Transfers**: Internal Transfer, Peer-to-Peer / Family Transfer.

---

### 3. User Feedback & Machine Learning Loop
When a user manually alters a category on `/transactions` or `/transfers`:
1. CHELAV stores a record in `learned_rules` with the extracted merchant pattern or VPA.
2. Subsequent statement imports automatically apply the learned category with a higher confidence score.
