// Made-up books (10,000 zł a month); gate-cli.ts checks the real PIT-5 and health against the provider's.
import { expect, test } from "bun:test";
import { gr } from "./money";
import { healthOnSkala, pit5Months, skalaTax } from "./pit";

const income = gr(1_000_000);
const months = [
  { period: "2026-06", income, costs: gr(0) },
  { period: "2026-07", income, costs: gr(26000) },
  { period: "2026-08", income, costs: gr(68010) },
  { period: "2026-09", income, costs: gr(25000) },
  { period: "2026-10", income, costs: gr(25000) },
  { period: "2026-11", income, costs: gr(25000) },
];

test("PIT-5 without the cut: 12% of the gain so far less what we paid, with dues on day 20 or the next work day", () => {
  const r = pit5Months(months, false);
  expect(r.map((m) => m.toPay / 100)).toEqual([1200, 1169, 1118, 1170, 1170, 1170]);
  expect(r.map((m) => m.due)).toEqual(["2026-07-20", "2026-08-20", "2026-09-21", "2026-10-20", "2026-11-20", "2026-12-21"]);
  expect(r[5]!.gainSoFar).toBe(gr(5830990));
});

test("with the 3,600 zł cut: nothing until the gain passes 30,000 zł", () => {
  const r = pit5Months(months, true);
  expect(r.map((m) => m.toPay / 100)).toEqual([0, 0, 0, 1057, 1170, 1170]);
});

test("skala: 32% above 120,000 zł", () => {
  expect(skalaTax(gr(15_000_000), false)).toBe(gr((14_400 + 9_600) * 100));
  expect(skalaTax(gr(2_000_000), true)).toBe(gr(0));
});

test("health on skala: 9% of the previous month's gain, at least the minimum", () => {
  const min = gr(43254);
  expect(healthOnSkala(gr(1_000_000), min)).toBe(gr(90000)); // July
  expect(healthOnSkala(gr(974000), min)).toBe(gr(87660)); // August
  expect(healthOnSkala(gr(931990), min)).toBe(gr(83879)); // September: 838.791 zł
  expect(healthOnSkala(gr(-25000), min)).toBe(min);
});
