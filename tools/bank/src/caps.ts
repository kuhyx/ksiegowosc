// The monthly limits (`bank cap`, docs/spending.md) and `spend find`: the lines that name some words, this month or
// ever. Pure, like spend.ts; the CLI and the daily note feed it the lines of all accounts.
import type { Grosze } from "@ksiegowosc/domain";
import { type Line, days, norm } from "./classify";
import { mask } from "./match";
import { NOT_SPENT, col, exact, fmt, sum } from "./spend";

const holds = (l: Line, words: string) => norm(`${l.payee} ${l.group} ${l.title} ${l.party}`).includes(norm(words));

/** One monthly limit (`bank cap`): what went out this month to the lines that name `words`. */
export interface CapRow { words: string; limit: Grosze; spent: Grosze; n: number; pace: Grosze }

/** Each limit (words -> zł a month) for the month of `today`: spent less refunds, the count, and the month at this pace. */
export function capRows(lines: Line[], limits: Record<string, number>, today: string): CapRow[] {
  const month = today.slice(0, 7), day = Number(today.slice(8, 10));
  const len = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  return Object.entries(limits).map(([words, zl]) => {
    const ls = lines.filter((l) => l.date.startsWith(month) && !NOT_SPENT.has(l.group) && holds(l, words));
    const spent = Math.max(0, -sum(ls)) as Grosze;
    return { words, limit: Math.round(zl * 100) as Grosze, spent, n: ls.filter((l) => l.amount < 0).length, pace: Math.round((spent * len) / day) as Grosze };
  });
}

/**
 * The lines for the daily note (remind): a limit passed, or 80% of it used, or past day 7 a pace over it. Lines older
 * than 3 days (no bank link) say so, once: then the sums of the month mean nothing.
 */
export function capNotes(rows: CapRow[], lastLine: string, today: string): string[] {
  if (!rows.length) return [];
  if (!lastLine || days(lastLine, today) > 3)
    return [`limits: the bank lines end ${lastLine || "nowhere"}, so ${rows.map((r) => r.words).join(", ")} can't be watched; run: ksiegowosc bank link BANK personal`];
  const day = Number(today.slice(8, 10));
  return rows.filter((r) => r.spent >= r.limit * 0.8 || (day >= 7 && r.pace > r.limit)).map((r) => r.spent > r.limit
    ? `limit ${r.words}: ${fmt(r.spent)} zł this month, ${fmt(r.spent - r.limit)} over the ${fmt(r.limit)} limit (${r.n} payments)`
    : `limit ${r.words}: ${fmt(r.spent)} of ${fmt(r.limit)} zł this month (${r.n} payments); at this pace ${fmt(r.pace)} by the month's end`);
}

/** `bank cap`: each limit, this month. */
export const formatCaps = (rows: CapRow[], today: string) => rows.length
  ? [`Limits, ${today.slice(0, 7)} to ${today}            spent  limit  payments  at this pace`,
    ...rows.map((r) => `  ${r.words.padEnd(30)}${fmt(r.spent).padStart(7)}${fmt(r.limit).padStart(7)}${String(r.n).padStart(10)}${fmt(r.pace).padStart(14)}`)].join("\n")
  : "no limits yet: ksiegowosc bank cap WORDS ZL (e.g. bank cap groceries 1000)";

/** `spend find WORDS`: the lines whose payee, group or title holds the words, and their sum. */
export function findLines(lines: Line[], words: string): string {
  const hit = lines.filter((l) => holds(l, words));
  return [...hit.map((l) => `${l.date}  ${exact(l.amount).padStart(10)}  ${l.group.padEnd(13)} ${col(l.payee, 24)} ${mask(l.title).slice(0, 60)}`),
    `${hit.length} lines, ${exact(sum(hit))} zł`].join("\n");
}
