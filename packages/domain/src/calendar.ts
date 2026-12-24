// What we must file or pay, and by when. Sources: docs/legal/vat-jpk.md (day 25), pit-skala.md (day 20,
// PIT-36 by 30 April, PIT-11 by the end of February), zus-zdrowotna.md (day 20, ZUA in 7 days, DRA for April).
import type { Grosze } from "./money";
import { type IsoDate, type Period, addDays, addMonths, deadline } from "./dates";
import type { Pit5 } from "./pit";
import type { VatMonth } from "./vat";
import { type ZusMonth, type ZusScheme, zusScheme } from "./zus";

export type ObligationKind = "JPK_V7M" | "PIT-5" | "ZUS" | "ZUS-forms" | "PIT-11" | "PIT-36" | "ZUS-health-year" | "tax-form" | "ryczałt" | "PIT-28" | "PIT-5L" | "PIT-36L";

export interface Obligation {
  date: IsoDate;
  kind: ObligationKind;
  period?: Period;
  what: string;
  amount?: Grosze; // to pay; absent for a form with no sum
}

/** The monthly dues from computed months. */
export function monthlyObligations(o: { vat?: VatMonth[]; pit?: Pit5[]; zus?: ZusMonth[] }): Obligation[] {
  const out: Obligation[] = [];
  for (const v of o.vat ?? []) {
    out.push({ date: v.due, kind: "JPK_V7M", period: v.period, what: `send JPK_V7M for ${v.period}, pay VAT`, amount: v.decl.P_51 });
  }
  for (const p of o.pit ?? []) {
    const dec = p.period.endsWith("-12") ? " (none due if the PIT-36 goes in and gets paid first)" : "";
    out.push({ date: p.due, kind: "PIT-5", period: p.period, what: `pay PIT-5 advance for ${p.period}${dec}`, amount: p.toPay });
  }
  for (const z of o.zus ?? []) {
    out.push({ date: z.due, kind: "ZUS", period: z.period, what: `send DRA and pay ZUS for ${z.period} (social + health)`, amount: z.total });
  }
  return sortObligations(out);
}

const FORMS: Partial<Record<ZusScheme, string>> = {
  preferential: "ZWUA ends code 05 40, ZUA starts code 05 70 (preferential ZUS)",
  full: "ZWUA ends code 05 70, ZUA starts code 05 10 (full ZUS), unless we pick Mały ZUS Plus",
};

/** ZUS forms when the scheme changes: within 7 days of the change (art. 36 ust. 4 usus). */
export function schemeChanges(firmStart: IsoDate, from: Period, to: Period): Obligation[] {
  const out: Obligation[] = [];
  for (let p = addMonths(from, 1); p <= to; p = addMonths(p, 1)) {
    const prev = zusScheme(addMonths(p, -1), firmStart), now = zusScheme(p, firmStart);
    if (prev !== now && FORMS[now]) {
      out.push({ date: deadline(addDays(`${p}-01`, 7)), kind: "ZUS-forms", period: p, what: `${FORMS[now]} from ${p}-01 (fields: cli.ts zus-forms)` });
    }
  }
  return out;
}

/** The yearly dues for tax year y. pit11: the firm that must send a PIT-11 for that year, if any. */
export function yearObligations(y: number, pit11?: string): Obligation[] {
  const n = y + 1;
  const out: Obligation[] = [
    { date: deadline(`${n}-04-30`), kind: "PIT-36", what: `send PIT-36 for ${y} and pay the rest of the tax (art. 45 ust. 1)` },
    { date: deadline(`${n}-05-20`), kind: "ZUS-health-year", what: `yearly health settlement for ${y} in the DRA for April` },
    // art. 9a ust. 2 ustawy o PIT, art. 9 ust. 1a ustawy o ryczałcie: by the 20th of the month after the first revenue of the year
    { date: deadline(`${n}-02-20`), kind: "tax-form", what: `skala, 19% or ryczałt in ${n}? A change goes to CEIDG by this day (cli.ts forms ${n})` },
  ];
  if (pit11) {
    const endFeb = addDays(`${n}-03-01`, -1);
    out.push({ date: deadline(endFeb), kind: "PIT-11", what: `check that ${pit11} sent a PIT-11 for ${y} (also in e-Urząd Skarbowy)` });
  }
  return sortObligations(out);
}

export function sortObligations(xs: Obligation[]): Obligation[] {
  return [...xs].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}
