// Ryczałt od przychodów ewidencjonowanych (ustawa z 20.11.1998, Dz.U. 2025 poz. 843; docs/ryczalt.md).
// Each month on its own (art. 21 ust. 1, due day 20, December by 20 January): rate x (the month's revenue less
// social ZUS paid in it and half the ryczałt health paid in it, art. 11 ust. 1 and 1a). What a month cannot take
// off rolls to the next months of the year. Health: 9% of 60/100/180% of the average wage by the revenue since
// 1 January (art. 81 ust. 2h ustawy o świadczeniach), set right once a year.
import { type IsoDate, type Period, dueInNextMonth } from "./dates";
import { FORM_YEARS } from "./forms";
import { type Grosze, add, gr, mulDiv, roundToZloty, sub } from "./money";

export interface RyczaltIn { period: Period; revenue: Grosze; socialPaid: Grosze; healthPaid: Grosze }
export interface RyczaltMonth extends RyczaltIn { deducted: Grosze; base: Grosze; tax: Grosze; carry: Grosze; due: IsoDate }

/** The monthly ryczałt of one year, months in order. ratePct: 12 for code work (art. 12 ust. 1 pkt 2b). */
export function ryczaltMonths(months: RyczaltIn[], ratePct = 12): RyczaltMonth[] {
  let carry = gr(0);
  return months.map((m) => {
    const can = add(m.socialPaid, mulDiv(m.healthPaid, 1, 2), carry);
    const deducted = can < m.revenue ? can : m.revenue;
    carry = sub(can, deducted);
    const base = roundToZloty(sub(m.revenue, deducted));
    return { ...m, deducted, base, tax: roundToZloty(mulDiv(base, ratePct, 100)), carry, due: dueInNextMonth(m.period, 20) };
  });
}

/** The avg-wage inputs of `year`, or the last known year's (the new ones come out in January). */
function wage(year: number): Grosze {
  const known = Object.keys(FORM_YEARS).map(Number).filter((y) => y <= year);
  return FORM_YEARS[known.length ? Math.max(...known) : 2026]!.avgWage;
}
const tierPct = (revenue: Grosze) => (revenue <= gr(6_000_000) ? 60 : revenue <= gr(30_000_000) ? 100 : 180);

/** The health base for a month on ryczałt: the tier of the revenue from 1 January through that month. */
export function healthRyczaltBase(period: Period, revenueSoFar: Grosze): Grosze {
  return mulDiv(wage(Number(period.slice(0, 4))), tierPct(revenueSoFar), 100);
}

/** Health for a month on ryczałt: 9% of its base. */
export function healthRyczalt(period: Period, revenueSoFar: Grosze): Grosze {
  return mulDiv(healthRyczaltBase(period, revenueSoFar), 9, 100);
}

/** The year's health set right (with the DRA for April, by 20 May): the tier of the whole year for each month. */
export function healthRyczaltYear(year: number, yearRevenue: Grosze, months: number, paid: Grosze[]): Grosze {
  return healthRyczaltYearParts(year, yearRevenue, months, paid).rest;
}

/** The parts of block XII of the April DRA: the year's base and health, the monthly sums, and the rest (+ pay, - back). */
export function healthRyczaltYearParts(year: number, yearRevenue: Grosze, months: number, paid: Grosze[]) {
  const base = gr(months * mulDiv(wage(year), tierPct(yearRevenue), 100));
  const due = gr(months * mulDiv(mulDiv(wage(year), tierPct(yearRevenue), 100), 9, 100));
  const monthly = add(...paid);
  return { base, due, monthly, rest: sub(due, monthly) };
}

/** PIT-28 in short: the year's revenue less what came off (art. 11), the ryczałt on it, the advances and the rest (+ pay, - back). */
export function pit28(months: RyczaltMonth[], ratePct = 12): { revenue: Grosze; deducted: Grosze; base: Grosze; tax: Grosze; advances: Grosze; rest: Grosze } {
  const revenue = add(...months.map((m) => m.revenue));
  const can = add(...months.map((m) => add(m.socialPaid, mulDiv(m.healthPaid, 1, 2))));
  const deducted = can < revenue ? can : revenue;
  const base = roundToZloty(sub(revenue, deducted)), tax = roundToZloty(mulDiv(base, ratePct, 100));
  const advances = add(...months.map((m) => m.tax));
  return { revenue, deducted, base, tax, advances, rest: sub(tax, advances) };
}

