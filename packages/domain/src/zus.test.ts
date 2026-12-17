// Cases from docs/legal/zus-zdrowotna.md on made-up books (10,000 zł a month); gate-cli.ts checks the real ones against the provider.
import { expect, test } from "bun:test";
import { gr } from "./money";
import { pit5Months } from "./pit";
import { healthMinimum, healthYearParts, healthYearSettlement, socialZus, withSocialPaid, zusMonths, zusScheme } from "./zus";

const START = "2026-06-08";

test("ulga na start runs June-December 2026, then 24 months of preferential ZUS", () => {
  expect(zusScheme("2026-06", START)).toBe("ulgaNaStart");
  expect(zusScheme("2026-12", START)).toBe("ulgaNaStart");
  expect(zusScheme("2027-01", START)).toBe("preferential");
  expect(zusScheme("2028-12", START)).toBe("preferential");
  expect(zusScheme("2029-01", START)).toBe("full");
  // A start on day 1 makes that month the first of the six.
  expect(zusScheme("2026-11", "2026-06-01")).toBe("ulgaNaStart");
  expect(zusScheme("2026-12", "2026-06-01")).toBe("preferential");
});

test("preferential ZUS 2027: 433.47 zł, or 469.85 zł with sickness cover, no Fundusz Pracy", () => {
  expect(socialZus("2027-01", "preferential", false)).toEqual({
    base: gr(148500), pension: gr(28987), disability: gr(11880), accident: gr(2480),
    sickness: gr(0), labourFund: gr(0), social: gr(43347),
  });
  expect(socialZus("2027-01", "preferential", true).social).toBe(gr(46985));
  expect(socialZus("2026-08", "ulgaNaStart", false).social).toBe(gr(0));
  expect(() => socialZus("2029-01", "full", false)).toThrow(/ZUS_YEARS/);
});

test("health floor follows the ZUS year (February-January)", () => {
  expect(healthMinimum("2026-06")).toBe(gr(43254));
  expect(healthMinimum("2027-01")).toBe(gr(43254));
  expect(healthMinimum("2027-02")).toBe(gr(44550));
});

const income = gr(1_000_000);
const kpir = [
  { period: "2026-06", income, costs: gr(0) },
  { period: "2026-07", income, costs: gr(26000) },
  { period: "2026-08", income, costs: gr(68010) },
  { period: "2026-09", income, costs: gr(25000) },
  { period: "2026-10", income, costs: gr(25000) },
  { period: "2026-11", income, costs: gr(25000) },
  // December onward: a forecast with the same gain as November.
  { period: "2026-12", income, costs: gr(25000) },
  { period: "2027-01", income, costs: gr(25000) },
  { period: "2027-02", income, costs: gr(25000) },
  { period: "2027-03", income, costs: gr(25000) },
];

test("ZUS months June 2026 - March 2027", () => {
  const z = zusMonths(kpir, { firmStart: START, sickness: false });
  expect(z.map((m) => m.health)).toEqual(
    [43254, 90000, 87660, 83879, 87750, 87750, 87750, 87750, 87750, 83849].map(gr),
  );
  expect(z.map((m) => m.social)).toEqual([0, 0, 0, 0, 0, 0, 0, 43347, 43347, 43347].map(gr));
  expect(z.map((m) => m.due)).toEqual([
    "2026-07-20", "2026-08-20", "2026-09-21", "2026-10-20", "2026-11-20", "2026-12-21",
    "2027-01-20", "2027-02-22", "2027-03-22", "2027-04-20",
  ]);
  // March: February's gain 9,750.00 zł less the January social ZUS paid in February.
  expect(z[9]!.healthBase).toBe(gr(975000 - 43347));
  expect(z[0]!.healthBase).toBeNull();
  expect(z[7]!.total).toBe(gr(43347 + 87750));
  expect(() => zusMonths([kpir[0]!, kpir[2]!], { firmStart: START, sickness: false })).toThrow(/gap/);
});

test("social ZUS cuts the PIT gain in the month we pay it", () => {
  const k27 = kpir.slice(7);
  const z = zusMonths(kpir, { firmStart: START, sickness: false });
  const r = pit5Months(withSocialPaid(k27, z), false);
  expect(r.map((m) => m.gainSoFar)).toEqual([975000, 975000 * 2 - 43347, 975000 * 3 - 2 * 43347].map(gr));
  expect(r.map((m) => m.toPay / 100)).toEqual([1170, 1118, 1118]);
});

test("yearly health settlement: ZUS owes us June's 432.54 zł", () => {
  const z = zusMonths(kpir.slice(0, 8), { firmStart: START, sickness: false });
  const yearGain = gr(kpir.slice(0, 7).reduce((s, m) => s + m.income - m.costs, 0));
  expect(yearGain).toBe(gr(6805990));
  const r = healthYearSettlement(yearGain, z.map((m) => m.health), z.map((m) => healthMinimum(m.period)));
  expect(r).toBe(gr(-43254));
});

test("block XII parts: skala takes 9% of the gain; a low gain takes the floor; liniowy 4.9% but 9% of the floor at least", () => {
  const z = zusMonths(kpir.slice(0, 8), { firmStart: START, sickness: false });
  const ms = z.map((m) => m.period), paid = z.map((m) => m.health);
  const sk = healthYearParts("skala", gr(6805990), ms, paid);
  expect(sk).toEqual({ income: gr(6805990), base: gr(6805990), due: gr(612539), monthly: gr(655793) });
  expect(sk.due - sk.monthly).toBe(-43254); // same as healthYearSettlement
  // 8 months x 4806 zł = 38448 zł floor (ZUS guide example 70: the floor wins over a lower gain).
  expect(healthYearParts("skala", gr(-500), ms, paid)).toMatchObject({ income: 0, base: gr(3844800), due: gr(346032) });
  // Example 71 in 2026 terms: 5 months, gain 21000 zł: 4.9% = 1029 zł < 9% of 5 x 4806 zł = 2162.70 zł.
  const five = ms.slice(0, 5);
  expect(healthYearParts("liniowy", gr(2_100_000), five, [])).toMatchObject({ base: gr(2_403_000), due: gr(216_270) });
  expect(healthYearParts("liniowy", gr(3_000_000), five, [])).toMatchObject({ base: gr(2_403_000), due: gr(216_270) });
  expect(healthYearParts("liniowy", gr(20_000_000), five, [])).toMatchObject({ base: gr(20_000_000), due: gr(980_000) });
});
