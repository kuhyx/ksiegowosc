// pit-income: made-up returns (the ZUS test-set PESEL, made-up sums), shaped as the MF schema 13898 (PIT-37 (31)).
import { describe, expect, test } from "bun:test";
import { fromPdfText, fromXml, neededYear, plainAmount, withPitIncome } from "./pit-income";

const ME = "18111193241", SPOUSE = "02070803628";
const pit37 = (o: { cel?: string; p?: Record<number, string>; spouse?: boolean } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<Deklaracja xmlns="http://crd.gov.pl/wzor/2025/10/03/13898/" xmlns:etd="x">
<Naglowek><KodFormularza kodSystemowy="PIT-37 (31)" wersjaSchemy="1-0E">PIT-37</KodFormularza><WariantFormularza>31</WariantFormularza>
<CelZlozenia poz="P_7">${o.cel ?? "1"}</CelZlozenia><Rok>2025</Rok><KodUrzedu>0202</KodUrzedu></Naglowek>
<Podmiot1 rola="Podatnik"><OsobaFizyczna><etd:PESEL>${o.spouse ? SPOUSE : ME}</etd:PESEL></OsobaFizyczna></Podmiot1>
<Podmiot2 rola="Małżonek"><OsobaFizyczna><etd:PESEL>${o.spouse ? ME : SPOUSE}</etd:PESEL></OsobaFizyczna></Podmiot2>
<PozycjeSzczegolowe>${Object.entries(o.p ?? {}).map(([k, v]) => `<P_${k}>${v}</P_${k}>`).join("")}</PozycjeSzczegolowe>
</Deklaracja>`;

describe("fromXml", () => {
  test("your own RAZEM przychód, box 85", () => {
    expect(fromXml(pit37({ p: { 85: "123456.78", 122: "50000.00" } }), ME))
      .toEqual({ form: "PIT-37 (31)", year: 2025, korekta: false, spouse: false, box: 85, amount: "123456.78" });
  });

  test("as the spouse on a joint return: box 122, never the sum of both", () => {
    const r = fromXml(pit37({ spouse: true, p: { 85: "50000.00", 122: "123456.78" } }), ME);
    expect([r.spouse, r.box, r.amount]).toEqual([true, 122, "123456.78"]);
  });

  test("all income tax-free (ulga dla młodych): the relief's RAZEM, box 50", () => {
    expect(fromXml(pit37({ p: { 50: "85528", 85: "0.00" } }), ME).amount).toBe("85528.00");
  });

  test("a korekta says so; a form we have no map for is refused", () => {
    expect(fromXml(pit37({ cel: "2", p: { 85: "1" } }), ME).korekta).toBe(true);
    expect(() => fromXml(pit37().replace("PIT-37 (31)", "PIT-37 (40)"))).toThrow(/by hand/);
    expect(() => fromXml("<JPK><Rok>2025</Rok></JPK>")).toThrow(/not a PIT/);
  });
});

test("fromPdfText: the sum under box 85, before box 86", () => {
  const text = [
    "PIT-37                Zeznanie o wysokości osiągniętego dochodu (poniesionej straty)",
    "                              za rok podatkowy          5. Rok",
    "                                                        2025",
    "6. RAZEM                  85.                     86.                    87.",
    "                          123 456,78              3 000,00               120 456,78",
    "PIT-37(31)   1/5",
  ].join("\n");
  expect(fromPdfText(text)).toMatchObject({ form: "PIT-37 (31)", year: 2025, box: 85, amount: "123456.78" });
  expect(fromPdfText(text.replace("123 456,78", "          "))).toBeUndefined();
});

test("fromPdfText: the e-US PDF (zł and gr apart, a line of text between), a korekta by its Składasz: line", () => {
  const sp = (n: number) => " ".repeat(n);
  const text = [
    "PIT-37 (31)",
    `${sp(40)}za rok podatkowy${sp(40)}Rok   2025`,
    `Składasz:${sp(60)}Rodzaj korekty:`,
    "",
    "   1. zeznanie",
    `6. RAZEM${sp(40)}85.${sp(20)}86.${sp(20)}87.`,
    "Wpisz sumę kwot z wierszy od 1 do 5.",
    `${sp(54)}30000 zł‚ 00 gr${sp(8)}3000 zł‚ 00 gr${sp(6)}27000 zł‚ 00 gr`,
  ].join("\n");
  expect(fromPdfText(text)).toMatchObject({ form: "PIT-37 (31)", year: 2025, box: 85, amount: "30000.00", korekta: false });
  expect(fromPdfText(text.replace("1. zeznanie", "2. korekta zeznania"))?.korekta).toBe(true);
});

test("plainAmount, withPitIncome keeps the other keys, neededYear", () => {
  expect(plainAmount("12 345,6")).toBe("12345.60");
  expect(plainAmount("abc")).toBeUndefined();
  const out = JSON.parse(withPitIncome(JSON.stringify({ pesel: "x", pitIncome: { 2024: "1.00" } }), 2025, "0"));
  expect(out).toEqual({ pesel: "x", pitIncome: { 2024: "1.00", 2025: "0.00" } });
  expect(() => withPitIncome("", 2025, "lots")).toThrow(/not a sum/);
  expect(neededYear("2026-12-09")).toBe(2025); // the 2026 books go out in 2027, signed with 2025
  expect(neededYear("2027-04-30")).toBe(2025);
  expect(neededYear("2027-05-01")).toBe(2026);
});

test("fromPdfText: a form with no box map (PIT-38) reads as nothing", () => {
  expect(fromPdfText("PIT-38 (17)\nza rok podatkowy 2025\n 20. RAZEM 1 000,00")).toBeUndefined();
});
