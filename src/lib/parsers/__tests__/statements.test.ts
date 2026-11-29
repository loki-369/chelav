import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { parseStatementFile } from "@/lib/parsers";
import { parseCanaraBankText } from "@/lib/parsers/canara-bank-pdf";
import { classifyTransaction } from "@/lib/categorizer/engine";
import { formatINR, roundMoney } from "@/lib/format";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../../..");
const PDF_PATH = path.join(WORKSPACE_ROOT, "AccountStatement_27-11-2026 13_08_25.pdf");
const XLSX_PATH = path.join(WORKSPACE_ROOT, "money_manager_reconciliation.xlsx");

describe("Indian Number Formatting", () => {
  it("formats INR with lakh/crore grouping", () => {
    expect(formatINR(125000)).toBe("₹1,25,000.00");
    expect(formatINR(-450.5)).toBe("-₹450.50");
    expect(formatINR(2000, { showSign: true })).toBe("+₹2,000.00");
  });
});

describe("Hybrid Categorisation Engine", () => {
  it("classifies fuel, food, transport, UPI Lite, and P2P accurately", () => {
    const fuel = classifyTransaction({
      merchantName: "NASIR PETROLEUM AGENCY",
      narration: "YESB0MCHUPI/NASIR PETROLEUM AGENCY/paytm@pty/UPI/123456789012/Paid via SuperMoney",
      direction: "debit",
      upiVpa: "paytm@pty",
    });
    expect(fuel.suggestedCategory).toBe("Fuel");
    expect(fuel.confidenceLevel).toBe("high");

    const bus = classifyTransaction({
      merchantName: "Kerala State Road Transport Co",
      narration: "UTIB0AXLUPI/Kerala State Road Transport Co/chalokeralasrtcdqr01@axl/UPI/630440279897",
      direction: "debit",
      upiVpa: "chalokeralasrtcdqr01@axl",
    });
    expect(bus.suggestedCategory).toBe("Transportation");
    expect(bus.confidenceLevel).toBe("high");

    const upiLite = classifyTransaction({
      merchantName: "UPI Lite Top-up",
      narration: "UPI Lite Collection Account /TRANSFER TO 7200643749 IDIB000M159/Ishal/Lite top up",
      direction: "debit",
      upiVpa: "ishal.ahmed@indianbank",
    });
    expect(upiLite.suggestedCategory).toBe("UPI Lite Top-up");
    expect(upiLite.txType).toBe("internal_transfer");

    const p2p = classifyTransaction({
      merchantName: "SHAJA FATHIMA",
      narration: "CNRB0000033/SHAJA FATHIMA/XXXXX62189/shajasakeer@okhdfcbank/UPI/133135486520/NO REMARK",
      direction: "debit",
      upiVpa: "shajasakeer@okhdfcbank",
    });
    expect(p2p.confidenceLevel).toBe("low");
    expect(p2p.suggestedCategory).toBe("Personal Transfer");
  });

  it("prioritizes user-created rules over generic predictions", () => {
    const res = classifyTransaction({
      merchantName: "ABC PETROL PUMP",
      narration: "UPI/123/ABC PETROL PUMP",
      direction: "debit",
      upiVpa: null,
      userRules: [
        {
          id: "r1",
          user_id: "u1",
          pattern: "ABC PETROL PUMP",
          match_type: "contains",
          category_id: "cat-fuel",
          category_name: "Fuel",
          tx_type: "expense",
          priority: 1,
          hit_count: 0,
          is_active: true,
          created_at: new Date().toISOString(),
        },
      ],
    });
    expect(res.suggestedCategory).toBe("Fuel");
    expect(res.confidenceScore).toBe(98);
  });
});

describe("Real Bank Statement Parsing", () => {
  it("extracts Indian Bank 40-page PDF with 100% balance accuracy", async () => {
    if (!fs.existsSync(PDF_PATH)) return;
    const buffer = fs.readFileSync(PDF_PATH);
    const result = await parseStatementFile({
      buffer,
      fileName: "AccountStatement_27-11-2026 13_08_25.pdf",
    });

    expect(result.metadata.bankName).toBe("Indian Bank");
    expect(result.metadata.accountNumberMasked).toBe("••••0318");
    expect(result.metadata.openingBalance).toBe(298.28);
    expect(result.metadata.closingBalance).toBe(460.05);
    expect(result.metadata.totalDebits).toBe(153434.23);
    expect(result.metadata.totalCredits).toBe(153596.0);
    expect(result.balanceCheck.passed).toBe(true);
    expect(result.balanceCheck.discrepanciesCount).toBe(0);
    expect(result.transactions.length).toBeGreaterThan(200);

    // Verify no false duplicate flags on distinct UPI ref numbers for same-day ₹30 transfers
    const nov18Rahil = result.transactions.filter(
      (t) => t.txDate === "2026-11-18" && t.amount === 30 && t.merchantName.includes("RAHIL")
    );
    expect(nov18Rahil.length).toBeGreaterThan(5);
    expect(nov18Rahil.every((t) => !t.isDuplicate)).toBe(true);
  });

  it("extracts Indian Bank 51-page PDF (01 Oct - 28 Nov 2026) with Ending Balance ₹400.05", async () => {
    const pdf2Path = path.join(WORKSPACE_ROOT, "AccountStatement_28-11-2026 05_18_21.pdf");
    if (!fs.existsSync(pdf2Path)) return;
    const buffer = fs.readFileSync(pdf2Path);
    const result = await parseStatementFile({
      buffer,
      fileName: "AccountStatement_28-11-2026 05_18_21.pdf",
    });

    console.log("PDF 2 Result:", {
      bankName: result.metadata.bankName,
      accountNo: result.metadata.accountNumberMasked,
      periodStart: result.metadata.periodStart,
      periodEnd: result.metadata.periodEnd,
      opening: result.metadata.openingBalance,
      closing: result.metadata.closingBalance,
      debits: result.metadata.totalDebits,
      credits: result.metadata.totalCredits,
      txCount: result.transactions.length,
      passed: result.balanceCheck.passed,
    });

    expect(result.metadata.bankName).toBe("Indian Bank");
    expect(result.metadata.accountNumberMasked).toBe("••••0318");
    expect(result.metadata.openingBalance).toBe(4345.78);
    expect(result.metadata.closingBalance).toBe(400.05);
    expect(result.metadata.totalCredits).toBe(174950.0);
    expect(result.metadata.totalDebits).toBe(178895.73);
    expect(result.balanceCheck.passed).toBe(true);
  });

  it("extracts money_manager_reconciliation.xlsx across both sheets", async () => {
    if (!fs.existsSync(XLSX_PATH)) return;
    const buffer = fs.readFileSync(XLSX_PATH);
    const result = await parseStatementFile({
      buffer,
      fileName: "money_manager_reconciliation.xlsx",
    });

    expect(result.metadata.fileType).toBe("xlsx");
    expect(result.transactions.length).toBe(217); // 175 + 42
  });

  it("extracts Canara Bank 5-page PDF statement (01-Oct-2026 to 29-Nov-2026) with 100% balance accuracy", () => {
    const rawText = `
Statement for A/c XXXXXXXX3222 between 01-Oct-2026 and 29-Nov-2026
Customer Id XXXXXX31
Name ISHAL AHAMMED
Phone +919496658520
Branch Code 2353
Branch Name MALAPPURAM DOWN HILL
Product Code 101
Product Name CANARA SB GENERAL
IFSC Code CNRB0002353
Address 277/15, Tirur Road, Down Hill, MALAPPURAM KERALA

Date Particulars Deposits Withdrawals Balance
Opening Balance 53.98
01-10-2026
UPI/CR/183017729364/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIA13B63F56ED35
4209AB55F34CABD6673/01/10/
2026 18:30:19
Chq: 183017729364
4,100.00 4,153.98

02-10-2026
UPI/DR/135151526957/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI5FD03EB5FE8C
5596B13D7AF89F532DFB/02/10
/2026 13:51:51
Chq: 135151526957
350.00 3,803.98

02-10-2026
UPI/DR/181552918202/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI953B3D69CB9D
5EE9A4CB6BEB5D7EA1BE/02/1
0/2026 18:15:53
Chq: 181552918202
20.00 3,783.98

02-10-2026
UPI/DR/214358401245/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIE5707C4B5C795
04BB2CEDB558D6C14B6/02/10/
2026 21:43:58
Chq: 214358401245
2,500.00 1,283.98

02-10-2026
UPI/DR/230312254997/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI5FC17C0203F05
A86811CCA3BC51CD2B8/02/10/
2026 23:03:12
Chq: 230312254997
1,211.00 72.98

04-10-2026
UPI/DR/195247587780/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI50932DFF06B45
82190BB2CF0893ECCDD/04/10/
2026 19:52:48
Chq: 195247587780
50.00 22.98

19-10-2026
UPI/CR/011125933205/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIF1E856D8061D5
15AA198BD02948F355D/19/10/2
026 01:11:26
Chq: 011125933205
4,060.00 4,082.98

19-10-2026
UPI/DR/220942447408/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI83998DA118C65
9D7AB566A2A99B97EFC/19/10/
2026 22:09:42
Chq: 220942447408
400.00 3,682.98

27-10-2026
UPI/DR/122954696743/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPID7817BF2CF4D
56799D0A17F20824D7C8/27/10/
2026 12:29:54
Chq: 122954696743
200.00 3,482.98

29-10-2026
UPI/DR/113949103713/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI2732D6E994885
FCB89A2ABA4229B0BF5/29/10/
2026 11:39:49
Chq: 113949103713
20.00 3,462.98

29-10-2026
UPI/DR/192911393742/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIC6E788D29DE5
5C68A9742DA6534BCC42/29/10
/2026 19:29:15
Chq: 192911393742
80.00 3,382.98

29-10-2026
UPI/DR/214831355705/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI6E64528540335
1689E2F77DE908CEA0C/29/10/
2026 21:48:35
Chq: 214831355705
140.00 3,242.98

30-10-2026
UPI/DR/191335144255/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI14BA6A1281F25
AA2B0E6E87F0CF29958/30/10/
2026 19:13:35
Chq: 191335144255
30.00 3,212.98

30-10-2026
UPI/DR/220834815977/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI46E9BD186FF85
C739C79906FA30A8E08/30/10/2
026 22:08:35
Chq: 220834815977
120.00 3,092.98

31-10-2026
UPI/DR/071914499162/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI67B1251277405
CC8867FACA423FE3F93/31/10/
2026 07:19:14
Chq: 071914499162
61.00 3,031.98

07-11-2026
UPI/DR/235051613443/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIBC5CE991D6E2
599A9AA116BF6061C25E/07/11/
2026 23:50:51
Chq: 235051613443
3,000.00 31.98

18-11-2026
UPI/DR/180016920556/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI26DF11D9C10F
568AA38758C96797D2D5/18/11/
2026 18:00:17
Chq: 180016920556
30.00 1.98

25-11-2026
UPI/CR/163226421121/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPID6C88F37339C5
D02A29883384C5FD077/25/11/2
026 16:32:26
Chq: 163226421121
9,500.00 9,501.98

25-11-2026
UPI/DR/192355888492/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI56E7958569045
BA4A2FD5DA0B8F91D41/25/11/
2026 19:23:56
Chq: 192355888492
380.00 9,121.98

25-11-2026
UPI/DR/223234554285/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI50422E50AC7A5
A329894E378A04401AE/25/11/2
026 22:32:34
Chq: 223234554285
204.00 8,917.98

26-11-2026
UPI/DR/003002011299/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI8CA2FE39ED97
505F954D18B387ED4F3B/26/11/
2026 00:29:51
Chq: 003002011299
25.00 8,892.98

26-11-2026
UPI/DR/144310204864/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI3BA6BBA2C030
5B789F4CDEAFF3EA0F53/26/1
1/2026 14:43:10
Chq: 144310204864
80.00 8,812.98

28-11-2026
UPI/DR/181118980223/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPIE5707C4B5C795
161AD49427BDE30A4DC/28/11/
2026 18:11:19
Chq: 181118980223
550.00 8,262.98

28-11-2026
UPI/DR/182523538952/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPI18379A6C77E65
7C3A537233C0434A255/28/11/2
026 18:25:23
Chq: 182523538952
2,100.00 6,162.98

28-11-2026
UPI/CR/224712657801/MR
ISHAL /IDIB/**58520@UPI/NO
REMARKS//UPID64F0F59C6545
16EA43B12A3C7835073/28/11/2
026 22:47:13
Chq: 224712657801
1,400.00 7,562.98

Closing Balance 7,562.98
`;

    const parsed = parseCanaraBankText(rawText);
    expect(parsed.metadata.bankName).toBe("Canara Bank");
    expect(parsed.metadata.accountNumberMasked).toBe("••••3222");
    expect(parsed.metadata.openingBalance).toBe(53.98);
    expect(parsed.metadata.closingBalance).toBe(7562.98);
    expect(parsed.metadata.periodStart).toBe("2026-10-01");
    expect(parsed.metadata.periodEnd).toBe("2026-11-29");
    expect(parsed.transactions).toHaveLength(25);
    expect(parsed.metadata.totalCredits).toBe(19060.00);
    expect(parsed.metadata.totalDebits).toBe(11551.00);
    expect(roundMoney(parsed.metadata.openingBalance! + parsed.metadata.totalCredits! - parsed.metadata.totalDebits!)).toBe(7562.98);

    // Verify first transaction details
    const tx1 = parsed.transactions[0];
    expect(tx1.txDate).toBe("2026-10-01");
    expect(tx1.amount).toBe(4100.00);
    expect(tx1.direction).toBe("credit");
    expect(tx1.merchantName).toBe("MR ISHAL");
    expect(tx1.referenceNumber).toBe("183017729364");
    expect(tx1.runningBalance).toBe(4153.98);

    // Verify second transaction (debit)
    const tx2 = parsed.transactions[1];
    expect(tx2.txDate).toBe("2026-10-02");
    expect(tx2.amount).toBe(350.00);
    expect(tx2.direction).toBe("debit");
    expect(tx2.merchantName).toBe("MR ISHAL");
    expect(tx2.referenceNumber).toBe("135151526957");
    expect(tx2.runningBalance).toBe(3803.98);

    // Verify last transaction (credit to reach ending balance of 7,562.98)
    const tx25 = parsed.transactions[24];
    expect(tx25.txDate).toBe("2026-11-28");
    expect(tx25.amount).toBe(1400.00);
    expect(tx25.direction).toBe("credit");
    expect(tx25.runningBalance).toBe(7562.98);
  });

  it("extracts real binary e-Passbook-2026-11-29-13-23-41-PM.pdf file with 25 transactions and exact balance", async () => {
    const canaraPath = path.join(WORKSPACE_ROOT, "e-Passbook-2026-11-29-13-23-41-PM.pdf");
    if (!fs.existsSync(canaraPath)) return;
    const buffer = fs.readFileSync(canaraPath);
    const result = await parseStatementFile({
      buffer,
      fileName: "e-Passbook-2026-11-29-13-23-41-PM.pdf",
    });

    expect(result.metadata.bankName).toBe("Canara Bank");
    expect(result.metadata.accountNumberMasked).toBe("••••3222");
    expect(result.metadata.openingBalance).toBe(53.98);
    expect(result.metadata.closingBalance).toBe(7562.98);
    expect(result.metadata.periodStart).toBe("2026-10-01");
    expect(result.metadata.periodEnd).toBe("2026-11-29");
    expect(result.transactions).toHaveLength(25);
    expect(result.metadata.totalCredits).toBe(19060.00);
    expect(result.metadata.totalDebits).toBe(11551.00);
    expect(result.balanceCheck.passed).toBe(true);
    expect(result.balanceCheck.discrepanciesCount).toBe(0);
  });
});
