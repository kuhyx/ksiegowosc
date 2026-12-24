import { expect, test } from "bun:test";
import { gr } from "./money";
import { breakEvenCosts, taxForms } from "./forms";

test("tax forms: 180,000 zł revenue, 3,000 zł costs, preferential ZUS of 2027", () => {
  const f = Object.fromEntries(taxForms(gr(18_000_000), gr(300_000), gr(520_164), 2027).map((x) => [x.form, x]));
  // skala: gain 171,798.36 -> 14,400 + 32% of 51,798 - 3,600; health 9%
  expect(f.skala!.tax).toBe(gr(2_737_500));
  expect(f.skala!.health).toBe(gr(1_546_185));
  // 19%: health 4.9% (8,418.12), all of it under the 14,100 zł cap
  expect(f.liniowy!.health).toBe(gr(841_812));
  expect(f.liniowy!.tax).toBe(gr(3_104_200));
  // ryczałt: the 60-300k tier, 12 x 830.58; half of it off the revenue
  expect(f.ryczalt12!.health).toBe(gr(996_696));
  expect(f.ryczalt12!.tax).toBe(gr(2_037_800));
  expect(taxForms(gr(18_000_000), gr(300_000), gr(520_164), 2027)[0]!.form).toBe("ryczalt12");
});

test("tax forms: a small year sits on the health floor and the lowest ryczałt tier", () => {
  const f = Object.fromEntries(taxForms(gr(3_000_000), gr(0), gr(0), 2026).map((x) => [x.form, x]));
  expect(f.skala!.tax).toBe(gr(0));
  expect(f.skala!.health).toBe(gr(12 * 43_254));
  expect(f.ryczalt12!.health).toBe(gr(12 * 49_835));
});

const totalOf = (rev: number, c: number, soc: number, y: number, f: string, rate?: number) =>
  taxForms(gr(rev), gr(c), gr(soc), y, { ryczaltRate: rate }).find((x) => x.form === f)!.total;

test("ryczałt rate: 8.5% instead of 12% on the same base; a rate not in the act is an error", () => {
  const r12 = totalOf(18_000_000, 0, 520_164, 2027, "ryczalt12"), r85 = totalOf(18_000_000, 0, 520_164, 2027, "ryczalt12", 8.5);
  // base 180,000 - 5,201.64 - 4,983.48 = 169,814.88: 12% = 20,378, 8.5% = 14,434
  expect(r12 - r85).toBe(gr(2_037_800 - 1_443_400));
  expect(() => taxForms(gr(100), gr(0), gr(0), 2026, { ryczaltRate: 11 })).toThrow("no ryczałt rate of 11%");
});

test("breakEvenCosts: the least whole złoty of costs where skala or 19% meets ryczałt", () => {
  const rev = 18_000_000, soc = 520_164;
  for (const from of ["skala", "liniowy"] as const) {
    const c = breakEvenCosts(gr(rev), gr(soc), 2027, from, "ryczalt12")!;
    const r = totalOf(rev, c, soc, 2027, "ryczalt12");
    expect(totalOf(rev, c, soc, 2027, from)).toBeLessThanOrEqual(r);
    expect(totalOf(rev, c - 100, soc, 2027, from)).toBeGreaterThan(r);
    expect(c % 100).toBe(0);
  }
  // by hand: ryczałt 20,378 + 9,966.96 = 30,344.96. Skala at 33,469 zł costs: gain 141,329.36, tax 14,400 + 32% of
  // 21,329 - 3,600 = 17,625 (rounded), health 9% = 12,719.64: 30,344.64. 19% needs more: its health comes off only to the cap.
  expect(breakEvenCosts(gr(rev), gr(soc), 2027, "skala", "ryczalt12")).toBe(gr(3_346_900));
  expect(breakEvenCosts(gr(rev), gr(soc), 2027, "liniowy", "ryczalt12")).toBe(gr(4_268_600));
  // already cheaper: ryczałt against skala needs no costs; at 17% ryczałt with tiny revenue skala wins at once
  expect(breakEvenCosts(gr(rev), gr(soc), 2027, "ryczalt12", "skala")).toBe(gr(0));
  // never: costs don't change ryczałt. At 10,000 zł revenue it costs 5,980.20 health + 2% tax; skala costs only the
  // floor (12 x 432.54 = 5,190.48), and costs only make skala cheaper.
  expect(breakEvenCosts(gr(1_000_000), gr(0), 2026, "ryczalt12", "skala", { ryczaltRate: 2 })).toBeUndefined();
  expect(breakEvenCosts(gr(1_000_000), gr(0), 2026, "skala", "ryczalt12", { ryczaltRate: 2 })).toBe(gr(0));
});

test("tax forms: with no gain the 19% tax is 0, not below it", () => {
  expect(taxForms(gr(0), gr(0), gr(0), 2026).find((f) => f.form === "liniowy")!.tax).toBe(gr(0));
});
