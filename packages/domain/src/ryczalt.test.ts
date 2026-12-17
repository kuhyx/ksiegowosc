import { expect, test } from "bun:test";
import { gr } from "./money";
import { healthRyczalt, healthRyczaltYear, pit28, ryczaltMonths } from "./ryczalt";

test("ryczałt: each month on its own, social ZUS and half the health off, the rest rolls on", () => {
  const r = ryczaltMonths([
    { period: "2027-01", revenue: gr(1_500_000), socialPaid: gr(42_086), healthPaid: gr(0) },
    { period: "2027-02", revenue: gr(10_000), socialPaid: gr(43_347), healthPaid: gr(49_836) },
    { period: "2027-03", revenue: gr(1_500_000), socialPaid: gr(43_347), healthPaid: gr(49_836) },
  ]);
  // January: 15,000 - 420.86 = 14,579.14 -> 14,579 zł, 12% = 1,749.48 -> 1,749 zł; due 20 Feb 2027 is a Saturday
  expect([r[0]!.base, r[0]!.tax, r[0]!.due]).toEqual([gr(1_457_900), gr(174_900), "2027-02-22"]);
  // February: 100 zł of revenue takes 100 zł off; 433.47 + 249.18 - 100 rolls to March
  expect([r[1]!.base, r[1]!.tax, r[1]!.carry]).toEqual([gr(0), gr(0), gr(58_265)]);
  // March: 15,000 - (433.47 + 249.18 + 582.65) = 13,734.70 -> 13,735 zł, 12% = 1,648.20 -> 1,648 zł
  expect([r[2]!.base, r[2]!.tax, r[2]!.carry]).toEqual([gr(1_373_500), gr(164_800), gr(0)]);
  // The year: 30,100 - 1,786.16 = 28,313.84 -> 28,314 zł, 12% = 3,397.68 -> 3,398 zł; the monthly roundings left 1 zł to pay
  const y = pit28(r);
  expect([y.deducted, y.base, y.tax, y.advances, y.rest]).toEqual([gr(178_616), gr(2_831_400), gr(339_800), gr(174_900 + 164_800), gr(100)]);
});

test("ryczałt health: the tier of the revenue since 1 January, set right on the year", () => {
  expect(healthRyczalt("2027-04", gr(5_600_000))).toBe(gr(49_835)); // 60% tier (2026 inputs till 2027's come)
  expect(healthRyczalt("2027-05", gr(7_000_000))).toBe(gr(83_058)); // 100% tier past 60,000 zł
  expect(healthRyczalt("2027-12", gr(30_000_001))).toBe(gr(149_504)); // 180% tier past 300,000 zł
  // 15,000 a month: Jan-Apr on the low tier (60,000 by April is not past it), the year sits in the middle one: 4 x 332.23 more by 20 May
  const paid = [...Array(4).fill(gr(49_835)), ...Array(8).fill(gr(83_058))];
  expect(healthRyczaltYear(2027, gr(18_000_000), 12, paid)).toBe(gr(4 * (83_058 - 49_835)));
});
