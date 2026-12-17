// Case from docs/legal/pit-skala.md ("we guess the PIT-36 for 2026"), on made-up books: 10,000 zł a month.
import { expect, test } from "bun:test";
import { gr } from "./money";
import { jointSkalaTax, skalaTax } from "./pit";
import { ikzeLimit, pit36 } from "./pit36";

test("2026 with no other pay: the tax office gives back the 3,600 zł the advances took too soon", () => {
  const r = pit36({ firmGain: gr(6805990), firmSocialZus: gr(0), firmAdvances: gr(816700), jobs: [] });
  expect(r).toEqual({ gains: gr(6805990), socialZus: gr(0), ikze: gr(0), base: gr(6806000), tax: gr(456700), advances: gr(816700), balance: gr(-360000) });
});

test("a job adds its gain and its tax; social ZUS cuts the base", () => {
  const job = { payer: "X", pay: gr(1_000_000), costs: gr(200_000), socialZus: gr(137_100), advance: gr(60_000) };
  const r = pit36({ firmGain: gr(6805990), firmSocialZus: gr(0), firmAdvances: gr(816700), jobs: [job] });
  // 68,059.90 + 8,000 - 1,371 = 74,688.90 -> 74,689; 12% = 8,962.68, less 3,600 -> 5,363
  expect([r.base, r.tax, r.advances, r.balance]).toEqual([gr(7468900), gr(536300), gr(876700), gr(-340400)]);
});

test("a loss of the firm does not cut the job's gain; without the cut the tax goes up by 3,600 zł", () => {
  const job = { payer: "X", pay: gr(1_000_000), costs: gr(200_000), socialZus: gr(0), advance: gr(0) };
  const r = pit36({ firmGain: gr(-500_000), firmSocialZus: gr(0), firmAdvances: gr(0), jobs: [job], useCut: false });
  expect([r.gains, r.tax]).toEqual([gr(800_000), gr(96_000)]);
});

test("joint filing (art. 6 ust. 2): a spouse with no gain cuts the 2026 guess from 4,567 zł to 967 zł", () => {
  // 68,060 / 2 = 34,030; 12% = 4,083.60, less 3,600 = 483.60; twice = 967.20 -> 967
  expect(skalaTax(gr(6806000), true)).toBe(gr(456700));
  expect(jointSkalaTax(gr(6805990), gr(0))).toBe(gr(96700));
});

test("joint filing keeps both halves below the 32% step", () => {
  // alone: 120k*12% + 30k*32% - 3.6k = 20,400 and 30k*12% - 3.6k = 0; joint: 2*(90k*12% - 3.6k) = 14,400
  expect(skalaTax(gr(15_000_000), true) + skalaTax(gr(3_000_000), true)).toBe(gr(2_040_000));
  expect(jointSkalaTax(gr(15_000_000), gr(3_000_000))).toBe(gr(1_440_000));
  expect(jointSkalaTax(gr(0), gr(-100))).toBe(gr(0));
});

test("IKZE: the 2026 cap of 16,956 zł cuts the base, so 12% of it comes off the tax", () => {
  const base = { firmGain: gr(6805990), firmSocialZus: gr(0), firmAdvances: gr(816700), jobs: [] };
  const r = pit36({ ...base, ikze: ikzeLimit(2026) });
  // 68,059.90 - 16,956 = 51,103.90 -> 51,104; 12% = 6,132.48, less 3,600 -> 2,532 (was 4,567)
  expect([r.ikze, r.base, r.tax]).toEqual([gr(1695600), gr(5110400), gr(253200)]);
  expect(pit36({ ...base, firmGain: gr(1000000), ikze: gr(1695600) }).ikze).toBe(gr(1000000)); // never below zero
  expect(ikzeLimit(2030)).toBeUndefined();
});
