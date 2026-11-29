import crypto from "crypto";
import { roundMoney } from "@/lib/format";
import type { TransactionDirection } from "@/types/finance";

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/**
 * Parses Indian & ISO date strings into YYYY-MM-DD.
 * Supports: "20 Oct 2026", "27-11-2026", "27/11/2026", "2026-11-06", Date objects, Excel serial numbers.
 */
export function parseFlexibleDate(input: unknown): string | null {
  if (!input) return null;

  if (input instanceof Date && !isNaN(input.getTime())) {
    const y = input.getFullYear();
    const m = String(input.getMonth() + 1).padStart(2, "0");
    const d = String(input.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  if (typeof input === "number" && input > 20000 && input < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(input) * 86400000;
    const dt = new Date(utcMs);
    return dt.toISOString().slice(0, 10);
  }

  const s = String(input).trim();
  if (!s) return null;

  // YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }

  // DD MMM YYYY (e.g., 20 Oct 2026, 01-Oct-2026, 29-Nov-2026)
  const dMonY = s.match(/^(\d{1,2})[-/\s]+([A-Za-z]{3,9})[-/\s]+(\d{4})$/);
  if (dMonY) {
    const mon = MONTHS[dMonY[2].slice(0, 3).toLowerCase()];
    if (mon) {
      return `${dMonY[3]}-${mon}-${dMonY[1].padStart(2, "0")}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }

  return null;
}

/**
 * Parses monetary strings like "INR 1,53,434.23", "₹2,000.00", "650", "-"
 */
export function parseAmount(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    return isNaN(input) ? null : roundMoney(input);
  }
  const s = String(input).trim();
  if (!s || s === "-" || s === "—" || s.toLowerCase() === "nil") return null;

  const cleaned = s
    .replace(/INR|RS\.?|₹|\+/gi, "")
    .replace(/,/g, "")
    .trim();

  if (!cleaned || cleaned === "-") return null;
  const num = Number(cleaned);
  return isNaN(num) ? null : roundMoney(num);
}

/**
 * Extracts UPI VPA (e.g. paytm.s2sx456@pty) from narration.
 */
export function extractUpiVpa(narration: string): string | null {
  const collapsed = narration.replace(/\s+/g, " ");
  const match = collapsed.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9]+)/);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Extracts UPI / bank reference number (e.g. /UPI/629382054096/ or BNA SEQ NO4790).
 */
export function extractReferenceNumber(narration: string): string | null {
  const noSpaces = narration.replace(/\r?\n/g, " ");

  // Canara / Indian Bank Chq number: Chq: 183017729364
  const chqMatch = noSpaces.match(/\bChq\s*[:\-]?\s*(\d{8,16})\b/i);
  if (chqMatch) return chqMatch[1];

  // UPI with CR/DR: UPI/CR/183017729364/ or UPI/DR/135151526957/
  const upiCrDrMatch = noSpaces.match(/UPI\/(?:CR|DR)\/(\d{8,16})\b/i);
  if (upiCrDrMatch) return upiCrDrMatch[1];

  // Standard UPI: /UPI/183017729364/ or UPI/183017729364/
  const upiMatch = noSpaces.match(/\/?UPI\/(\d{8,16})\b/i);
  if (upiMatch) return upiMatch[1];

  const bnaMatch = noSpaces.match(/BNA\s*SEQ\s*NO\s*(\d+)/i);
  if (bnaMatch) return `BNA-${bnaMatch[1]}`;

  const impsMatch = noSpaces.match(/\b(?:IMPS|NEFT|RTGS)\/([A-Za-z0-9]{6,22})/i);
  if (impsMatch) return impsMatch[1];

  // Standalone 12-digit UPI RRN
  if (/UPI/i.test(noSpaces)) {
    const rrnMatch = noSpaces.match(/\b(\d{12})\b/);
    if (rrnMatch) return rrnMatch[1];
  }

  return null;
}

/**
 * Extracts a clean merchant/payee name from Indian Bank, Canara Bank, or generic UPI narration.
 */
export function extractMerchantName(narration: string): string {
  const flat = narration.replace(/\r?\n/g, "").replace(/\s+/g, " ").trim();

  // Canara Bank UPI format: UPI/CR/183017729364/MR ISHAL /IDIB/...
  const canaraUpiMatch = flat.match(/UPI\/(?:CR|DR)\/\d+\/([^/]+)/i);
  if (canaraUpiMatch) {
    return cleanPayeeName(canaraUpiMatch[1]);
  }

  // Indian Bank UPI format: IFSC/PAYEE NAME/XXXXX12345/vpa/UPI/ref/...
  const parts = flat.split("/").map((p) => p.trim()).filter(Boolean);

  if (parts.length >= 2 && /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(parts[0])) {
    return cleanPayeeName(parts[1]);
  }

  // Fallback when first part was cut off (e.g. "/NASIR PETROLEUM AGENCY/...")
  if (flat.startsWith("/") && parts.length >= 1) {
    return cleanPayeeName(parts[0]);
  }

  if (/UPI Lite Collection Account/i.test(flat)) {
    return "UPI Lite Top-up";
  }

  if (/CASH DEP/i.test(flat)) {
    return "Cash Deposit (Self)";
  }

  if (/BNA SEQ NO/i.test(flat)) {
    return "Cash Deposit (BNA/ATM)";
  }

  if (parts.length >= 2) {
    return cleanPayeeName(parts[0]);
  }

  return cleanPayeeName(flat.slice(0, 48));
}

function cleanPayeeName(raw: string): string {
  return raw
    .replace(/\bINR\s*[\d,.]+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64) || "Unknown";
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function maskAccountNumber(accNo: string | null | undefined): string | null {
  if (!accNo) return null;
  const digits = accNo.replace(/\D/g, "");
  if (digits.length < 4) return accNo;
  return `••••${digits.slice(-4)}`;
}

/**
 * Deterministic deduplication hash.
 * Uses reference number when available so legitimate same-day same-amount transfers
 * with distinct UPI ref numbers are NEVER falsely merged.
 */
export function computeDedupHash(params: {
  txDate: string;
  amount: number;
  direction: TransactionDirection;
  referenceNumber: string | null;
  narration: string;
}): string {
  const { txDate, amount, direction, referenceNumber, narration } = params;
  const amtStr = roundMoney(amount).toFixed(2);
  const key = referenceNumber
    ? `${txDate}|${amtStr}|${direction}|REF:${referenceNumber.trim()}`
    : `${txDate}|${amtStr}|${direction}|NAR:${normalizeText(narration).slice(0, 80)}`;

  return crypto.createHash("sha256").update(key).digest("hex");
}
