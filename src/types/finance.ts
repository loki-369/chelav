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
  | "bank_savings"
  | "bank_current"
  | "cash_wallet"
  | "credit_card"
  | "other";

export interface Account {
  id: string;
  user_id: string;
  name: string;
  bank_name: string | null;
  account_number_masked: string | null;
  account_type: AccountType;
  opening_balance: number;
  current_balance: number;
  currency: CurrencyCode;
  is_included_in_total: boolean;
  created_at: string;
  updated_at: string;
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
