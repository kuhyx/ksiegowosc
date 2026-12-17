// PIT-5 advances on skala and the 9% health contribution on skala. Notes: docs/legal/pit-skala.md,
// docs/legal/zus-zdrowotna.md. Inputs are monthly KPiR totals; social ZUS cuts the gain (art. 26 ust. 1 pkt 2).
import { type Grosze, gr, mulDiv, roundToZloty, sub } from "./money";
import { type Period, dueInNextMonth } from "./dates";

export interface KpirMonth { period: Period; income: Grosze; costs: Grosze; socialZus?: Grosze }

export interface Pit5 {
  period: Period;
  due: IsoDateLike;
  gainSoFar: Grosze; // KPiR gain from January, less social ZUS
  taxSoFar: Grosze; // whole zł
  toPay: Grosze; // whole zł
}
type IsoDateLike = string;

const THRESHOLD = gr(12_000_000); // 120,000 zł (art. 27 ust. 1)
const CUT = gr(360_000); // 3,600 zł a year

/** Tax on skala for a gain in whole zł: 12% up to 120,000 zł, 32% above, less the cut if used. */
export function skalaTax(base: Grosze, useCut: boolean): Grosze {
  if (base <= 0) return gr(0);
  const low = base > THRESHOLD ? THRESHOLD : base;
  let t = mulDiv(low, 12, 100);
  if (base > THRESHOLD) t = gr(t + mulDiv(sub(base, THRESHOLD), 32, 100));
  if (useCut) t = sub(t, CUT);
  return t > 0 ? roundToZloty(t) : gr(0);
}

/**
 * Joint PIT-36 with a spouse (art. 6 ust. 2): twice the skala tax on half the sum of both bases.
 * Each base is already less its own deductions. Not open if either spouse uses liniowy or ryczałt (art. 6 ust. 8).
 * Notes: docs/legal/rozliczenie-roczne.md.
 */
export function jointSkalaTax(myBase: Grosze, spouseBase: Grosze): Grosze {
  const pos = (g: Grosze) => (g > 0 ? g : gr(0));
  const half = mulDiv(roundToZloty(gr(pos(myBase) + pos(spouseBase))), 1, 2);
  let t = mulDiv(half > THRESHOLD ? THRESHOLD : half, 12, 100);
  if (half > THRESHOLD) t = gr(t + mulDiv(sub(half, THRESHOLD), 32, 100));
  t = sub(t, CUT);
  return t > 0 ? roundToZloty(gr(2 * t)) : gr(0);
}

/**
 * Monthly PIT-5 advances (art. 44 ust. 3a, due day 20, OP art. 12 § 5). Months must run in order within one year.
 * useCut: take off the 3,600 zł cut. The provider does not, since a job's payer may already give it (pit-skala.md).
 */
export function pit5Months(months: KpirMonth[], useCut: boolean): Pit5[] {
  const out: Pit5[] = [];
  let gain = gr(0), paid = gr(0);
  for (const m of months) {
    gain = gr(gain + m.income - m.costs - (m.socialZus ?? 0));
    const taxSoFar = skalaTax(roundToZloty(gain), useCut);
    const toPay = taxSoFar > paid ? sub(taxSoFar, paid) : gr(0);
    paid = gr(paid + toPay);
    out.push({ period: m.period, due: dueInNextMonth(m.period, 20), gainSoFar: gain, taxSoFar, toPay });
  }
  return out;
}

/**
 * Health contribution on skala for each month: 9% of the previous month's gain, never below the minimum
 * (9% of the least wage in force on 1 February, or for the first month of the firm, that month's minimum).
 */
export function healthOnSkala(prevMonthGain: Grosze, minimum: Grosze): Grosze {
  const h = prevMonthGain > 0 ? mulDiv(prevMonthGain, 9, 100) : gr(0);
  return h > minimum ? h : minimum;
}
