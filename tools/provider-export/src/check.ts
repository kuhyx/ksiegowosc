// `cli.ts check [YYYY-MM] [ok]`: the alerts for a closed month and the checklist you confirm (plan: layer 2).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MONTH_CHECKLIST, addMonths, anomalies, type IsoDate, type Obligation, type Period } from "@ksiegowosc/domain";

export type Confirmed = Record<Period, IsoDate>;

export function readConfirmed(file: string): Confirmed {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

export interface MonthReport { period: Period; alerts: string[]; checklist: readonly string[]; confirmed?: IsoDate }

/** The alerts and checklist for `period` (default: last month). With ok=true, also records today as the day you confirmed it. */
export function monthReport(rows: Obligation[], today: IsoDate, confirmed: Confirmed, period?: string, ok = false):
  { report: MonthReport; confirmed: Confirmed } {
  const p = period ?? addMonths(today.slice(0, 7), -1);
  if (!/^\d{4}-\d{2}$/.test(p)) throw new Error(`give the month as YYYY-MM, got ${JSON.stringify(p)}`);
  if (p >= today.slice(0, 7)) throw new Error(`${p} has not ended yet`);
  const next = ok ? { ...confirmed, [p]: today } : confirmed;
  const alerts = anomalies(rows).filter((a) => a.period === p).map((a) => a.text);
  return { report: { period: p, alerts, checklist: MONTH_CHECKLIST, ...(next[p] ? { confirmed: next[p] } : {}) }, confirmed: next };
}

/** The same report as text for the CLI. */
export function monthCheck(rows: Obligation[], today: IsoDate, confirmed: Confirmed, period?: string, ok = false):
  { text: string; confirmed: Confirmed } {
  const { report: r, confirmed: next } = monthReport(rows, today, confirmed, period, ok);
  const lines = [
    `month ${r.period}`,
    r.alerts.length ? "alerts (more than 30% and 100 zł from the month before):" : "alerts: none",
    ...r.alerts.map((a) => `  ${a}`),
    "checklist:",
    ...r.checklist.map((c, i) => `  ${i + 1}. ${c}`),
    r.confirmed ? `confirmed on ${r.confirmed}` : `not confirmed: when each point holds, run \`cli.ts check ${r.period} ok\``,
  ];
  return { text: lines.join("\n"), confirmed: next };
}

export function saveConfirmed(file: string, c: Confirmed) {
  writeFileSync(file, JSON.stringify(c, null, 2) + "\n", { mode: 0o600 });
}
