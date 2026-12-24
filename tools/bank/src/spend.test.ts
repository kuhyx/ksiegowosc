// Where the money goes: groups, payees, repeats and ideas, on made-up lines (no real names, sums or accounts).
import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import type { BankOp } from "./mbank";
import { type Line, classify, payee, person } from "./classify";
import { capNotes, capRows, findLines, formatCaps } from "./caps";
import { fmt, formatSpend, spend } from "./spend";

let n = 0;
const op = (date: string, zl: number, title: string, party = ""): BankOp =>
  ({ id: `t${n++}`, date, kind: zl < 0 ? "PRZELEW WYCHODZĄCY" : "PRZELEW PRZYCHODZĄCY", title, party, account: "", amount: gr(Math.round(zl * 100)), currency: "PLN" });
const card = (date: string, zl: number, shop: string) => op(date, zl, `${shop} ZAKUP PRZY UŻYCIU KARTY`);
const months = (from: number, to: number, day: string) => Array.from({ length: to - from + 1 }, (_, i) => `2026-${String(from + i).padStart(2, "0")}-${day}`);

test("payee and person: the merchant before the bank's words, the other side, the title; a person's name only", () => {
  expect(payee(op("2026-01-01", -1, "WWW.SHOP Z123 K.2 ZAKUP PRZY UŻYCIU KARTY"))).toBe("SHOP");
  expect(payee(op("2026-01-01", -1, "Polisa nr AB/1 SKŁADKA UBEZPIECZENIOWA"))).toBe("POLISA NR AB/1");
  expect(payee(op("2026-01-01", -1, "rent", "Firma Testowa Sp. z o.o., ul. Prosta 1"))).toBe("FIRMA TESTOWA");
  expect(payee(op("2026-01-01", -1, "*123"))).toBe("?");
  expect(person("Jan Kowalski ul. Lipowa 1")).toBe("JAN KOWALSKI");
  expect(person("Anna Maria Nowak 12")).toBe("ANNA MARIA NOWAK");
  expect(person("Urząd Dzielnicy Test")).toBe("");
  expect(person("ACME")).toBe("");
});

test("classify: savings, own, tax by due and by name, people, the rules, and what is left", () => {
  const due = { date: "2026-03-20", amount: gr(123_400) };
  const ls = classify([
    op("2026-03-01", -0.5, "SHOP ZAKUP PRZY UŻYCIU KARTY KWOTA 9,50 PRZELEW NA TWOJE CELE"),
    op("2026-03-01", -100, "Przelew", "Jan Testowy ul. Prosta 1"),
    card("2026-03-01", -500, "REVOLUT**1234*"),
    card("2026-03-18", -1234, "PAY.PROVIDER.PL"),
    op("2026-03-18", -100, "ZUS za luty", "Zaklad Ubezpieczen Spolecznych"),
    op("2026-03-02", -20, "za pizze BLIK P2P-WYCHODZĄCY", "Anna Nowak"),
    op("2026-03-02", 20, "Przelew BLIK na telefon BLIK P2P-PRZYCHODZĄCY"),
    card("2026-03-03", -12, "KIOSK Z1234 K.1"), card("2026-03-03", -30, "CATERING TEST"), card("2026-03-03", -45, "RESTAURACJA TEST"),
    op("2026-03-04", -300, "Przelew", "Ewa Test"), op("2026-03-04", 5000, "invoice 1", "ACME SP. Z O.O."), op("2026-03-04", -9, "XYZ LTD 99"),
  ], ["Jan Testowy", ""], [due]);
  expect(ls.map((l) => [l.group, l.payee])).toEqual([
    ["savings", "SHOP"], ["own", "JAN TESTOWY"], ["own", "REVOLUT"], ["tax", "PAY.PROVIDER.PL"], ["tax", "ZAKLAD UBEZPIECZEN SPOLECZNYCH"],
    ["people", "ANNA NOWAK"], ["people", "BLIK P2P"], ["convenience", "KIOSK"], ["delivery", "CATERING TEST"], ["eating out", "RESTAURACJA TEST"],
    ["people", "EWA TEST"], ["income", "ACME"], ["other", "XYZ LTD"],
  ]);
});

const year = (): BankOp[] => [
  ...months(1, 12, "05").map((d) => op(d, -1500, "KREDYT RATA")),
  ...months(1, 12, "10").flatMap((d, i) => [card(d, i < 6 ? -30 : -40, "TELECOM A"), card(d, -70, "TELECOM A")]),
  ...months(1, 12, "01").map((d) => card(d, -300, "BIURO RACHUNKOWE TEST")),
  ...["AA", "BB", "CC"].flatMap((p) => months(1, 12, "20").map((d) => op(d, -20, `Polisa nr ${p}/1 SKŁADKA UBEZPIECZENIOWA`))),
  op("2026-03-31", -10, "OPŁATA ZA KONTO"),
  card("2026-09-02", -45, "SUBSKRYPCJA A"), card("2026-09-03", -45, "SUBSKRYPCJA A"),
  card("2026-06-01", -150, "CATERING TEST"), ...months(1, 12, "15").flatMap((d) => [card(d, -10, "KIOSK Z1 K.1"), card(d, -11, "KIOSK Z2 K.1"), card(d, -12, "KIOSK Z3 K.1")]),
  ...months(1, 4, "08").map((d) => card(d, -25, "KAWIARNIA TEST")),
  card("2026-05-01", -300, "ALLEGRO.PL"), op("2026-05-09", 300, "ALLEGRO.PL POS ZWROT TOWARU"),
  card("2026-08-01", -600, "REVOLUT**1*"), op("2026-12-28", 100, "BLIK P2P-PRZYCHODZĄCY", "Ola Test"), op("2026-12-28", 10000, "invoice", "EXAMPLE CLIENT LTD"),
  op("2026-12-28", -1, "ZAKUP PRZY UŻYCIU KARTY KWOTA 1,00 PRZELEW NA TWOJE CELE"), op("2026-12-28", -500, "ZUS", "ZUS"),
];

test("spend: groups, repeats with a rise and a stop, and the ideas, on skala", () => {
  const s = spend({ lines: classify(year(), [], []), months: 12, form: "skala", costs: months(1, 12, "01").map((date) => ({ seller: "Biuro Rachunkowe Test", date })) });
  expect([s.from, s.to, s.months]).toEqual(["2026-01-01", "2026-12-28", 11.9]);
  expect(s.groups[0]).toEqual({ group: "housing", out: gr(1_800_000), n: 12 });
  expect(s.groups.find((g) => g.group === "shopping")).toBeUndefined(); // the refund cancels the buy
  expect(s.totals).toEqual({ spent: expect.any(Number), income: gr(1_000_000), saved: gr(100), tax: gr(50_000), own: gr(60_000), fromPeople: gr(10_000) });
  const r = Object.fromEntries(s.repeats.map((x) => [x.payee, x]));
  expect(r["TELECOM A"]).toMatchObject({ now: gr(11_000), amounts: [gr(4_000), gr(7_000)], rise: { from: gr(10_000), since: "2026-01-10" }, stopped: false });
  expect(r["KAWIARNIA TEST"]).toMatchObject({ stopped: true, group: "eating out" });
  expect(r.KIOSK).toBeUndefined();
  expect(s.repeats.at(-1)!.payee).toBe("KAWIARNIA TEST");
  const text = s.ideas.map((i) => i.text).join("\n");
  for (const w of ["BIURO RACHUNKOWE TEST keeps the books for 300", "TELECOM A went up from 100 to 110", "TELECOM A bills 2 times a month (40 + 70)", "TELECOM A: 1 271 a year paid with no firm cost booked",
    "SUBSKRYPCJA A took 45 twice", "bank fees: 10 a year", "3 insurance policies, 726 a year", "the mortgage costs 1 500 a month", "delivery and catering: 151 a year, 1 payments of 150",
    "corner shops", "eating out", "605 a year went to Revolut"]) expect(text).toContain(w);
  expect(text).not.toContain("BIURO RACHUNKOWE TEST: ");
  expect(s.ideas[0]!.text).toStartWith("BIURO");
  const out = formatSpend(s, 2);
  expect(out).toStartWith("Spending 2026-01-01 .. 2026-12-28 (11.9 months, 2 accounts)");
  expect(out).toContain("  TELECOM A                     110.00      1 320  phone  (40.00 + 70.00)");
  expect(out).toContain("(stopped? last 2026-04-08)");
});

test("spend: liniowy gives about 24%, ryczałt books no costs; no lines, a short window", () => {
  const lines = classify(year(), [], []);
  expect(spend({ lines, months: 12, form: "liniowy", costs: [] }).ideas.map((i) => i.text).join()).toContain("about 24%");
  expect(spend({ lines, months: 12, form: "ryczalt12", costs: [] }).ideas.map((i) => i.text).join()).not.toContain("no firm cost");
  expect(spend({ lines, months: 1, form: "", costs: [] }).months).toBe(1);
  const none = spend({ lines: [], months: 12, form: "", costs: [] });
  expect(none.months).toBe(0);
  expect(formatSpend(none, 1)).toStartWith("Spending  ..  (0 months, 1 account)");
  expect(fmt(123_456_789)).toBe("1 234 568");
});

test("findLines: the lines that hold the words, and their sum", () => {
  const ls: Line[] = classify([card("2026-01-01", -12.5, "SKLEP ŁĄKA Z1 K.1"), card("2026-01-02", -10, "ALLEGRO.PL")], [], []);
  expect(findLines(ls, "łąka")).toBe("2026-01-01      -12.50  groceries     SKLEP LAKA               SKLEP ŁĄKA Z1 K.1 ZAKUP PRZY UŻYCIU KARTY\n1 lines, -12.50 zł");
});

test("caps: this month's lines that name the words, refunds off, savings not; the note at 80%, over, a fast pace, stale lines", () => {
  const ls: Line[] = classify([card("2026-11-30", -100, "SKLEP ŁĄKA Z1 K.1"), card("2026-12-02", -200, "SKLEP ŁĄKA Z1 K.1"), card("2026-12-08", -220, "SKLEP ŁĄKA Z2 K.1"),
    op("2026-12-08", 20, "SKLEP ŁĄKA Z2 K.1 POS ZWROT TOWARU"), op("2026-12-08", -20, "SKLEP ŁĄKA Z2 ZAKUP PRZY UŻYCIU KARTY KWOTA 9,50 PRZELEW NA TWOJE CELE")], [], []);
  const rows = capRows(ls, { "łąka": 500, allegro: 100 }, "2026-12-10");
  expect(rows).toEqual([{ words: "łąka", limit: gr(50_000), spent: gr(40_000), n: 2, pace: gr(124_000) }, { words: "allegro", limit: gr(10_000), spent: gr(0), n: 0, pace: gr(0) }]);
  expect(capNotes(rows, "2026-12-08", "2026-12-10")).toEqual(["limit łąka: 400 of 500 zł this month (2 payments); at this pace 1 240 by the month's end"]);
  expect(capNotes(capRows(ls, { laka: 300 }, "2026-12-10"), "2026-12-08", "2026-12-10")).toEqual(["limit laka: 400 zł this month, 100 over the 300 limit (2 payments)"]);
  expect(capNotes(capRows(ls, { laka: 600 }, "2026-12-10"), "2026-12-08", "2026-12-10")).toEqual(["limit laka: 400 of 600 zł this month (2 payments); at this pace 1 240 by the month's end"]);
  expect(capNotes(capRows(ls, { laka: 600 }, "2026-12-06"), "2026-12-06", "2026-12-06")).toEqual([]);
  expect(capNotes(rows, "2026-12-01", "2026-12-10")[0]).toBe("limits: the bank lines end 2026-12-01, so łąka, allegro can't be watched; run: ksiegowosc bank link BANK personal");
  expect(capNotes([], "", "2026-12-10")).toEqual([]);
  expect(formatCaps(rows, "2026-12-10")).toContain("  łąka                              400    500         2         1 240");
  expect(formatCaps([], "2026-12-10")).toStartWith("no limits yet");
});
