export type CurrencyCode = "INR";

export type TransactionDirection = "debit" | "credit";

export type TransactionType =
  | "expense"
  | "income"
  | "internal_transfer"
  | "external_transfer"
  | "cash_withdrawal"
  | "cash_deposit"
  | "refund"
  | "reversal"
  | "bank_charge"
  | "investment"
  | "loan_repayment"
  | "credit_card_payment"
  | "unknown";

export type ConfidenceLevel = "high" | "moderate" | "low";

export type AccountType =
  | "savings"
  | "current"
  | "salary"
  | "cash"
  | "credit_card"
  | "other"
  | "bank_savings"
  | "bank_current"
  | "cash_wallet";

export interface Bank {
  id: string;
  user_id: string;
  name: string;
  code: string | null;
  icon: string | null;
  country: string;
  currency: CurrencyCode;
  created_at: string;
  updated_at: string;
  accounts_count?: number;
}

export interface Account {
  id: string;
  user_id: string;
  bank_id: string | null;
  bank_name?: string | null;
  bank?: Bank | null;
  name: string;
  account_number_masked: string | null;
  account_type: AccountType;
  opening_balance: number;
  opening_balance_date: string | null;
  current_balance: number;
  latest_statement_closing_balance: number | null;
  currency: CurrencyCode;
  is_included_in_total: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export type BalanceSource =
  | "explicit_statement"
  | "derived_arithmetic"
  | "derived_running_balance"
  | "manual_verified";

export type ContinuityStatus =
  | "matched"
  | "mismatch"
  | "gap"
  | "overlapping"
  | "unverified";

export interface StatementSnapshot {
  id: string;
  user_id: string;
  account_id: string;
  import_batch_id: string | null;
  source_filename: string;
  statement_period_start: string;
  statement_period_end: string;
  opening_balance: number;
  closing_balance: number;
  total_debits: number;
  total_credits: number;
  transaction_count: number;
  currency: CurrencyCode;
  balance_source: BalanceSource;
  confidence_score: number;
  reconciliation_status: "matched" | "discrepancy" | "needs_review";
  discrepancy_amount: number;
  continuity_status: ContinuityStatus;
  created_at: string;
}

export interface Category {
  id: string;
  user_id: string | null;
  name: string;
  kind: "expense" | "income" | "transfer";
  parent_id: string | null;
  icon: string | null;
  is_system: boolean;
  sort_order: number;
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  category_name?: string;
  account_name?: string;
  import_batch_id: string | null;
  tx_date: string; // YYYY-MM-DD
  amount: number; // Always positive
  direction: TransactionDirection;
  tx_type: TransactionType;
  merchant_name: string | null;
  description: string;
  original_narration: string | null;
  reference_number: string | null;
  running_balance: number | null;
  confidence_score: number;
  confidence_level: ConfidenceLevel;
  is_manual_category: boolean;
  is_reconciled: boolean;
  notes: string | null;
  tags: string[];
  dedup_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParsedTransaction {
  tempId: string;
  txDate: string; // YYYY-MM-DD
  amount: number;
  direction: TransactionDirection;
  txType: TransactionType;
  merchantName: string;
  description: string;
  originalNarration: string;
  referenceNumber: string | null;
  runningBalance: number | null;
  suggestedCategory: string;
  confidenceScore: number;
  confidenceLevel: ConfidenceLevel;
  classificationReason: string;
  upiVpa: string | null;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  duplicateReason: string | null;
  needsReview: boolean;
  selected: boolean;
}

export interface StatementMetadata {
  bankName: string;
  bankCode?: string | null;
  fileType: "pdf" | "xlsx" | "csv";
  accountNumberMasked: string | null;
  accountHolder: string | null;
  currency: CurrencyCode;
  periodStart: string | null;
  periodEnd: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  totalDebits: number | null;
  totalCredits: number | null;
  balanceSource?: BalanceSource;
  confidenceScore?: number;
  pageCount?: number;
}

export interface ParsedStatementResult {
  metadata: StatementMetadata;
  transactions: ParsedTransaction[];
  warnings: string[];
  balanceCheck: {
    passed: boolean;
    expectedEndingBalance: number | null;
    actualEndingBalance: number | null;
    discrepanciesCount: number;
    differenceAmount: number;
    source: BalanceSource;
  };
  detectedAccountMatch?: {
    matchedAccountId: string | null;
    matchedBankId: string | null;
    confidence: "exact_account_number" | "bank_name_only" | "none";
  };
}

export interface TransactionRule {
  id: string;
  user_id: string;
  pattern: string;
  match_type: "contains" | "exact" | "regex" | "vpa";
  category_id: string;
  category_name?: string;
  tx_type: TransactionType | null;
  priority: number;
  hit_count: number;
  is_active: boolean;
  created_at: string;
}

export interface ImportBatch {
  id: string;
  user_id: string;
  account_id: string;
  source_filename: string;
  file_type: string;
  bank_name: string | null;
  statement_period_start: string | null;
  statement_period_end: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_extracted: number;
  imported_count: number;
  skipped_count: number;
  duplicate_count: number;
  status: "pending" | "completed" | "failed";
  created_at: string;
}

export type TransferMatchStatus = "confirmed" | "suggested" | "rejected" | "needs_review";

export interface TransferLink {
  id: string;
  user_id: string;
  from_transaction_id: string;
  to_transaction_id: string;
  amount: number;
  confidence_score: number;
  confidence_level: ConfidenceLevel;
  status: TransferMatchStatus;
  match_reason: string | null;
  date_difference_days: number;
  matched_reference: string | null;
  created_at: string;
  updated_at: string;
  from_transaction?: Transaction;
  to_transaction?: Transaction;
}

export interface InternalTransferCandidate {
  fromTx: Transaction;
  toTx: Transaction;
  amount: number;
  confidenceScore: number;
  confidenceLevel: ConfidenceLevel;
  status: TransferMatchStatus;
  matchReason: string;
  dateDiffDays: number;
  matchedReference: string | null;
  signals: {
    exactAmount: boolean;
    referenceMatch: boolean;
    ownAccountRelation: boolean;
    directionCompatible: boolean;
    dateProximityDays: number;
    narrationKeywordMatched: boolean;
    contradictoryEvidence: boolean;
    contradictoryReason?: string;
  };
}

export type DuplicateMatchLevel = "exact" | "strong_probable" | "ambiguous" | "none";

export interface DuplicateMatchResult {
  isDuplicate: boolean;
  matchLevel: DuplicateMatchLevel;
  confidenceScore: number;
  existingTransactionId: string | null;
  reason: string;
  matchedSignals: {
    sameAccount: boolean;
    sameDirection: boolean;
    exactAmount: boolean;
    exactReference: boolean;
    sameDate: boolean;
    normalizedNarrationMatch: boolean;
    runningBalanceMatch: boolean;
    contradictoryEvidence: boolean;
  };
}

export interface TransactionStatementSource {
  id: string;
  user_id: string;
  account_id: string;
  transaction_id: string;
  import_batch_id: string;
  source_filename: string;
  statement_period_start: string | null;
  statement_period_end: string | null;
  raw_narration: string | null;
  extracted_amount: number;
  extracted_date: string;
  extracted_direction: TransactionDirection;
  extracted_reference: string | null;
  extracted_running_balance: number | null;
  match_decision: "created" | "matched_existing" | "manual_confirmed";
  match_confidence: number;
  match_reason: string | null;
  created_at: string;
}

export interface StatementOverlapSummary {
  totalExtracted: number;
  existingMatched: number;
  newToInsert: number;
  ambiguousCount: number;
  exactOverlapRatio: number;
  periodStart: string | null;
  periodEnd: string | null;
}

export interface SavedFilter {
  id: string;
  user_id: string;
  name: string;
  filter_criteria: Record<string, unknown>;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
}
