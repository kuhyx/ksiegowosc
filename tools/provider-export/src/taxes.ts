// "Podatki i ZUS" as the provider's Start shows them: last month's ZUS (with its three parts), PIT and VAT, each paid or
// to pay by a day, and whether the month is booked yet. The day shown is on purpose one work day (Mon-Fri, not a
// holiday) before the real deadline, so a transfer sent that day lands in time.
import { type Grosze, type IsoDate, type Period, type Transfer, addMonths, gr, periodOf, transferFor, workDayBefore } from "@ksiegowosc/domain";
import type { DueRow, ProviderDues } from "./due";
import type { PayIds } from "./pay";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type TaxKind = "ZUS" | "PIT" | "VAT";

export interface TaxItem {
  kind: TaxKind;
  /** Our sum, else the provider's; null while nobody knows it. */
  amount: Grosze | null;
  /** ZUS only, from the provider: składki społeczne, zdrowotne, Fundusz Pracy. */
  parts?: { social: Grosze; health: Grosze; work: Grosze };
  paid: boolean;
  /** The real deadline (moved past days off, art. 12 § 5 OP). */
  due: IsoDate;
  /** The day to show: the last work day before `due`. */
  payBy: IsoDate;
  /** the provider still has this sum as a draft (the month not booked): it may change. */
  draft: boolean;
  /** Our sum differs from the provider's. */
  diff: boolean;
  /** The transfer, once the sum is final and still unpaid. */
  transfer?: Transfer;
}

export interface TaxMonth {
  period: Period;
  /** No PIT or VAT of the month is a draft in the provider. */
  booked: boolean;
  /** The month's three sums together, paid or not (as the provider adds them). */
  total: Grosze;
  items: TaxItem[];
}

const KIND: Record<string, TaxKind> = { ZUS: "ZUS", "PIT-5": "PIT", "PIT-5L": "PIT", ryczałt: "PIT", JPK_V7M: "VAT" };
const ORDER: TaxKind[] = ["ZUS", "PIT", "VAT"];

/** The month before `today` (the one the provider's Start shows); `rows` from dueRows reaching past its deadlines. */
export function taxMonth(rows: DueRow[], inf: ProviderDues, ids: PayIds | null, today: IsoDate): TaxMonth {
  const period = addMonths(periodOf(today), -1);
  const items: TaxItem[] = [];
  for (const r of rows) {
    const kind = KIND[r.kind];
    if (!kind || r.period !== period) continue;
    const amount = r.amount ?? r.provider?.amount ?? null;
    const paid = r.provider?.done ?? false;
    const draft = r.provider?.status === "draft";
    const item: TaxItem = { kind, amount, paid, due: r.date, payBy: workDayBefore(r.date), draft, diff: r.check === "DIFF" };
    const z = kind === "ZUS" ? inf.zus.find((j: any) => String(j.period).slice(0, 7) === period) : undefined;
    if (z) item.parts = { social: z.social_amount_price ?? 0, health: z.health_amount_price ?? 0, work: z.work_amount_price ?? 0 };
    if (ids && !paid && !draft && !item.diff) {
      try {
        const t = transferFor({ ...r, amount: amount ?? undefined }, ids);
        if (t) item.transfer = t;
      } catch { /* no ZUS account: no transfer, the Przelewy tab says why */ }
    }
    items.push(item);
  }
  items.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return {
    period,
    booked: !items.some((i) => i.kind !== "ZUS" && i.draft),
    total: gr(items.reduce((s, i) => s + (i.amount ?? 0), 0)),
    items,
  };
}
