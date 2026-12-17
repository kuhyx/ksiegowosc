// Podatek liniowy, the flat 19% (art. 30c ustawy o PIT; docs/liniowy.md). Advances from 1 January (art. 44 ust. 3a,
// due day 20, symbol PPL): 19% of the gain so far, less social ZUS paid (art. 30c ust. 2 pkt 1) and the liniowy health
// paid this year up to the year's cap (art. 30c ust. 2 pkt 2), less the advances already due. No cut, no tax-free sum.
// Health: 4.9% of last month's gain less social ZUS, at least 9% of the least wage (art. 79 ust. 1 pkt 3 usus).
import { type IsoDate, type Period, dueInNextMonth } from "./dates";
import { healthCap19 } from "./forms";
import { type Grosze, add, gr, mulDiv, roundToZloty, sub } from "./money";

export interface LiniowyIn { period: Period; income: Grosze; costs: Grosze; socialPaid: Grosze; healthPaid: Grosze }
export interface LiniowyMonth extends LiniowyIn {
  gainSoFar: Grosze; // the KPiR gain from January, less social ZUS paid
  healthOff: Grosze; // health paid so far, up to the cap
  base: Grosze; // whole zł
  taxSoFar: Grosze; // whole zł
  toPay: Grosze; // whole zł
  due: IsoDate;
}

const pos = (g: Grosze) => (g > 0 ? g : gr(0));

/** The 19% advances of one year, months in order. */
export function liniowyMonths(months: LiniowyIn[]): LiniowyMonth[] {
  let gain = gr(0), health = gr(0), paid = gr(0);
  return months.map((m) => {
    const cap = healthCap19(Number(m.period.slice(0, 4)));
    gain = gr(gain + m.income - m.costs - m.socialPaid);
    health = add(health, m.healthPaid);
    const healthOff = health < cap ? health : cap;
    const base = roundToZloty(pos(sub(gain, healthOff)));
    const taxSoFar = roundToZloty(mulDiv(base, 19, 100));
    const toPay = taxSoFar > paid ? sub(taxSoFar, paid) : gr(0);
    paid = add(paid, toPay);
    return { ...m, gainSoFar: gain, healthOff, base, taxSoFar, toPay, due: dueInNextMonth(m.period, 20) };
  });
}

/** Health for a month on 19%: 4.9% of last month's gain less social ZUS, at least the floor. */
export function healthOnLiniowy(prevMonthGain: Grosze, minimum: Grosze): Grosze {
  const h = prevMonthGain > 0 ? mulDiv(prevMonthGain, 49, 1000) : gr(0);
  return h > minimum ? h : minimum;
}

/** PIT-36L in short: the year's base, the 19% on it, the advances and the rest (+ pay, - back). */
export function pit36l(months: LiniowyMonth[]): { gain: Grosze; healthOff: Grosze; base: Grosze; tax: Grosze; advances: Grosze; rest: Grosze } {
  const last = months.at(-1);
  const advances = add(...months.map((m) => m.toPay));
  if (!last) return { gain: gr(0), healthOff: gr(0), base: gr(0), tax: gr(0), advances, rest: gr(0) };
  return { gain: last.gainSoFar, healthOff: last.healthOff, base: last.base, tax: last.taxSoFar, advances, rest: sub(last.taxSoFar, advances) };
}
