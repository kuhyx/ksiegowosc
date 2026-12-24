import { describe, expect, test } from "bun:test";
import { type Grosze, gr, nrbValid, taxMicroAccount } from "@ksiegowosc/domain";
import { formatReport, mask, matchBank, monthSums, taxTitle } from "./match";
import { amountOf, decode, mergeOps, parseMbankCsv, splitRow } from "./mbank";

// A made-up NIP that passes the check sum; never a real one.
const NIP = "1234563218";
const US = taxMicroAccount(NIP);
const ZUS = "83600000020260004567890123";

const csv = (rows: string[]) => [
  "mBank S.A. Bankowość Detaliczna;", "#Klient;", "JAN TESTOWY;", "", "#Numer rachunku;", "'11 1140 2004 0000 3002 0135 5387';",
  "#Waluta;", "PLN;", "", "#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;",
  ...rows, "", ";;;;;;#Saldo końcowe;10 000,00;",
].join("\r\n");

const ROWS = [
  `2026-11-09;2026-11-09;"PRZELEW ZEWNĘTRZNY PRZYCHODZĄCY";"Invoice 1/10/2026";"EXAMPLE CLIENT LTD  LONDON";'22 1140 2004 0000 3002 0135 0000';10 000,00;20 000,00;`,
  `2026-11-20;2026-11-20;"PRZELEW DO ZUS";"Skladki ZUS 2026-10";"ZUS";'${ZUS}';-1 926,76;18 073,24;`,
  `2026-11-20;2026-11-20;"PRZELEW PODATKOWY";"/TI/N${NIP}/OKR/26M10/SFP/PIT/TXT/PIT 26M10";"URZĄD SKARBOWY";'${US}';-512,00;17 561,24;`,
  `2026-11-25;2026-11-25;"PRZELEW PODATKOWY";"/TI/N${NIP}/OKR/26M10/SFP/JPK-V7M/";"URZĄD SKARBOWY";'${US}';-100,00;17 461,24;`,
  `2026-11-26;2026-11-26;"ZAKUP PRZY UŻYCIU KARTY";"KAWA";"";"";-12,50;17 448,74;`,
];

describe("mBank CSV", () => {
  test("Windows-1250 bytes decode; UTF-8 stays UTF-8", () => {
    expect(decode(new Uint8Array([0xb9, 0xea, 0x9c, 0xb3]))).toBe("ąęśł");
    expect(decode(new TextEncoder().encode("﻿żółw"))).toBe("żółw");
  });
  test("splitRow handles quotes and the trailing ;", () => {
    expect(splitRow(`a;"b;c";"d ""x""";`)).toEqual(["a", "b;c", 'd "x"']);
  });
  test("amounts: comma, spaces, currency", () => {
    expect(amountOf("-1 230,00")).toEqual({ amount: gr(-123000) });
    expect(amountOf("12,34 PLN")).toEqual({ amount: gr(1234), currency: "PLN" });
    expect(amountOf("1 000,5 USD")).toEqual({ amount: gr(100050), currency: "USD" });
  });
  test("parses preamble, rows, and skips the sums", () => {
    const st = parseMbankCsv(csv(ROWS));
    expect(st.account).toBe("11114020040000300201355387");
    expect(st.ops).toHaveLength(5);
    expect(st.ops[0]).toMatchObject({ date: "2026-11-09", amount: 1_000_000, currency: "PLN", party: "EXAMPLE CLIENT LTD LONDON", balance: 2000000 });
    expect(st.ops[1]!.account).toBe(ZUS);
    expect(st.ops[4]!.account).toBe("");
  });
  test("the retail layout (#Rachunek, #Kategoria, amount with PLN)", () => {
    const st = parseMbankCsv(["#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;", `2026-11-02;"BLIK";"eKonto";"Jedzenie";-5,00 PLN;`].join("\n"));
    expect(st.ops[0]).toMatchObject({ date: "2026-11-02", kind: "BLIK", amount: -500, currency: "PLN" });
  });
  test("no header row: a clear error", () => {
    expect(() => parseMbankCsv("a;b;c")).toThrow(/no mBank header/);
  });
  test("overlapping exports merge without twins", () => {
    const a = parseMbankCsv(csv(ROWS.slice(0, 3))).ops, b = parseMbankCsv(csv(ROWS.slice(1))).ops;
    const m1 = mergeOps([], a), m2 = mergeOps(m1.ops, b);
    expect(m2.added).toBe(2);
    expect(m2.ops).toHaveLength(5);
  });
});

describe("matching", () => {
  const dues = [
    { date: "2026-11-20", kind: "PIT-5", period: "2026-10", amount: gr(51200), what: "PIT", providerDone: true },
    { date: "2026-11-25", kind: "JPK_V7M", period: "2026-10", amount: gr(10000), what: "VAT" },
    { date: "2026-11-20", kind: "ZUS", period: "2026-11", amount: gr(192676), what: "ZUS" },
    { date: "2026-12-22", kind: "PIT-5", period: "2026-11", amount: gr(60000), what: "PIT" },
  ];
  const inv = (number: string, date: string, status: string) => ({ number, gross: gr(1_000_000), currency: "PLN", date, status });
  const invoices = [inv("1/10/2026", "2026-10-31", "sent"), inv("1/11/2026", "2026-11-25", "sent")];
  const ops = parseMbankCsv(csv(ROWS)).ops;

  test("tax title fields", () => {
    expect(taxTitle(`/TI/N${NIP}/OKR/26M10/SFP/PIT/`)).toEqual({ period: "2026-10", symbol: "PIT" });
    expect(taxTitle("/OKR/26R/SFP/PIT-36/")).toEqual({ period: "2026", symbol: "PIT-36" });
    expect(taxTitle("/TI/N1/OKR/27M01/SFP/PPE/")).toEqual({ period: "2027-01", symbol: "PPE" });
  });
  test("taxes, ZUS and the invoice match; open things show up", () => {
    expect(nrbValid(US)).toBe(true);
    const r = matchBank(ops, { taxAccount: US, zusAccount: ZUS, dues, invoices, today: "2026-12-08" });
    expect(r.paid.map((p) => p.due?.kind)).toEqual(["ZUS", "PIT-5", "JPK_V7M"]);
    expect(r.received[0]).toMatchObject({ invoice: { number: "1/10/2026" }, how: "number" });
    expect(r.warnings.join("\n")).toContain("invoice 1/10/2026: the bank shows it paid on 2026-11-09");
    expect(r.warnings.join("\n")).toContain("invoice 1/11/2026");
    expect(r.warnings.some((w) => w.includes("2026-12-22"))).toBe(false); // after the bank data ends
  });
  test("by amount: the provider's paid day wins over the oldest invoice", () => {
    const pay = [{ ...ops[0]!, title: "payment", date: "2026-12-05" }];
    const list = [inv("1/09/2026", "2026-09-30", "paid"), { ...inv("1/11/2026", "2026-11-30", "paid"), paidDate: "2026-12-04" }];
    const r = matchBank(pay, { taxAccount: US, dues: [], invoices: list, today: "2026-12-08" });
    expect(r.received[0]).toMatchObject({ invoice: { number: "1/11/2026" }, how: "amount" });
  });
  test("a wrong sum and a late payment warn", () => {
    const late = ops.map((o) => (o.title.includes("PIT/") ? { ...o, date: "2026-11-21", amount: gr(-50000) as Grosze } : o));
    const w = matchBank(late, { taxAccount: US, zusAccount: ZUS, dues, invoices, today: "2026-12-08" }).warnings.join("\n");
    expect(w).toContain("the books say 512.00");
    expect(w).toContain("late (due 2026-11-20)");
  });
  test("the report never shows a NIP", () => {
    const r = matchBank(ops, { taxAccount: US, zusAccount: ZUS, dues: [], invoices: [], today: "2026-12-08" });
    const text = formatReport(r);
    expect(text).not.toContain(NIP);
    expect(mask(`x ${NIP} y`)).toBe("x ******3218 y");
  });
  test("by amount: the nearest due of two; an unpaid invoice before the oldest; two months sum apart", () => {
    const zus = (date: string) => ({ date, kind: "ZUS", period: date.slice(0, 7), amount: gr(192676), what: "ZUS" });
    const pay = ops.filter((o) => o.account === ZUS || o.amount > 0).map((o) => ({ ...o, title: "x" }));
    const list = [inv("1/09/2026", "2026-09-30", "paid"), inv("1/10/2026", "2026-10-31", "sent")];
    const r = matchBank(pay, { taxAccount: US, zusAccount: ZUS, dues: [zus("2026-10-20"), zus("2026-11-20")], invoices: list, today: "2026-12-08" });
    expect(r.paid[0]!.due!.date).toBe("2026-11-20");
    expect(r.received[0]).toMatchObject({ invoice: { number: "1/10/2026" }, how: "amount" });
    expect(monthSums([{ ...ops[0]!, date: "2026-12-01" }, ops[0]!]).map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
  });
  test("PIT-36 for a year: paid by its period in the next year's spring", () => {
    const op = { ...ops[2]!, title: `/TI/N${NIP}/OKR/26R/SFP/PIT-36/`, date: "2027-04-20" };
    const due = { date: "2027-04-30", kind: "PIT-36", amount: gr(51200), what: "PIT-36" };
    expect(matchBank([op], { taxAccount: US, dues: [due], invoices: [], today: "2027-05-01" }).paid[0]!.due).toBe(due);
  });
  test("month sums", () => {
    expect(monthSums(ops)).toEqual([{ month: "2026-11", currency: "PLN", in: gr(1_000_000), out: gr(255126), n: 5 }]);
  });
});
