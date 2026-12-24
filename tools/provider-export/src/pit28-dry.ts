// PIT-28 dry run for a ryczałt year (tax.json "form"; docs/ryczalt.md): the closed months as they are, the rest
// guessed as a repeat of the last closed month, like the PIT-36 dry run.
import {
  type KpirMonth, type Period, type Purchase, type RyczaltMonth, type Sale, type ZusMonth, add, addMonths, gr, healthMinimum,
  healthOnLiniowy, healthRyczalt, formatPln, kpirMonths, kpirRows, periodOf, pit28, ryczaltMonths, withSocialPaid, zusMonths,
} from "@ksiegowosc/domain";
import { type Settings, formOf } from "./snapshot";

export const onRyczalt = (s: Pick<Settings, "form">, p: Period) => formOf(s, p.slice(0, 4)) === "ryczalt12";

export const onLiniowy = (s: Pick<Settings, "form">, p: Period) => formOf(s, p.slice(0, 4)) === "liniowy";

/** January of a year whose form is not last year's: December brought no gain on the new form. */
export const newFormJanuary = (s: Pick<Settings, "form">, p: Period) =>
  p.endsWith("-01") && formOf(s, p.slice(0, 4)) !== formOf(s, Number(p.slice(0, 4)) - 1);

/**
 * ZUS by month, health by the tax form of the month's year: skala 9% of last month's gain; 19% 4.9% of it, same floor
 * (art. 79 ust. 1 pkt 3 usus); ryczałt by the revenue since 1 January (art. 81 ust. 2h). January on a new skala or 19%
 * form pays the floor: the base is the least wage of 1 February last year, as December had no gain on that form
 * (ZUS notice on January 2023 for those who changed form, data/sources/zus-styczen-zmiana-formy.txt).
 */
export function zusByForm(kp: KpirMonth[], s: Pick<Settings, "firmStart" | "sickness" | "form">): ZusMonth[] {
  return zusMonths(kp, { firmStart: s.firmStart, sickness: s.sickness }).map((z) => {
    if (!onRyczalt(s, z.period) && newFormJanuary(s, z.period)) {
      const health = healthMinimum(z.period); // no gain on this form last month: the DRA shows the least wage
      return { ...z, healthBase: null, health, total: add(z.social, health) };
    }
    if (onLiniowy(s, z.period)) {
      const health = healthOnLiniowy(z.healthBase ?? gr(0), healthMinimum(z.period));
      return { ...z, health, total: add(z.social, health) };
    }
    if (!onRyczalt(s, z.period)) return z;
    const y = z.period.slice(0, 4);
    const health = healthRyczalt(z.period, add(...kp.filter((m) => m.period.startsWith(y) && m.period <= z.period).map((m) => m.income)));
    return { ...z, health, total: add(z.social, health) };
  });
}

/** The ryczałt months of `year`: social ZUS paid in the month and half the ryczałt health paid in it (last month's). */
export function ryczaltOfYear(kp: KpirMonth[], zus: ZusMonth[], s: Pick<Settings, "form">, year: string): RyczaltMonth[] {
  const health = (p: Period) => (onRyczalt(s, p) ? zus.find((z) => z.period === p)?.health : undefined) ?? gr(0);
  return ryczaltMonths(withSocialPaid(kp, zus).filter((m) => m.period.startsWith(year))
    .map((m) => ({ period: m.period, revenue: m.income, socialPaid: m.socialZus ?? gr(0), healthPaid: health(addMonths(m.period, -1)) })));
}

export function pit28DryRun(books: { sales: Sale[]; buys: Purchase[] }, s: Settings, year: number, today: string) {
  if (!onRyczalt(s, `${year}-01`)) throw new Error(`${year} is not on ryczałt: set "form": { "${year}": "ryczalt12" } in tax.json`);
  const start = periodOf(s.firmStart), first = start > `${year}-01` ? start : `${year}-01`;
  const lastClosed = addMonths(periodOf(today), -1) < `${year}-12` ? addMonths(periodOf(today), -1) : `${year}-12`;
  const periods: Period[] = [];
  for (let p = start; p <= `${year}-12`; p = addMonths(p, 1)) periods.push(p);
  const real = kpirMonths(kpirRows(books.sales, books.buys), periods.filter((p) => p <= lastClosed));
  // Before the year's first month closes, guess from the last closed month of the firm.
  const last = real.at(-1) ?? { income: gr(0), costs: gr(0) };
  const all = [...real, ...periods.filter((p) => p > lastClosed).map((period) => ({ period, income: last.income, costs: last.costs }))];
  const months = ryczaltOfYear(all, zusByForm(all, s), s, String(year));
  return { year, closedTo: lastClosed < first ? "none" : lastClosed, guessed: periods.filter((p) => p > lastClosed && p >= first).length, months, result: pit28(months) };
}

export function formatPit28(d: ReturnType<typeof pit28DryRun>): string {
  const r = d.result, z = (g: number) => formatPln(g as never).padStart(12);
  return [
    `PIT-28 for ${d.year}: books to ${d.closedTo}${d.guessed ? `, ${d.guessed} month(s) guessed as a repeat` : ""}`,
    ...d.months.map((m) => `${m.period}  revenue ${z(m.revenue)}  off ${z(m.deducted)}  ryczałt ${z(m.tax)}  due ${m.due}`),
    `revenue ${z(r.revenue)}`, `off     ${z(r.deducted)}`, `base    ${z(r.base)}`, `12%     ${z(r.tax)}`, `monthly ${z(r.advances)}`,
    `${r.rest >= 0 ? "to pay " : "back   "} ${z(Math.abs(r.rest))}  (with PIT-28, 15 Feb to 30 Apr ${d.year + 1})`,
  ].join("\n");
}
