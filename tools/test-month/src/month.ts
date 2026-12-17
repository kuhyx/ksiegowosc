// The checks of one month's test run (docs/test-month.md), with no network:
// 1. our dues for the month (JPK VAT, PIT-5, ZUS) and KPiR sums equal what the provider shows;
// 2. the fake month sums exactly like the real one, so what the test servers get has the real shape.
import {
  type Grosze, type IsoDate, type Period, type Purchase, type Sale, type VatMonth,
  addMonths, formatPln, gr, kpirMonths, kpirRows, periodOf, salePeriod, vatMonths,
} from "@ksiegowosc/domain";
import { type ProviderDues, dueRows } from "@ksiegowosc/provider-export/due";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** vs: whose value `theirs` is (the provider when unset). */
export interface Check { what: string; ours: string; theirs: string; ok: boolean; vs?: string }
export interface Books { sales: Sale[]; buys: Purchase[] }

export function monthsFrom(first: Period, last: Period): Period[] {
  const out: Period[] = [];
  for (let p = first; p <= last; p = addMonths(p, 1)) out.push(p);
  return out;
}

/** The VAT month with the carry from the firm's first month on. */
export function vatOf(b: Books, s: Settings, period: Period): VatMonth {
  return vatMonths(monthsFrom(periodOf(s.firmStart), period), b.sales, b.buys).at(-1)!;
}

/** The sales whose VAT falls in the month: the invoices the month's KSeF run sends. */
export const salesOf = (b: Books, period: Period) => b.sales.filter((x) => salePeriod(x) === period);

const zl = (g: Grosze | undefined) => (g === undefined ? "-" : formatPln(g));

/** Ours against the provider's for the month: the JPK, PIT-5 and ZUS dues, and the KPiR income and costs. */
export function providerChecks(b: Books, inf: ProviderDues & { books: any[] }, s: Settings, period: Period): Check[] {
  const today: IsoDate = `${addMonths(period, 1)}-01`;
  const rows = dueRows(b, inf, s, today, 62).filter((r) => r.period === period && ["JPK_V7M", "PIT-5", "ZUS"].includes(r.kind));
  const out: Check[] = ["JPK_V7M", "PIT-5", "ZUS"].map((kind) => {
    const r = rows.find((x) => x.kind === kind);
    if (!r) return { what: `${kind} ${period}`, ours: "none", theirs: "-", ok: false };
    return { what: `${kind} ${period} due ${r.date}`, ours: zl(r.amount), theirs: r.provider ? zl(r.provider.amount) : "not in the provider", ok: r.check === "same" };
  });
  const k = kpirMonths(kpirRows(b.sales, b.buys), [period])[0]!;
  const j = inf.books.find((x) => x.period === `${period}-01`);
  out.push(
    { what: `KPiR income ${period}`, ours: zl(k.income), theirs: j ? zl(gr(j.income_price)) : "not in the provider", ok: !!j && k.income === gr(j.income_price) },
    { what: `KPiR costs ${period}`, ours: zl(k.costs), theirs: j ? zl(gr(j.expenses_price)) : "not in the provider", ok: !!j && k.costs === gr(j.expenses_price) },
  );
  return out;
}

const shape = (m: VatMonth) => ({
  decl: m.decl, outputVat: m.outputVat, inputVat: m.inputVat,
  sales: m.sales.map((r) => [r.K_11, r.K_29, r.K_30, "NrKSeF" in r.mark ? "KSeF" : r.mark.mark, r.issueDate]),
  purchases: m.purchases.map((r) => [r.K_42, r.K_43, "NrKSeF" in r.mark ? "KSeF" : r.mark.mark, r.issueDate]),
});

/** The fake month must sum, mark and date each row like the real one; only names and numbers differ. */
export function sameShape(real: VatMonth, fake: VatMonth): Check {
  const a = JSON.stringify(shape(real)), b = JSON.stringify(shape(fake));
  return { what: `fake JPK ${real.period} sums like the real one`, vs: "real", ours: `P_51 ${zl(fake.decl.P_51)}, ${fake.sales.length}+${fake.purchases.length} rows`,
    theirs: `P_51 ${zl(real.decl.P_51)}, ${real.sales.length}+${real.purchases.length} rows`, ok: a === b };
}

export const formatChecks = (cs: Check[]) =>
  cs.map((c) => `${c.ok ? "ok  " : "DIFF"} ${c.what}: ours ${c.ours}, ${c.vs ?? "provider"} ${c.theirs}`).join("\n");
