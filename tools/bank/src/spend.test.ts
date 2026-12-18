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
  expect(payee(op("2026-01-01", -1, "Polisa nr AB/1 SKŁADKA UB.NIE"))).toBe("POLISA NR AB/1");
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
    card("2026-03-03", -12, "ZABKA Z1234 K.1"), card("2026-03-03", -30, "UBER *EATS"), card("2026-03-03", -45, "RESTAURACJA TEST"),
    op("2026-03-04", -300, "Przelew", "Ewa Test"), op("2026-03-04", 5000, "invoice 1", "ACME SP. Z O.O."), op("2026-03-04", -9, "XYZ CORP 99"),
  ], ["Jan Testowy", ""], [due]);
  expect(ls.map((l) => [l.group, l.payee])).toEqual([
    ["savings", "SHOP"], ["own", "JAN TESTOWY"], ["own", "REVOLUT"], ["tax", "PAY.PROVIDER.PL"], ["tax", "ZAKLAD UBEZPIECZEN SPOLECZNYCH"],
    ["people", "ANNA NOWAK"], ["people", "BLIK P2P"], ["convenience", "ZABKA"], ["delivery", "UBER EATS"], ["eating out", "RESTAURACJA TEST"],
    ["people", "EWA TEST"], ["income", "ACME"], ["other", "XYZ CORP"],
  ]);
});

const year = (): BankOp[] => [
  ...months(1, 12, "05").map((d) => op(d, -2000, "UG 1/2023 KREDYT - SPŁATA")),
  ...months(1, 12, "10").flatMap((d, i) => [card(d, i < 6 ? -50 : -60, "ORANGE.PL"), card(d, -100, "ORANGE.PL")]),
  ...months(1, 12, "01").map((d) => card(d, -400, "PLATNOSCI.INFAKT.PL")),
  ...["AA", "BB", "CC"].flatMap((p) => months(1, 12, "20").map((d) => op(d, -30, `Polisa nr ${p}/1 SKŁADKA UB.NIE`))),
  op("2026-07-03", -49.5, "OPŁATA ZA mKONTO OPŁATA ZA MKONTO"),
  card("2026-11-02", -60, "SPOTIFY"), card("2026-11-03", -60, "SPOTIFY"),
  card("2026-06-01", -200, "JUSH.PL"), ...months(1, 12, "15").flatMap((d) => [card(d, -10, "ZABKA Z1 K.1"), card(d, -11, "ZABKA Z2 K.1"), card(d, -12, "ZABKA Z3 K.1")]),
  ...months(1, 4, "08").map((d) => card(d, -25, "KAWIARNIA TEST")),
  card("2026-05-01", -300, "ALLEGRO.PL"), op("2026-05-09", 300, "ALLEGRO.PL POS ZWROT TOWARU"),
  card("2026-08-01", -900, "REVOLUT**1*"), op("2026-12-28", 100, "BLIK P2P-PRZYCHODZĄCY", "Ola Test"), op("2026-12-28", 9000, "invoice", "ACME INC"),
  op("2026-12-28", -1, "ZAKUP PRZY UŻYCIU KARTY KWOTA 1,00 PRZELEW NA TWOJE CELE"), op("2026-12-28", -500, "ZUS", "ZUS"),
];

test("spend: groups, repeats with a rise and a stop, and the ideas, on skala", () => {
  const s = spend({ lines: classify(year(), [], []), months: 12, form: "skala", costs: months(1, 12, "01").map((date) => ({ seller: "INFAKT Sp. z o.o.", date })) });
  expect([s.from, s.to, s.months]).toEqual(["2026-01-01", "2026-12-28", 11.9]);
  expect(s.groups[0]).toEqual({ group: "housing", out: gr(2_400_000), n: 12 });
  expect(s.groups.find((g) => g.group === "shopping")).toBeUndefined(); // the refund cancels the buy
  expect(s.totals).toEqual({ spent: expect.any(Number), income: gr(900_000), saved: gr(100), tax: gr(50_000), own: gr(90_000), fromPeople: gr(10_000) });
  const r = Object.fromEntries(s.repeats.map((x) => [x.payee, x]));
  expect(r.ORANGE).toMatchObject({ now: gr(16_000), amounts: [gr(6_000), gr(10_000)], rise: { from: gr(15_000), since: "2026-01-10" }, stopped: false });
  expect(r["KAWIARNIA TEST"]).toMatchObject({ stopped: true, group: "eating out" });
  expect(r.ZABKA).toBeUndefined();
  expect(s.repeats.at(-1)!.payee).toBe("KAWIARNIA TEST");
  const text = s.ideas.map((i) => i.text).join("\n");
  for (const w of ["INFAKT keeps the books for 400", "ORANGE went up from 150 to 160", "ORANGE bills 2 times a month (60 + 100)", "ORANGE: 1 876 a year paid with no firm cost booked",
    "SPOTIFY took 60 twice", "bank fees: 50 a year", "3 insurance policies, 1 089 a year", "the mortgage costs 2 000 a month", "delivery and catering: 202 a year, 1 payments of 200",
    "corner shops", "eating out", "908 a year went to Revolut or Wise"]) expect(text).toContain(w);
  expect(text).not.toContain("INFAKT: ");
  expect(s.ideas[0]!.text).toStartWith("INFAKT");
  const out = formatSpend(s, 2);
  expect(out).toStartWith("Spending 2026-01-01 .. 2026-12-28 (11.9 months, 2 accounts)");
  expect(out).toContain("  ORANGE                        160.00      1 920  phone  (60.00 + 100.00)");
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
  const ls: Line[] = classify([card("2026-01-01", -12.5, "ZABKA Z1 K.1"), card("2026-01-02", -10, "ALLEGRO.PL")], [], []);
  expect(findLines(ls, "żabka")).toBe("2026-01-01      -12.50  convenience   ZABKA                    ZABKA Z1 K.1 ZAKUP PRZY UŻYCIU KARTY\n1 lines, -12.50 zł");
});

test("caps: this month's lines that name the words, refunds off, savings not; the note at 80%, over, a fast pace, stale lines", () => {
  const ls: Line[] = classify([card("2026-11-30", -50, "ZABKA Z1 K.1"), card("2026-12-02", -100, "ZABKA Z1 K.1"), card("2026-12-08", -110, "ZABKA Z2 K.1"),
    op("2026-12-08", 10, "ZABKA Z2 K.1 POS ZWROT TOWARU"), op("2026-12-08", -10, "ZABKA Z2 ZAKUP PRZY UŻYCIU KARTY KWOTA 9,50 PRZELEW NA TWOJE CELE")], [], []);
  const rows = capRows(ls, { "żabka": 250, allegro: 100 }, "2026-12-10");
  expect(rows).toEqual([{ words: "żabka", limit: gr(25_000), spent: gr(20_000), n: 2, pace: gr(62_000) }, { words: "allegro", limit: gr(10_000), spent: gr(0), n: 0, pace: gr(0) }]);
  expect(capNotes(rows, "2026-12-08", "2026-12-10")).toEqual(["limit żabka: 200 of 250 zł this month (2 payments); at this pace 620 by the month's end"]);
  expect(capNotes(capRows(ls, { zabka: 150 }, "2026-12-10"), "2026-12-08", "2026-12-10")).toEqual(["limit zabka: 200 zł this month, 50 over the 150 limit (2 payments)"]);
  expect(capNotes(capRows(ls, { zabka: 300 }, "2026-12-10"), "2026-12-08", "2026-12-10")).toEqual(["limit zabka: 200 of 300 zł this month (2 payments); at this pace 620 by the month's end"]);
  expect(capNotes(capRows(ls, { zabka: 300 }, "2026-12-06"), "2026-12-06", "2026-12-06")).toEqual([]);
  expect(capNotes(rows, "2026-12-01", "2026-12-10")[0]).toBe("limits: the bank lines end 2026-12-01, so żabka, allegro can't be watched; run: ksiegowosc bank link mBank personal");
  expect(capNotes([], "", "2026-12-10")).toEqual([]);
  expect(formatCaps(rows, "2026-12-10")).toContain("  żabka                             200    250         2           620");
  expect(formatCaps([], "2026-12-10")).toStartWith("no limits yet");
});
