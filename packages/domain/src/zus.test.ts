// Cases from docs/legal/zus-zdrowotna.md on made-up books (10,000 zł a month); gate-cli.ts checks your own against the provider's.
import { expect, test } from "bun:test";
import { gr } from "./money";
import { pit5Months } from "./pit";
import { healthMinimum, healthYearParts, healthYearSettlement, socialZus, withSocialPaid, zusMonths, zusScheme } from "./zus";

const START = "2026-02-02";

test("ulga na start runs February-August 2026, then 24 months of preferential ZUS", () => {
  expect(zusScheme("2026-02", START)).toBe("ulgaNaStart");
  expect(zusScheme("2026-08", START)).toBe("ulgaNaStart");
  expect(zusScheme("2026-09", START)).toBe("preferential");
  expect(zusScheme("2028-08", START)).toBe("preferential");
  expect(zusScheme("2028-09", START)).toBe("full");
  // A start on day 1 makes that month the first of the six.
  expect(zusScheme("2026-07", "2026-02-01")).toBe("ulgaNaStart");
  expect(zusScheme("2026-08", "2026-02-01")).toBe("preferential");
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
  expect(healthMinimum("2026-04")).toBe(gr(43254));
  expect(healthMinimum("2027-01")).toBe(gr(43254));
  expect(healthMinimum("2027-02")).toBe(gr(44550));
});

const income = gr(1_000_000);
const kpir = [
  { period: "2026-02", income, costs: gr(0) },
  { period: "2026-03", income, costs: gr(10000) },
  { period: "2026-04", income, costs: gr(20000) },
  { period: "2026-05", income, costs: gr(10000) },
  { period: "2026-06", income, costs: gr(10000) },
  { period: "2026-07", income, costs: gr(10000) },
  // From August on: a forecast with the same gain as July.
  { period: "2026-08", income, costs: gr(10000) },
  { period: "2026-09", income, costs: gr(10000) },
  { period: "2026-10", income, costs: gr(10000) },
  { period: "2026-11", income, costs: gr(10000) },
];

test("ZUS months February - November 2026", () => {
  const z = zusMonths(kpir, { firmStart: START, sickness: false });
  expect(z.map((m) => m.health)).toEqual(
    [43254, 90000, 89100, 88200, 89100, 89100, 89100, 89100, 89100, 85312].map(gr),
  );
  expect(z.map((m) => m.social)).toEqual([0, 0, 0, 0, 0, 0, 0, 42086, 42086, 42086].map(gr));
  expect(z.map((m) => m.due)).toEqual([
    "2026-03-20", "2026-04-20", "2026-05-20", "2026-06-22", "2026-07-20", "2026-08-20",
    "2026-09-21", "2026-10-20", "2026-11-20", "2026-12-21",
  ]);
  // November: October's gain 9,900.00 zł less the September social ZUS paid in October.
  expect(z[9]!.healthBase).toBe(gr(990000 - 42086));
  expect(z[0]!.healthBase).toBeNull();
  expect(z[7]!.total).toBe(gr(42086 + 89100));
  expect(() => zusMonths([kpir[0]!, kpir[2]!], { firmStart: START, sickness: false })).toThrow(/gap/);
});

test("social ZUS cuts the PIT gain in the month we pay it", () => {
  const k27 = kpir.slice(7);
  const z = zusMonths(kpir, { firmStart: START, sickness: false });
  const r = pit5Months(withSocialPaid(k27, z), false);
  expect(r.map((m) => m.gainSoFar)).toEqual([990000, 990000 * 2 - 42086, 990000 * 3 - 2 * 42086].map(gr));
  expect(r.map((m) => m.toPay / 100)).toEqual([1188, 1137, 1138]);
});

test("yearly health settlement: ZUS owes us the first month's 432.54 zł", () => {
  const z = zusMonths(kpir.slice(0, 8), { firmStart: START, sickness: false });
  const yearGain = gr(kpir.slice(0, 7).reduce((s, m) => s + m.income - m.costs, 0));
  expect(yearGain).toBe(gr(6930000));
  const r = healthYearSettlement(yearGain, z.map((m) => m.health), z.map((m) => healthMinimum(m.period)));
  expect(r).toBe(gr(-43254));
});

test("block XII parts: skala takes 9% of the gain; a low gain takes the floor; liniowy 4.9% but 9% of the floor at least", () => {
  const z = zusMonths(kpir.slice(0, 8), { firmStart: START, sickness: false });
  const ms = z.map((m) => m.period), paid = z.map((m) => m.health);
  const sk = healthYearParts("skala", gr(6930000), ms, paid);
  expect(sk).toEqual({ income: gr(6930000), base: gr(6930000), due: gr(623700), monthly: gr(666954) });
  expect(sk.due - sk.monthly).toBe(-43254); // same as healthYearSettlement
  // 8 months x 4806 zł = 38448 zł floor (ZUS guide example 70: the floor wins over a lower gain).
  expect(healthYearParts("skala", gr(-500), ms, paid)).toMatchObject({ income: 0, base: gr(3844800), due: gr(346032) });
  // Example 71 in 2026 terms: 5 months, gain 21000 zł: 4.9% = 1029 zł < 9% of 5 x 4806 zł = 2162.70 zł.
  const five = ms.slice(0, 5);
  expect(healthYearParts("liniowy", gr(2_100_000), five, [])).toMatchObject({ base: gr(2_403_000), due: gr(216_270) });
  expect(healthYearParts("liniowy", gr(3_000_000), five, [])).toMatchObject({ base: gr(2_403_000), due: gr(216_270) });
  expect(healthYearParts("liniowy", gr(20_000_000), five, [])).toMatchObject({ base: gr(20_000_000), due: gr(980_000) });
});
