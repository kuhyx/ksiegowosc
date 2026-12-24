// PIT-36 on skala (docs/legal/pit-skala.md), on made-up books: 10,000 zł a month.
import { expect, test } from "bun:test";
import { gr } from "./money";
import { jointSkalaTax, skalaTax } from "./pit";
import { ikzeLimit, pit36 } from "./pit36";

test("2026 with no other pay: the tax office gives back the 3,600 zł the advances took too soon", () => {
  const r = pit36({ firmGain: gr(6930000), firmSocialZus: gr(0), firmAdvances: gr(831600), jobs: [] });
  expect(r).toEqual({ gains: gr(6930000), socialZus: gr(0), ikze: gr(0), base: gr(6930000), tax: gr(471600), advances: gr(831600), balance: gr(-360000) });
});

test("a job adds its gain and its tax; social ZUS cuts the base", () => {
  const job = { payer: "X", pay: gr(1_000_000), costs: gr(200_000), socialZus: gr(137_100), advance: gr(60_000) };
  const r = pit36({ firmGain: gr(6930000), firmSocialZus: gr(0), firmAdvances: gr(831600), jobs: [job] });
  // 69,300 + 8,000 - 1,371 = 75,929; 12% = 9,111.48, less 3,600 -> 5,511
  expect([r.base, r.tax, r.advances, r.balance]).toEqual([gr(7592900), gr(551100), gr(891600), gr(-340500)]);
});

test("a loss of the firm does not cut the job's gain; without the cut the tax goes up by 3,600 zł", () => {
  const job = { payer: "X", pay: gr(1_000_000), costs: gr(200_000), socialZus: gr(0), advance: gr(0) };
  const r = pit36({ firmGain: gr(-500_000), firmSocialZus: gr(0), firmAdvances: gr(0), jobs: [job], useCut: false });
  expect([r.gains, r.tax]).toEqual([gr(800_000), gr(96_000)]);
});

test("joint filing (art. 6 ust. 2): a spouse with no gain cuts the tax from 4,716 zł to 1,116 zł", () => {
  // 69,300 / 2 = 34,650; 12% = 4,158, less 3,600 = 558; twice = 1,116
  expect(skalaTax(gr(6930000), true)).toBe(gr(471600));
  expect(jointSkalaTax(gr(6930000), gr(0))).toBe(gr(111600));
});

test("joint filing keeps both halves below the 32% step", () => {
  // alone: 120k*12% + 30k*32% - 3.6k = 20,400 and 30k*12% - 3.6k = 0; joint: 2*(90k*12% - 3.6k) = 14,400
  expect(skalaTax(gr(15_000_000), true) + skalaTax(gr(3_000_000), true)).toBe(gr(2_040_000));
  expect(jointSkalaTax(gr(15_000_000), gr(3_000_000))).toBe(gr(1_440_000));
  expect(jointSkalaTax(gr(0), gr(-100))).toBe(gr(0));
});

test("IKZE: the 2026 cap of 16,956 zł cuts the base, so 12% of it comes off the tax", () => {
  const base = { firmGain: gr(6930000), firmSocialZus: gr(0), firmAdvances: gr(831600), jobs: [] };
  const r = pit36({ ...base, ikze: ikzeLimit(2026) });
  // 69,300 - 16,956 = 52,344; 12% = 6,281.28, less 3,600 -> 2,681 (was 4,716)
  expect([r.ikze, r.base, r.tax]).toEqual([gr(1695600), gr(5234400), gr(268100)]);
  expect(pit36({ ...base, firmGain: gr(1000000), ikze: gr(1695600) }).ikze).toBe(gr(1000000)); // never below zero
  expect(ikzeLimit(2030)).toBeUndefined();
});
