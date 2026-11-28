# CHELAV (ചെലവ്) — Technical Changelog
## Two-Bank Financial Intelligence & Production Upgrade

### [1.2.0] — 2026-11-28

#### Added
- **Two-Bank Financial Architecture**:
  - Full native support for **Indian Bank** and **Canara Bank** as user-owned accounts.
  - Canara Bank statement PDF parser (`src/lib/parsers/canara-bank-pdf.ts`).
  - Account balance and statement continuity isolation per bank.
- **Two-Bank Transfer Reconciliation Engine**:
  - Multi-signal scoring engine (`src/lib/reconciliation/transfer-engine.ts`) with 100-point weight matrix evaluating amounts, references, direction, date gaps, and narration heuristics.
  - Unmatched outgoing and incoming transfer discovery.
  - Dedicated `/transfers` management page with 6 status views (Confirmed, Suggested, Unmatched Outgoing, Unmatched Incoming, Needs Review, Rejected).
- **Advanced Multi-Criteria Filtering**:
  - Filter matrix on `/transactions` by Bank, Accounts, Direction, Type, Amount Min/Max/Exact, Date presets, Reference presence, and Category.
  - Saved filter presets (`/api/filters/presets`) with 1-click active chip removal.
- **Combined & Individual Analytics Upgrade**:
  - Quick Bank Switcher pills on Home Dashboard (`[Combined] [Indian Bank] [Canara Bank]`).
  - Automatic neutralization of internal transfers (₹0 net expense/income impact).
  - Transfer intelligence volume indicator on Dashboard and Analytics.
- **Comprehensive Vitest Test Suite**:
  - Full automated coverage for Scenarios A through M (`src/lib/reconciliation/__tests__/two-bank-transfer.test.ts`).

#### Fixed
- Fixed PostgreSQL partial index mismatch causing `there is no unique or exclusion constraint matching the ON CONFLICT specification` during statement import.
- Fixed `permission denied for table accounts` by providing schema grants and admin client fallback.
- Fixed Next.js build compilation and TypeScript typing errors across all 25 application routes.
