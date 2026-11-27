import type {
  ConfidenceLevel,
  TransactionDirection,
  TransactionRule,
  TransactionType,
} from "@/types/finance";
import { normalizeText } from "@/lib/parsers/normalizer";

export interface ClassificationResult {
  suggestedCategory: string;
  txType: TransactionType;
  confidenceScore: number;
  confidenceLevel: ConfidenceLevel;
  reason: string;
}

interface KeywordRule {
  keywords: RegExp;
  category: string;
  txType?: TransactionType;
  confidence: number;
  reason: string;
}

const MERCHANT_RULES: KeywordRule[] = [
  // Fuel
  {
    keywords: /\b(petroleum|petrol|diesel|fuel|hpcl|bpcl|iocl|indian oil|bharat petroleum|shell|nayara)\b/i,
    category: "Fuel",
    txType: "expense",
    confidence: 95,
    reason: "Fuel / petroleum merchant",
  },
  // Food & Dining
  {
    keywords: /\b(restaurant|hotel|bakery|cafe|foods|sweets|eggs|tea|coffee|biryani|kitchen|blinkit|swiggy|zomato|super\s*market|supermarket|grocery|groceries|mart|chay|canteen|mess)\b/i,
    category: "Food & Dining",
    txType: "expense",
    confidence: 93,
    reason: "Food, restaurant, bakery or grocery merchant",
  },
  // Transportation
  {
    keywords: /\b(ksrtc|kerala state road transport|chalokeralasrtc|irctc|railway|uber|ola|rapido|metro|bus|taxi|auto|flight|indigo|air india|parking|toll|fastag)\b/i,
    category: "Transportation",
    txType: "expense",
    confidence: 95,
    reason: "Transit, bus, rail or ride merchant",
  },
  // Healthcare
  {
    keywords: /\b(medicals|medical|pharmacy|chemist|hospital|clinic|diagnostic|apollo|lab|dental|health)\b/i,
    category: "Healthcare",
    txType: "expense",
    confidence: 95,
    reason: "Pharmacy or medical merchant",
  },
  // Education & Work
  {
    keywords: /\b(printers|press|stationery|books|xerox|photostat|college|university|school|tuition|course|udemy|coursera)\b/i,
    category: "Education & Work",
    txType: "expense",
    confidence: 89,
    reason: "Printing, stationery or education merchant",
  },
  // Bills & Utilities
  {
    keywords: /\b(electricity|kseb|water|gas|broadband|wifi|jio|airtel|bsnl|vi\b|recharge|rent|dth|bill)\b/i,
    category: "Bills & Utilities",
    txType: "expense",
    confidence: 92,
    reason: "Utility, telecom or bill payment",
  },
  // Shopping
  {
    keywords: /\b(mobiles|collections|store|traders|trade links|amazon|flipkart|myntra|ajio|meesho|fashion|garments|electronics)\b/i,
    category: "Shopping",
    txType: "expense",
    confidence: 86,
    reason: "Retail store or shopping merchant",
  },
  // Entertainment
  {
    keywords: /\b(cinema|movie|bookmyshow|netflix|spotify|youtube|prime|hotstar|gaming|steam|playstation)\b/i,
    category: "Entertainment",
    txType: "expense",
    confidence: 94,
    reason: "Entertainment or digital subscription",
  },
];

const PERSON_NAME_REGEX = /^(mr|mrs|ms|dr|mohammed|muhammed|ahammed|ishal|shaja|nihal|sakeer|anshad|jashmal|salman|sahad|hanan|raheel|rahil|haris|azeem|hibanourin|hiba|hiya|sadiq|mujeeb|fairos|bushair|rishin|arshad|irshad|sharjeel|nasih|rinshad|nawal|shibin|aboobacker|anirudh|sameer|jayanta|zibin|harinandan|padmini)\b/i;

export function toConfidenceLevel(score: number): ConfidenceLevel {
  if (score >= 90) return "high";
  if (score >= 70) return "moderate";
  return "low";
}

export function classifyTransaction(params: {
  merchantName: string;
  narration: string;
  direction: TransactionDirection;
  upiVpa: string | null;
  userRules?: TransactionRule[];
  categoryMap?: Map<string, string>;
}): ClassificationResult {
  const { merchantName, narration, direction, upiVpa, userRules = [], categoryMap } = params;
  const combined = `${merchantName} ${narration}`.replace(/\s+/g, " ").trim();
  const normalizedCombined = normalizeText(combined);

  // 1. User-defined rules take highest priority
  const sortedRules = [...userRules]
    .filter((r) => r.is_active)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of sortedRules) {
    const pattern = rule.pattern.trim();
    if (!pattern) continue;

    let matched = false;
    if (rule.match_type === "vpa" && upiVpa) {
      matched = upiVpa.toLowerCase() === pattern.toLowerCase();
    } else if (rule.match_type === "exact") {
      matched = normalizeText(merchantName) === normalizeText(pattern);
    } else if (rule.match_type === "contains") {
      matched = normalizedCombined.includes(normalizeText(pattern));
    } else if (rule.match_type === "regex") {
      try {
        matched = new RegExp(pattern, "i").test(combined);
      } catch {
        matched = false;
      }
    }

    if (matched) {
      const catName =
        rule.category_name ||
        categoryMap?.get(rule.category_id) ||
        (direction === "credit" ? "Other Income" : "Personal");
      return {
        suggestedCategory: catName,
        txType: rule.tx_type ?? (direction === "credit" ? "income" : "expense"),
        confidenceScore: 98,
        confidenceLevel: "high",
        reason: `Matched your rule: "${rule.pattern}"`,
      };
    }
  }

  // 2. Bank-specific & special patterns
  if (/upi lite collection account|lite top up/i.test(combined)) {
    return {
      suggestedCategory: "UPI Lite Top-up",
      txType: "internal_transfer",
      confidenceScore: 97,
      confidenceLevel: "high",
      reason: "Self-transfer to UPI Lite wallet",
    };
  }

  if (/cash dep|bna seq no|deposit by self/i.test(combined)) {
    return {
      suggestedCategory: "Cash Deposit",
      txType: "cash_deposit",
      confidenceScore: 97,
      confidenceLevel: "high",
      reason: "Cash deposit via ATM/BNA or branch",
    };
  }

  if (/atm wdl|atm cash|cash withdrawal/i.test(combined)) {
    return {
      suggestedCategory: "Cash Withdrawal",
      txType: "cash_withdrawal",
      confidenceScore: 97,
      confidenceLevel: "high",
      reason: "ATM cash withdrawal",
    };
  }

  if (/bhimcashback|cashback/i.test(combined) && direction === "credit") {
    return {
      suggestedCategory: "Cashback",
      txType: "income",
      confidenceScore: 95,
      confidenceLevel: "high",
      reason: "UPI / merchant cashback credit",
    };
  }

  if (/\b(refund|reversal|rev-)\b/i.test(combined)) {
    return {
      suggestedCategory: "Refund",
      txType: direction === "credit" ? "refund" : "reversal",
      confidenceScore: 92,
      confidenceLevel: "high",
      reason: "Refund or transaction reversal",
    };
  }

  if (/\b(interest|int\.?pd|sb int)\b/i.test(combined) && direction === "credit") {
    return {
      suggestedCategory: "Interest Received",
      txType: "income",
      confidenceScore: 95,
      confidenceLevel: "high",
      reason: "Bank interest credit",
    };
  }

  if (/\b(sms charge|bank charge|amc|annual fee|penalty|min bal)\b/i.test(combined) && direction === "debit") {
    return {
      suggestedCategory: "Financial",
      txType: "bank_charge",
      confidenceScore: 95,
      confidenceLevel: "high",
      reason: "Bank fee or service charge",
    };
  }

  // 3. Merchant & narration keyword matching
  for (const rule of MERCHANT_RULES) {
    if (rule.keywords.test(combined)) {
      if (direction === "credit") {
        return {
          suggestedCategory: "Refund",
          txType: "refund",
          confidenceScore: 76,
          confidenceLevel: "moderate",
          reason: `Credit from merchant (${rule.reason})`,
        };
      }
      return {
        suggestedCategory: rule.category,
        txType: rule.txType ?? "expense",
        confidenceScore: rule.confidence,
        confidenceLevel: toConfidenceLevel(rule.confidence),
        reason: rule.reason,
      };
    }
  }

  // 4. Business VPA hints (vyapar, paytmqr, payu, razorpay, okbizaxis)
  if (upiVpa && /(vyapar|paytmqr|paytm\.|payu|razorpay|okbizaxis|@pty$)/i.test(upiVpa)) {
    if (direction === "debit") {
      return {
        suggestedCategory: "Personal",
        txType: "expense",
        confidenceScore: 72,
        confidenceLevel: "moderate",
        reason: "Merchant QR/business UPI handle; verify category",
      };
    }
  }

  // 5. P2P UPI transfer detection (individuals)
  const isIndividual =
    PERSON_NAME_REGEX.test(merchantName) ||
    /\/UPI\/\d+\/(NO REMARK|NO REMARKS|UPI|Paid via SuperMoney|Navi UPI)/i.test(narration);

  if (isIndividual) {
    if (direction === "debit") {
      return {
        suggestedCategory: "Personal Transfer",
        txType: "external_transfer",
        confidenceScore: 55,
        confidenceLevel: "low",
        reason: "UPI transfer to an individual; purpose not visible in statement",
      };
    } else {
      return {
        suggestedCategory: "Transfer / Reimbursement",
        txType: "external_transfer",
        confidenceScore: 55,
        confidenceLevel: "low",
        reason: "Money received from an individual; verify if income or reimbursement",
      };
    }
  }

  // 6. Fallback
  return {
    suggestedCategory: direction === "credit" ? "Other Income" : "Uncategorised",
    txType: direction === "credit" ? "income" : "unknown",
    confidenceScore: 45,
    confidenceLevel: "low",
    reason: "Unclear narration; please review and categorise",
  };
}
