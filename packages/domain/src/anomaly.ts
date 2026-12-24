// Plan, liability layer 2: alert when a sum jumps from the month before, and a checklist to confirm each month.
import type { Obligation } from "./calendar";
import type { Period } from "./dates";
import { addMonths } from "./dates";
import { formatPln, type Grosze } from "./money";

export interface Anomaly { kind: string; period: Period; before: Grosze; now: Grosze; pct: number; text: string }

/**
 * Each sum that moved more than `pct` percent and more than `minGr` from the same kind's month before.
 * A sum that starts from 0 counts as a jump too. Rows with no period or no amount are skipped.
 */
export function anomalies(rows: Obligation[], pct = 30, minGr = 10_000): Anomaly[] {
  const by = new Map<string, Grosze>();
  for (const r of rows) if (r.period && r.amount !== undefined) by.set(`${r.kind}|${r.period}`, r.amount);
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (!r.period || r.amount === undefined) continue;
    const before = by.get(`${r.kind}|${addMonths(r.period, -1)}`);
    if (before === undefined) continue;
    const d = r.amount - before;
    if (Math.abs(d) <= minGr) continue;
    const p = before === 0 ? Infinity : Math.round((d * 100) / Math.abs(before));
    if (Math.abs(p) <= pct) continue;
    const sign = p === Infinity ? "new" : `${p > 0 ? "+" : ""}${p}%`;
    out.push({ kind: r.kind, period: r.period, before, now: r.amount, pct: p,
      text: `${r.kind} ${r.period}: ${formatPln(before)} → ${formatPln(r.amount)} zł (${sign})` });
  }
  return out;
}

/** What you confirm for each closed month before you file (plan: liability layer 2). */
export const MONTH_CHECKLIST: readonly string[] = [
  "Each sales invoice of the month has its KSeF number.",
  "Each cost of the month is in the books: from KSeF, by mail, and paid by card.",
  "`due` shows no DIFF against the provider for the month.",
  "You know why each alert above happened (or there is none).",
  "Each tax and ZUS payment of last month left the bank account.",
  "e-Urząd Skarbowy and eZUS show no debt you did not expect.",
];
