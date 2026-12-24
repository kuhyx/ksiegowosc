// KPiR (tax book of income and costs) rows and monthly totals. Notes: docs/legal/pit-skala.md.
import { type Grosze, gr } from "./money";
import { type IsoDate, type Period, periodOf } from "./dates";
import type { KpirMonth } from "./pit";
import type { Purchase, Sale } from "./vat";

export interface KpirRow { date: IsoDate; doc: string; party: string; income: Grosze; cost: Grosze }

/** Income counts on the day the work ends, or the earlier day of the invoice or of pay (art. 14 ust. 1c). */
export function incomeDate(s: Sale): IsoDate {
  return [s.workEnd, s.issueDate, s.prepaidOn].filter((d): d is IsoDate => !!d).sort()[0]!;
}

/** A cost counts on the day of its invoice (art. 22 ust. 5d). Deductible VAT is not a cost. */
export function kpirRows(sales: Sale[], buys: Purchase[]): KpirRow[] {
  const rows: KpirRow[] = [
    ...sales.map((s) => ({ date: incomeDate(s), doc: s.number, party: s.buyer.name, income: s.net, cost: gr(0) })),
    ...buys.map((p) => ({ date: p.issueDate, doc: p.number, party: p.seller.name, income: gr(0), cost: p.net })),
  ];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.doc.localeCompare(b.doc));
}

export function kpirMonths(rows: KpirRow[], periods: Period[]): KpirMonth[] {
  return periods.map((period) => {
    const r = rows.filter((x) => periodOf(x.date) === period);
    return { period, income: gr(r.reduce((s, x) => s + x.income, 0)), costs: gr(r.reduce((s, x) => s + x.cost, 0)) };
  });
}
