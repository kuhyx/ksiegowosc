// Which tax form costs least for a year (docs/contract.md): skala (art. 27 ustawy o PIT),
// the flat 19% (art. 30c) or ryczałt at 12% for programming (art. 12 ust. 1 pkt 2b ustawy o ryczałcie, PKWiU 62.01).
// A yearly estimate: the tax as one sum on the year, the health contribution as the year of monthly sums.
import { gr, mulDiv, roundToZloty, sub, type Grosze } from "./money";
import { skalaTax } from "./pit";

/** The health inputs of a year. avgWage: the average wage of Q4 the year before (GUS), the ryczałt base. */
export const FORM_YEARS: Record<number, { minWage: Grosze; avgWage: Grosze }> = {
  2026: { minWage: gr(480_600), avgWage: gr(922_864) },
};

/**
 * The cap on the health that may come off on 19% (art. 30c ust. 2 pkt 2), set each year by an obwieszczenie of the
 * Minister of Finance (art. 30c ust. 2c). 2027: the one of 16 November 2026, M.P. 2026 poz. 1163
 * (data/sources/MP_2026_1163.txt).
 */
export const HEALTH_CAP_19: Record<number, Grosze> = {
  2024: gr(1_160_000), 2025: gr(1_290_000), 2026: gr(1_410_000), 2027: gr(1_510_000),
};

/** The 19% health cap of `year`, or of the last known year before it (the first known for an earlier one). */
export function healthCap19(year: number): Grosze {
  const ys = Object.keys(HEALTH_CAP_19).map(Number), known = ys.filter((y) => y <= year);
  return HEALTH_CAP_19[known.length ? Math.max(...known) : Math.min(...ys)]!;
}

export type TaxForm = "skala" | "liniowy" | "ryczalt12";

/** The ryczałt rates of art. 12 ust. 1 ustawy o ryczałcie; 12% for programming (PKWiU 62.01). */
export const RYCZALT_RATES = [17, 15, 14, 12.5, 12, 10, 8.5, 5.5, 3, 2];
export interface FormCost { form: TaxForm; tax: Grosze; health: Grosze; total: Grosze }

const max = (a: Grosze, b: Grosze) => (a > b ? a : b);
const min = (a: Grosze, b: Grosze) => (a < b ? a : b);

/**
 * The three forms for one year, cheapest first. revenue and costs: the year's net sums; social: social ZUS paid
 * (it cuts the gain on skala and 19%, and the revenue on ryczałt). params: FORM_YEARS of the year, or the last known.
 */
export function taxForms(revenue: Grosze, costs: Grosze, social: Grosze, year: number, o: { ryczaltRate?: number } = {}): FormCost[] {
  const rate10 = Math.round((o.ryczaltRate ?? 12) * 10); // tenths of a percent: 8.5% -> 85
  if (!RYCZALT_RATES.includes(rate10 / 10)) throw new Error(`no ryczałt rate of ${o.ryczaltRate}% (art. 12 ust. 1)`);
  const known = Object.keys(FORM_YEARS).map(Number).filter((y) => y <= year);
  const p = FORM_YEARS[known.length ? Math.max(...known) : 2026]!;
  const gain = max(gr(0), sub(sub(revenue, costs), social));
  const floor = gr(12 * mulDiv(p.minWage, 9, 100)); // 9% of the least wage, each month
  const out: FormCost[] = [];
  // skala: health 9% of the gain, not deductible (art. 79 ustawy o świadczeniach)
  const hS = max(mulDiv(gain, 9, 100), floor);
  out.push({ form: "skala", tax: skalaTax(roundToZloty(gain), true), health: hS, total: gr(0) });
  // 19%: health 4.9% of the gain, deductible up to the cap (art. 30c ust. 2 pkt 2)
  const hL = max(mulDiv(gain, 49, 1000), floor);
  out.push({ form: "liniowy", tax: roundToZloty(mulDiv(max(gr(0), sub(gain, min(hL, healthCap19(year)))), 19, 100)), health: hL, total: gr(0) });
  // ryczałt: 9% of 60/100/180% of the average wage by revenue tier, half of it off the revenue (art. 11 ust. 1c)
  const tier = revenue <= gr(6_000_000) ? 60 : revenue <= gr(30_000_000) ? 100 : 180;
  const hR = gr(12 * mulDiv(mulDiv(p.avgWage, tier, 100), 9, 100));
  const baseR = max(gr(0), sub(sub(revenue, social), mulDiv(hR, 1, 2)));
  out.push({ form: "ryczalt12", tax: roundToZloty(mulDiv(baseR, rate10, 1000)), health: hR, total: gr(0) });
  return out.map((f) => ({ ...f, total: gr(f.tax + f.health) })).sort((a, b) => a.total - b.total);
}

/**
 * The least costs (whole złoty) at which `from` costs no more than `to` in tax and health, or undefined if no costs up
 * to the revenue get there. 0 when `from` is already as cheap. The question "how much must I spend on skala to match
 * ryczałt?". The money spent on costs is gone too: compare "na rękę" (revenue - costs - social - tax - health).
 */
export function breakEvenCosts(revenue: Grosze, social: Grosze, year: number, from: TaxForm, to: TaxForm, o: { ryczaltRate?: number } = {}): Grosze | undefined {
  const total = (c: Grosze, f: TaxForm) => taxForms(revenue, c, social, year, o).find((x) => x.form === f)!.total;
  const ok = (c: Grosze) => total(c, from) <= total(c, to);
  if (ok(gr(0))) return gr(0);
  let lo = 0, hi = Math.ceil(revenue / 100); // whole złoty: !ok(lo), search the least ok(hi)
  if (!ok(gr(hi * 100))) return undefined;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(gr(mid * 100))) hi = mid;
    else lo = mid;
  }
  return gr(hi * 100);
}
