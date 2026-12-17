// PIT-36 dry run from the snapshot's books: the closed months as they are, the rest guessed as a repeat
// of the last closed month; with the contract (contract.json), a guessed month's revenue is its rate instead. Jobs come from the PIT-11 sums in tax.json ("jobs": {"2026": [...]}, in zł).
import {
  type Grosze, type JobIncome, type Pit36, type Purchase, type Sale, addMonths, gr, kpirMonths, kpirRows, parsePln,
  ikzeLimit, periodOf, pit36, pit5Months, withSocialPaid, zusMonths,
} from "@ksiegowosc/domain";
import { type Contract, rateFor } from "./contract";
import { type Settings, formOf } from "./snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** PIT-11 sums written in zł, e.g. { "payer": "X", "pay": "10000.00", "costs": "2000.00", ... }. */
export function jobsFromSettings(raw: any[] | undefined): JobIncome[] {
  return (raw ?? []).map((j) => ({
    payer: String(j.payer ?? "?"), pay: parsePln(String(j.pay ?? "0")), costs: parsePln(String(j.costs ?? "0")),
    socialZus: parsePln(String(j.socialZus ?? "0")), advance: parsePln(String(j.advance ?? "0")),
  }));
}

export interface DryRun {
  year: number; closedTo: string; guessed: number; result: Pit36; jobs: JobIncome[];
  /** Each guessed month: its revenue, and the contract's rate it comes from (none: a copy of the last closed month). */
  guesses: { period: string; income: Grosze; source?: string }[];
  /** The month still running, taken from the books as they are (it holds a sale already); none: not counted yet. */
  running?: string;
  /** The first month of the year the firm ran. */
  firstPeriod: string;
  /** The firm's part: the KPiR's revenue and costs of the year, its social ZUS and its PIT-5 advances. */
  firm: { income: Grosze; costs: Grosze; socialZus: Grosze; advances: Grosze };
  /** The PIT-5 advance due for each month of the firm in the year ("YYYY-MM"), whole złote in grosze. */
  months: { period: string; advance: Grosze }[];
  /** The same year with the full IKZE cap paid in, when the law gives a cap for that year. */
  fullIkze?: Pit36;
}

export function pit36DryRun(books: { sales: Sale[]; buys: Purchase[] }, s: Settings,
  year: number, today: string, contract?: Contract): DryRun {
  const form = formOf(s, year);
  if (form !== "skala") throw new Error(`${year} is on ${form}: run \`cli.ts ${form === "liniowy" ? "pit36l" : "pit28"} ${year}\``);
  const start = periodOf(s.firmStart), first = start > `${year}-01` ? start : `${year}-01`;
  const lastClosed = addMonths(periodOf(today), -1) < `${year}-12` ? addMonths(periodOf(today), -1) : `${year}-12`;
  if (lastClosed < first) throw new Error(`no closed month of ${year} yet`);
  // From the firm's first month, so the social ZUS for December lands in the January we pay it.
  const periods: string[] = [];
  for (let p = start; p <= `${year}-12`; p = addMonths(p, 1)) periods.push(p);
  const rows = kpirRows(books.sales, books.buys), now = periodOf(today);
  // The month still running counts from the books once it holds a sale: a copy of the last month would ignore the
  // invoice you already gave. It closes when it ends; till then a new cost may still come in.
  const running = now > lastClosed && now <= `${year}-12` && rows.some((x) => periodOf(x.date) === now && x.income > 0) ? now : undefined;
  const realTo = running ?? lastClosed;
  const real = kpirMonths(rows, periods.filter((p) => p <= realTo));
  const last = real.find((m) => m.period === lastClosed)!;
  // The contract says what you will invoice; the costs still repeat the last closed month.
  const guesses = periods.filter((p) => p > realTo).map((period) => {
    const rate = contract && rateFor(contract, period);
    return rate ? { period, income: rate.net, source: rate.source } : { period, income: last.income };
  });
  const guess = guesses.map((g) => ({ period: g.period, income: g.income, costs: last.costs }));
  const all = [...real, ...guess];
  const zus = zusMonths(all, { firmStart: s.firmStart, sickness: s.sickness });
  const kp = withSocialPaid(all, zus).filter((m) => m.period >= first);
  const pit5 = pit5Months(kp, !!s.cut[year]), advances = pit5.reduce((t, m) => t + m.toPay, 0);
  const jobs = jobsFromSettings(s.jobs[year]);
  const input = {
    firmGain: gr(kp.reduce((t, m) => t + m.income - m.costs, 0)),
    firmSocialZus: gr(kp.reduce((t, m) => t + (m.socialZus ?? 0), 0)),
    firmAdvances: gr(advances), jobs,
  };
  const cap = ikzeLimit(year), paid = s.ikze?.[year] ? parsePln(s.ikze[year]!) : undefined;
  if (paid && cap && paid > cap) throw new Error(`tax.json ikze ${year} is above the cap of ${cap / 100} zł`);
  const result = pit36({ ...input, ikze: paid });
  // "0" for the year in tax.json means you chose no IKZE: no hint then.
  const declined = s.ikze?.[year] !== undefined && !paid;
  const fullIkze = cap && !declined && (paid ?? 0) < cap ? pit36({ ...input, ikze: cap }) : undefined;
  const firm = {
    income: gr(kp.reduce((t, m) => t + m.income, 0)), costs: gr(kp.reduce((t, m) => t + m.costs, 0)),
    socialZus: input.firmSocialZus, advances: input.firmAdvances,
  };
  return { year, firstPeriod: first, closedTo: lastClosed, ...(running ? { running } : {}), guessed: guess.length, guesses, result, jobs, firm,
    months: pit5.map((m) => ({ period: m.period, advance: m.toPay })), fullIkze };
}

/** The year's PIT-36 is ready to file: December closed in the books with no month guessed, and the PIT-11 of another
 * payer (pit11From) read; not on the scale or no month: not. apps/server/src/pit36-guide.ts pit36Missing says why. */
export function pit36Ready(books: { sales: Sale[]; buys: Purchase[] }, s: Settings, year: number, today: string, contract?: Contract): boolean {
  try {
    const d = pit36DryRun(books, s, year, today, contract);
    return today >= `${year + 1}-01-21` && !d.guessed && !d.running && d.closedTo >= `${year}-12` && (!s.pit11From?.[year] || !!s.jobs?.[year]?.length);
  } catch {
    return false;
  }
}
