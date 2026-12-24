// The flat 19% (tax.json "form": {"YEAR": "liniowy"}; docs/liniowy.md): the advances of a year and a PIT-36L dry run,
// the closed months as they are, the rest guessed as a repeat of the last closed month, like the PIT-36 dry run.
import {
  type KpirMonth, type LiniowyMonth, type Period, type Purchase, type Sale, type ZusMonth, addMonths, formatPln, gr,
  kpirMonths, kpirRows, liniowyMonths, periodOf, pit36l, withSocialPaid,
} from "@ksiegowosc/domain";
import { onLiniowy, zusByForm } from "./pit28-dry";
import type { Settings } from "./snapshot";

/** The 19% months of `year`: social ZUS paid in each, and the health paid in it (last month's) if that month was on 19%. */
export function liniowyOfYear(kp: KpirMonth[], zus: ZusMonth[], s: Pick<Settings, "form">, year: string): LiniowyMonth[] {
  const health = (p: Period) => (onLiniowy(s, p) ? zus.find((z) => z.period === p)?.health : undefined) ?? gr(0);
  return liniowyMonths(withSocialPaid(kp, zus).filter((m) => m.period.startsWith(year)).map((m) => ({
    period: m.period, income: m.income, costs: m.costs, socialPaid: m.socialZus ?? gr(0), healthPaid: health(addMonths(m.period, -1)),
  })));
}

export function pit36lDryRun(books: { sales: Sale[]; buys: Purchase[] }, s: Settings, year: number, today: string) {
  if (!onLiniowy(s, `${year}-01`)) throw new Error(`${year} is not on 19%: the provider or tax.json "form" says otherwise`);
  const start = periodOf(s.firmStart), first = start > `${year}-01` ? start : `${year}-01`;
  const lastClosed = addMonths(periodOf(today), -1) < `${year}-12` ? addMonths(periodOf(today), -1) : `${year}-12`;
  const periods: Period[] = [];
  for (let p = start; p <= `${year}-12`; p = addMonths(p, 1)) periods.push(p);
  const real = kpirMonths(kpirRows(books.sales, books.buys), periods.filter((p) => p <= lastClosed));
  const last = real.at(-1) ?? { income: gr(0), costs: gr(0) };
  const all = [...real, ...periods.filter((p) => p > lastClosed).map((period) => ({ period, income: last.income, costs: last.costs }))];
  const months = liniowyOfYear(all, zusByForm(all, s), s, String(year));
  return { year, closedTo: lastClosed < first ? "none" : lastClosed, guessed: periods.filter((p) => p > lastClosed && p >= first).length, months, result: pit36l(months) };
}

export function formatPit36l(d: ReturnType<typeof pit36lDryRun>): string {
  const r = d.result, z = (g: number) => formatPln(g as never).padStart(12);
  return [
    `PIT-36L for ${d.year}: books to ${d.closedTo}${d.guessed ? `, ${d.guessed} month(s) guessed as a repeat` : ""}`,
    ...d.months.map((m) => `${m.period}  gain so far ${z(m.gainSoFar)}  health off ${z(m.healthOff)}  19% ${z(m.taxSoFar)}  pay ${z(m.toPay)}  due ${m.due}`),
    `gain       ${z(r.gain)}  (less social ZUS paid)`, `health off ${z(r.healthOff)}`, `base       ${z(r.base)}`, `19%        ${z(r.tax)}`,
    `advances   ${z(r.advances)}`,
    `${r.rest >= 0 ? "to pay    " : "back      "} ${z(Math.abs(r.rest))}  (with PIT-36L by 30 Apr ${d.year + 1})`,
  ].join("\n");
}
