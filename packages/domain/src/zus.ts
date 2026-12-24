// ZUS for a sole trader: social contributions by scheme and the 9% health contribution on skala.
// Notes and cases: docs/legal/zus-zdrowotna.md. Rates in basis points (1952 = 19.52%).
import { type Grosze, add, gr, mulDiv, sub } from "./money";
import { type IsoDate, type Period, addMonths, dueInNextMonth, periodOf } from "./dates";
import { type KpirMonth, healthOnSkala } from "./pit";

/** ulgaNaStart: no social ZUS (art. 18 Prawa przedsiębiorców); preferential: 30% of the least wage (art. 18a usus). */
export type ZusScheme = "ulgaNaStart" | "preferential" | "full";

/** Least wage (płaca minimalna) per year, in grosze. fullBase: 60% of the forecast mean wage, when we know it. */
export const ZUS_YEARS: Record<number, { minWage: Grosze; fullBase?: Grosze }> = {
  2022: { minWage: gr(301_000) }, // ZUS guide for firms 2026, examples 66, 67 and 71 (for the yearly health floor)
  2026: { minWage: gr(480_600) },
  2027: { minWage: gr(495_000) }, // Dz.U. 2026 poz. 1213 (data/sources/DU_2026_1213.txt)
};

export const ZUS_RATES = { pension: 1952, disability: 800, accident: 167, sickness: 245, labourFund: 245 } as const;
const RATE = ZUS_RATES;

function year(y: number) {
  const v = ZUS_YEARS[y];
  if (!v) throw new RangeError(`ZUS_YEARS has no data for ${y}: add the least wage of that year`);
  return v;
}

/**
 * The scheme for a month. ulga na start: the rest of the first month plus 6 whole months
 * (a start on day 1 makes that month the first of the 6). Then 24 whole months of preferential ZUS.
 */
export function zusScheme(period: Period, firmStart: IsoDate): ZusScheme {
  const first = periodOf(firmStart);
  const ulgaEnd = addMonths(first, firmStart.endsWith("-01") ? 5 : 6);
  if (period <= ulgaEnd) return "ulgaNaStart";
  if (period <= addMonths(ulgaEnd, 24)) return "preferential";
  return "full";
}

export interface SocialZus {
  base: Grosze;
  pension: Grosze; // emerytalne
  disability: Grosze; // rentowe
  accident: Grosze; // wypadkowe
  sickness: Grosze; // chorobowe, if chosen
  labourFund: Grosze; // Fundusz Pracy + FS, not on preferential ZUS
  social: Grosze; // the sum, the part that cuts the PIT gain
}

/** Social ZUS for a whole month. Each part rounds to the grosz on its own. */
export function socialZus(period: Period, scheme: ZusScheme, sickness: boolean): SocialZus {
  const zero = gr(0);
  if (scheme === "ulgaNaStart") {
    return { base: zero, pension: zero, disability: zero, accident: zero, sickness: zero, labourFund: zero, social: zero };
  }
  const y = year(Number(period.slice(0, 4)));
  const base = scheme === "preferential" ? mulDiv(y.minWage, 30, 100) : y.fullBase;
  if (base === undefined) throw new RangeError(`no full ZUS base for ${period}: set ZUS_YEARS.fullBase`);
  const part = (bp: number) => mulDiv(base, bp, 10_000);
  const p = {
    base,
    pension: part(RATE.pension),
    disability: part(RATE.disability),
    accident: part(RATE.accident),
    sickness: sickness ? part(RATE.sickness) : zero,
    labourFund: scheme === "full" && base >= y.minWage ? part(RATE.labourFund) : zero,
  };
  return { ...p, social: add(p.pension, p.disability, p.accident, p.sickness, p.labourFund) };
}

/** Floor of the health contribution: 9% of the least wage in force on 1 February (the ZUS year runs Feb-Jan). */
export function healthMinimum(period: Period): Grosze {
  return mulDiv(healthMinBase(period), 9, 100);
}

/** The least health base: the least wage in force on 1 February (100% of it again from 2026-02). */
export function healthMinBase(period: Period): Grosze {
  const [y, m] = period.split("-").map(Number) as [number, number];
  return year(m === 1 ? y - 1 : y).minWage;
}

export interface ZusMonth extends SocialZus {
  period: Period;
  scheme: ZusScheme;
  healthBase: Grosze | null; // gain of the month before, less social ZUS paid in it; null in the first month
  health: Grosze;
  total: Grosze;
  due: IsoDate; // day 20 of the next month (art. 47 usus), moved past days off
}

/**
 * ZUS for each month of `kpir` (in order, no gaps). Social ZUS for a month gets paid in the next month,
 * so it cuts the gain of that next month (art. 26 ust. 1 pkt 2 PIT; art. 81 ust. 2a for the health base).
 */
export function zusMonths(kpir: KpirMonth[], opts: { firmStart: IsoDate; sickness: boolean }): ZusMonth[] {
  const out: ZusMonth[] = [];
  const first = periodOf(opts.firmStart);
  for (const [i, m] of kpir.entries()) {
    if (i > 0 && kpir[i - 1]!.period !== addMonths(m.period, -1)) throw new RangeError(`gap before ${m.period}`);
    if (m.period < first) throw new RangeError(`${m.period} is before the firm started`);
    const scheme = zusScheme(m.period, opts.firmStart);
    const s = socialZus(m.period, scheme, opts.sickness);
    const prev = i > 0 ? kpir[i - 1]! : undefined;
    const paidInPrev = i > 1 ? out[i - 2]!.social : gr(0);
    const healthBase = prev ? sub(sub(prev.income, prev.costs), paidInPrev) : null;
    const health = healthOnSkala(healthBase ?? gr(0), healthMinimum(m.period));
    out.push({ ...s, period: m.period, scheme, healthBase, health, total: add(s.social, health), due: dueInNextMonth(m.period, 20) });
  }
  return out;
}

/** The KPiR months with `socialZus` set to the social ZUS paid in each (the one for the month before). */
export function withSocialPaid(kpir: KpirMonth[], zus: ZusMonth[]): KpirMonth[] {
  return kpir.map((m) => {
    const z = zus.find((x) => x.period === addMonths(m.period, -1));
    return { ...m, socialZus: z ? z.social : gr(0) };
  });
}

/**
 * Yearly health settlement on skala (DRA for April, by 20 May): 9% of the year's gain, at least the sum of the
 * floors of the months we ran the firm. Positive: we owe more; negative: ZUS owes us.
 */
export function healthYearSettlement(yearGain: Grosze, paid: Grosze[], floors: Grosze[]): Grosze {
  const due = yearGain > 0 ? mulDiv(yearGain, 9, 100) : gr(0);
  const floor = add(...floors);
  return sub(due > floor ? due : floor, add(...paid));
}

/** Block XII of the April DRA on skala or liniowy: the year's gain, the base, the health due and the sum paid by month. */
export interface HealthYear { income: Grosze; base: Grosze; due: Grosze; monthly: Grosze }

/**
 * The yearly health settlement on skala or liniowy (art. 81 ust. 2b-2c usus; ZUS DRA guide, example 10). The gain of
 * the calendar year (revenue less costs less the social ZUS paid in it) is the base, but at least the least wage of
 * 1 February times the months insured in the ZUS year (February to January). Skala: 9% of the base. Liniowy: 4.9%
 * of the gain, but at least 9% of that floor (ZUS guide for firms 2026, example 71). `months`: the insured months
 * of that ZUS year on this form; `paid`: the health due for each of them.
 */
export function healthYearParts(form: "skala" | "liniowy", yearGain: Grosze, months: Period[], paid: Grosze[]): HealthYear {
  const income = yearGain > 0 ? yearGain : gr(0);
  const floor = add(...months.map(healthMinBase));
  if (form === "skala") {
    const base = income > floor ? income : floor;
    return { income, base, due: mulDiv(base, 9, 100), monthly: add(...paid) };
  }
  // Liniowy: where 9% of the floor wins, the floor is the base (example 71 shows 15050 zł against a 21000 zł gain).
  const a = mulDiv(income, 49, 1000), b = mulDiv(floor, 9, 100);
  const [base, due] = a > b ? [income, a] : [floor, b];
  return { income, base, due, monthly: add(...paid) };
}
