// `dra [YYYY-MM]`: the ZUS DRA of a month as a KEDU file for eZUS (docs/dra-kedu.md). Payer data come from the
// The provider snapshot's account.json; the sums from our books, checked against the provider's ZUS row for the month.
import {
  type Grosze, type IsoDate, type KpirMonth, type Period, type Purchase, type Sale, type ZusMonth,
  add, addMonths, gr, healthRyczaltBase, healthRyczaltYearParts, healthYearParts, kpirMonths, kpirRows, periodOf, sub,
  withSocialPaid,
} from "@ksiegowosc/domain";
import { type DraOptions, type DraPayer, type DraSums, draXml } from "@ksiegowosc/xml/kedu-dra";
import { onLiniowy, onRyczalt, zusByForm } from "./pit28-dry";
import { type Settings, formOf } from "./snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** NIP and names from account.json; the PESEL from tax.json, as the provider masks it (its first 6 digits must match). */
export function draPayer(account: any, s: Pick<Settings, "pesel">): DraPayer {
  const c = (Array.isArray(account) ? account[0] : account)?.company_data ?? {};
  const regon = digits(c.regon);
  const theirs = String(c.pesel ?? "");
  const pesel = s.pesel ? digits(s.pesel) : /^\d{11}$/.test(theirs) ? theirs : "";
  if (!pesel) throw new Error(`The provider shows no full PESEL: add "pesel" to ~/.config/ksiegowosc/tax.json`);
  const shown = theirs.replace(/\*.*$/, "");
  if (shown && !pesel.startsWith(shown)) throw new Error("tax.json pesel differs from the digits the provider shows");
  const p: DraPayer = {
    nip: digits(c.tax_id), pesel,
    firstName: String(c.owner_name || c.first_name || "").trim(), lastName: String(c.owner_surname || c.last_name || "").trim(),
    ...(regon ? { regon } : {}),
  };
  if (!p.nip || !p.firstName || !p.lastName) throw new Error("account.json lacks the NIP or the owner's name");
  return p;
}

const revenue = (kp: KpirMonth[], year: string, to: Period) =>
  add(...kp.filter((m) => m.period.startsWith(year) && m.period <= to).map((m) => m.income));

/**
 * The ryczałt parts of the DRA (docs/ryczalt.md): a ryczałt month shows the revenue since 1 January and the base of
 * its band in block XI; the April DRA after a ryczałt year sets that year's health right in block XII.
 */
export function ryczaltParts(kp: KpirMonth[], zus: ZusMonth[], s: Pick<Settings, "form">, p: Period): Pick<DraOptions, "ryczalt" | "ryczaltYear"> {
  const y = p.slice(0, 4), out: Pick<DraOptions, "ryczalt" | "ryczaltYear"> = {};
  if (onRyczalt(s, p)) {
    const so = revenue(kp, y, p);
    out.ryczalt = { revenueSoFar: so, base: healthRyczaltBase(p, so) };
  }
  const prev = String(Number(y) - 1);
  if (p.endsWith("-04") && onRyczalt(s, `${prev}-12`)) {
    const months = zus.filter((z) => z.period.startsWith(prev) && onRyczalt(s, z.period));
    const parts = healthRyczaltYearParts(Number(prev), revenue(kp, prev, `${prev}-12`), months.length, months.map((z) => z.health));
    out.ryczaltYear = { year: Number(prev), revenue: revenue(kp, prev, `${prev}-12`), base: parts.base, due: parts.due, monthly: parts.monthly };
  }
  return out;
}

/**
 * Block XII of the April DRA after a skala or liniowy year (docs/dra-kedu.md): the gain of that calendar year less
 * the social ZUS paid in it, and the health of the months of its ZUS year (February to January) on the same form.
 * A January on a new form gets its own part. A firm that ran no month of that year gets no block XII.
 */
export function yearParts(kp: KpirMonth[], zus: ZusMonth[], s: Pick<Settings, "form" | "firmStart">, p: Period):
  Pick<DraOptions, "skalaYear" | "liniowyYear" | "noYearBefore"> {
  if (!p.endsWith("-04")) return {};
  const prev = String(Number(p.slice(0, 4)) - 1);
  if (periodOf(s.firmStart) > `${prev}-12`) return { noYearBefore: true };
  const out: Pick<DraOptions, "skalaYear" | "liniowyYear"> = {};
  const put = (form: "skala" | "liniowy", gain: Grosze, months: ZusMonth[]) => {
    const part = { year: Number(prev), ...healthYearParts(form, gain, months.map((z) => z.period), months.map((z) => z.health)) };
    if (form === "liniowy") out.liniowyYear = part; else out.skalaYear = part;
  };
  const y = p.slice(0, 4), form = formOf(s, prev), janForm = formOf(s, y);
  const jan = zus.filter((z) => z.period === `${y}-01`);
  if (form !== "ryczalt12") {
    const gain = add(...withSocialPaid(kp, zus).filter((m) => m.period.startsWith(prev))
      .map((m) => sub(sub(m.income, m.costs), m.socialZus ?? gr(0))));
    const months = zus.filter((z) => z.period >= `${prev}-02` && z.period <= `${prev}-12`);
    put(form, gain, janForm === form ? [...months, ...jan] : months);
  }
  // January on a new skala or 19% form is a ZUS year of one month on that form, with no gain on it last year: its
  // part shows the floor, and the April settlement covers two forms (ZUS notice on January 2023).
  if (janForm !== form && janForm !== "ryczalt12" && jan.length) put(janForm, gr(0), jan);
  return out;
}

export interface DraResult { period: Period; xml: string; sums: DraSums; provider?: { sum: Grosze; same: boolean } }

/**
 * The DRA for `period` (default: last month, the one due by day 20 of this month). Its health part rests on the
 * month before, so `period` may be the month now running only once that month before has closed.
 */
export function draFor(books: { sales: Sale[]; buys: Purchase[] }, fees: any[], account: any, s: Settings, today: IsoDate,
  period?: Period): DraResult {
  const now = periodOf(today), first = periodOf(s.firmStart);
  const p = period ?? addMonths(now, -1);
  if (!/^\d{4}-\d\d$/.test(p)) throw new Error(`month must be YYYY-MM, not ${p}`);
  if (p < first || p > now) throw new Error(`${p} is outside ${first}..${now}`);
  const ms: Period[] = [];
  for (let m = first; m <= p; m = addMonths(m, 1)) ms.push(m);
  const kp = kpirMonths(kpirRows(books.sales, books.buys), ms);
  const zus = zusByForm(kp, s), z = zus.at(-1)!;
  const { xml, sums } = draXml(z, draPayer(account, s), { createdOn: today, ...ryczaltParts(kp, zus, s, p), ...(onLiniowy(s, p) ? { liniowy: true } : {}), ...yearParts(kp, zus, s, p) });
  const j = fees.find((f) => f.period === `${p}-01` && !f.correction);
  return { period: p, xml, sums, ...(j ? { provider: { sum: gr(j.sum_amount_price), same: gr(j.sum_amount_price) === sums.toPay } } : {}) };
}
