// "What is due": our dues from the snapshot's books, side by side with what the provider asks (the shadow check).
import {
  type Grosze, type IsoDate, type Obligation, type Period, type Purchase, type Sale,
  addDays, addMonths, dueInNextMonth, formatPln, gr, kpirMonths, kpirRows, monthlyObligations, periodOf, pit5Months,
  schemeChanges, sortObligations, vatMonths, withSocialPaid, yearObligations, zusMonths,
} from "@ksiegowosc/domain";
import { liniowyOfYear } from "./liniowy-dry";
import { onLiniowy, onRyczalt, ryczaltOfYear, zusByForm } from "./pit28-dry";
import { type Settings, formOf } from "./snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface DueRow extends Obligation {
  provider?: { amount: Grosze; status: string; done: boolean };
  check: "same" | "DIFF" | "";
}

export interface ProviderDues { saf: any[]; pit: any[]; zus: any[] }

function months(from: Period, to: Period): Period[] {
  const out: Period[] = [];
  for (let p = from; p <= to; p = addMonths(p, 1)) out.push(p);
  return out;
}

/**
 * All dues from the firm's start to `today` + `ahead` days. Closed months (before today's month) get
 * amounts; the month now running gets its ZUS (its health rests on last month) and dates with no sum.
 */
export function dueRows(books: { sales: Sale[]; buys: Purchase[] }, inf: ProviderDues, s: Settings, today: IsoDate, ahead = 90): DueRow[] {
  const first = periodOf(s.firmStart), now = periodOf(today), lastClosed = addMonths(now, -1);
  const closed = lastClosed >= first ? months(first, lastClosed) : [];
  const kp = kpirMonths(kpirRows(books.sales, books.buys), months(first, now));
  // On ryczałt (tax.json "form"), health rests on the revenue since 1 January, not on the gain (docs/ryczalt.md).
  const ry = (p: Period) => onRyczalt(s, p), li = (p: Period) => onLiniowy(s, p);
  const zus = zusByForm(kp, s);
  const kpClosed = withSocialPaid(kp, zus).filter((m) => m.period <= lastClosed);
  const years = [...new Set(kpClosed.map((m) => m.period.slice(0, 4)))];
  const pit = years.filter((y) => !ry(`${y}-01`) && !li(`${y}-01`)).flatMap((y) => pit5Months(kpClosed.filter((m) => m.period.startsWith(y)), !!s.cut[y]));
  const ryc: Obligation[] = years.filter((y) => ry(`${y}-01`)).flatMap((y) => ryczaltOfYear(kp.filter((m) => m.period <= lastClosed), zus, s, y))
    .map((r) => ({ date: r.due, kind: "ryczałt", period: r.period, what: `pay ryczałt for ${r.period}: 12% of ${formatPln(r.base)}`, amount: r.tax }));
  // On 19% (docs/liniowy.md): advances on the gain since 1 January, less social ZUS and the health paid (to its cap).
  const lin: Obligation[] = years.filter((y) => li(`${y}-01`)).flatMap((y) => liniowyOfYear(kp.filter((m) => m.period <= lastClosed), zus, s, y))
    .map((r) => ({ date: r.due, kind: "PIT-5L", period: r.period, what: `pay the 19% advance for ${r.period}: 19% of ${formatPln(r.base)} since January, less paid`, amount: r.toPay }));
  const nowPit = ry(now) ? [{ date: dueInNextMonth(now, 20), kind: "ryczałt" as const, period: now, what: `pay ryczałt for ${now}` }]
    : li(now) ? [{ date: dueInNextMonth(now, 20), kind: "PIT-5L" as const, period: now, what: `pay the 19% advance for ${now}` }]
    : monthlyObligations({ pit: pit5Months([{ period: now, income: gr(0), costs: gr(0) }], false) }).map(({ amount: _, ...o }) => o);
  const obs: Obligation[] = [
    ...monthlyObligations({ vat: vatMonths(closed, books.sales, books.buys), pit, zus }), ...ryc, ...lin,
    ...[...monthlyObligations({ vat: vatMonths([now], [], []) }).map(({ amount: _, ...o }) => o), ...nowPit]
      .map((o) => ({ ...o, what: `${o.what} (after the month closes)` })),
    ...schemeChanges(s.firmStart, first, addMonths(now, 24)),
  ];
  for (let y = Number(first.slice(0, 4)); y <= Number(now.slice(0, 4)); y++) {
    obs.push(...yearObligations(y, s.pit11From[y]).map((o) => (o.kind === "PIT-36" && ry(`${y}-01`)
      ? { ...o, kind: "PIT-28" as const, what: `send PIT-28 for ${y}, 15 Feb to 30 Apr (art. 21 ust. 2), and the ewidencja as JPK_EWP by the same day (art. 15 ust. 12; jpk-year-cli.ts makes it)` }
      : o.kind === "PIT-36" && li(`${y}-01`) ? { ...o, kind: "PIT-36L" as const, what: `send PIT-36L for ${y} and pay the rest (art. 45 ust. 1; cli.ts pit36l ${y}), and the KPiR as JPK_PKPIR by the same day (art. 24a ust. 1e; jpk-year-cli.ts makes it)` }
      : o.kind === "PIT-36" ? { ...o, what: `${o.what}; send the KPiR as JPK_PKPIR by the same day (art. 24a ust. 1e; jpk-year-cli.ts makes it)` }
      : o.kind === "ZUS-health-year" ? { ...o, what: `${o.what}${ry(`${y}-01`) ? ": the tier of the whole year's revenue for each month" : ""}; \`cli.ts dra ${y + 1}-04\` fills its block XII` }
      : o.kind === "tax-form" ? { ...o, what: `${o.what}; the provider now runs ${formOf(s, y + 1)} for ${y + 1} (tax.json "form" once you leave the provider)` } : o)));
  }

  const end = addDays(today, ahead);
  // A closed month with no VAT: the row asks for the file only.
  const noVat = (o: Obligation, amount?: Grosze) => (o.kind === "JPK_V7M" && amount === 0 ? { ...o, what: o.what.replace(", pay VAT", " (no VAT to pay)") } : o);
  // With an accountant sending the DRA (ZUS-PEL), you only pay.
  const pay = (o: Obligation) => (o.kind === "ZUS" && s.draFiledBy === "accountant" ? { ...o, what: o.what.replace("send DRA and pay ZUS", "pay ZUS (your accountant sends the DRA)") }
    : o.kind === "ZUS-forms" && s.draFiledBy === "accountant" && o.period?.endsWith("-01") ? { ...o, what: `${o.what}; the year-end e-mail asks your accountant to send them (Koniec roku)` } : o);
  return sortObligations(obs.filter((o) => o.date <= end)).map(pay).map((o) => {
    const src = o.kind === "JPK_V7M" ? inf.saf : o.kind === "PIT-5" || o.kind === "ryczałt" || o.kind === "PIT-5L" ? inf.pit : o.kind === "ZUS" ? inf.zus : [];
    const j = o.period && src.find((x) => x.period === `${o.period}-01`);
    if (!j) return { ...noVat(o, o.amount), check: "" };
    const amount = gr(o.kind === "JPK_V7M" ? j.taxDue : o.kind !== "ZUS" ? j.payableSum : j.totalSum);
    const check = o.amount === undefined ? "" : o.amount === amount ? "same" : "DIFF";
    // A JPK is done once sent (the provider: sentState "sent") and its VAT, if any, paid.
    const done = o.kind === "JPK_V7M" ? j.sentState === "sent" && (amount === 0 || j.status === "paid") : j.status === "paid";
    const status = o.kind === "JPK_V7M" ? (j.sentState ?? j.status) : j.status;
    return { ...noVat(o, o.amount === undefined ? undefined : amount), provider: { amount, status, done }, check };
  });
}

/** The sum to pay: the provider's when it has one (it books the month), else ours. Its "draft" is a month still
 * running: a 0 there is no sum yet. */
export const toPay = (r: DueRow): Grosze | undefined => (r.provider && r.provider.status !== "draft" ? r.provider.amount : r.amount);

/** An advance that comes to 0: nothing to pay and nothing to send (a JPK with 0 still goes in). */
export const nothingToPay = (r: DueRow) => toPay(r) === 0 && ["PIT-5", "PIT-5L", "ryczałt"].includes(r.kind);

/** Rows still to act on: from `today` on, or earlier ones the provider does not show as done; never a payment of 0. */
export function openRows(rows: DueRow[], today: IsoDate): DueRow[] {
  return rows.filter((r) => !nothingToPay(r) && (r.date >= today || (r.provider && !r.provider.done)));
}

export function formatRows(rows: DueRow[]): string {
  const pln = (g?: Grosze) => (g === undefined ? "" : formatPln(g));
  return rows.map((r) => [
    r.date, r.kind.padEnd(15), (r.period ?? "").padEnd(7), pln(r.amount).padStart(12),
    r.provider ? `provider ${pln(r.provider.amount).padStart(12)} ${r.provider.status.padEnd(6)} ${r.check}` : "".padEnd(35),
    `  ${r.what}`,
  ].join("  ")).join("\n");
}
