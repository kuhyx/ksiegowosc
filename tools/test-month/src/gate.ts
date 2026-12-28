// The cutover gate: could you leave the provider? No network, no files: the CLI (gate-cli.ts) and the
// app's server feed it. Each point says ok or what is missing.
//   1. 3 closed months in a row where our FA(3) XML, JPK VAT, PIT-5, ZUS, DRA and KPiR equal the provider's;
//   2. our PIT-36 of the first year is filed (you confirm it, the app notes the day);
//   3. one whole month went through both test servers (a test-month report with ok: true);
//   4. a restore from backup was tested in the last 40 days and lost no file;
//   5. the firm's bank account outlives the provider: an account that comes with a provider may close when you leave, so
//      the invoices should name an account in another bank (or you confirm that you keep that account).
import type { IsoDate, Period } from "@ksiegowosc/domain";
import type { Check } from "./month";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";

export type MonthState = "clean" | "diff" | "pending";
export interface MonthCheck { period: Period; state: MonthState; checks: Check[] }
export interface TestRun { period: Period; when: string; ok: boolean }
export interface RestoreRun { when: string; files: number; missing: number }
/** Days you noted by hand: the PIT-36 compared, the bank account kept; then the notice to the provider and the clean-up after it
 * (the app's "Odejście od biura", apps/server/src/leave-route.ts). */
export interface Confirms { pit36?: IsoDate; bank?: IsoDate; cancelled?: IsoDate; upl1?: IsoDate; pel?: IsoDate; ksef?: IsoDate; officeBank?: IsoDate; cleaned?: IsoDate }
export interface GatePoint { n: number; what: string; ok: boolean; optional?: boolean; detail: string }

export const NOT_IN_PROVIDER = "not in the provider";
/** A check we can not make before you add something (e.g. the PESEL in tax.json): pending, not a DIFF. */
export const NEEDS_YOU = "needs your input";
const PENDING = [NOT_IN_PROVIDER, NEEDS_YOU];

/** pending: the provider has not filed or paid it yet, or you must add data first; diff: a sum or a file differs. */
export function monthState(checks: Check[]): MonthState {
  const bad = checks.filter((c) => !c.ok);
  if (bad.some((c) => !PENDING.includes(c.theirs))) return "diff";
  return bad.length ? "pending" : "clean";
}

/** Clean months in a row, ending with the newest month that the provider has fully done. */
export function cleanStreak(months: MonthCheck[]): Period[] {
  const ms = [...months].sort((a, b) => (a.period < b.period ? 1 : -1));
  let i = 0;
  while (i < ms.length && ms[i]!.state === "pending") i++;
  const out: Period[] = [];
  for (; i < ms.length && ms[i]!.state === "clean"; i++) out.push(ms[i]!.period);
  return out.reverse();
}

const daysBetween = (a: string, b: string) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000;

export function gatePoints(x: { months: MonthCheck[]; runs: TestRun[]; restore?: RestoreRun; confirms: Confirms; today: IsoDate; firstYear: number; firmBank?: string }): GatePoint[] {
  const streak = cleanStreak(x.months), diffs = x.months.filter((m) => m.state === "diff").map((m) => m.period);
  const needs = [...new Set(x.months.flatMap((m) => m.checks.filter((c) => !c.ok && c.theirs === NEEDS_YOU).map((c) => c.ours)))];
  const good = x.runs.filter((r) => r.ok).sort((a, b) => (a.when < b.when ? 1 : -1))[0];
  const r = x.restore, restoreAge = r ? daysBetween(r.when, x.today) : Infinity;
  const pitDue = `${x.firstYear + 1}-04-30`;
  return [
    { n: 1, what: "3 clean months in a row vs the provider", ok: streak.length >= 3,
      detail: `${streak.length ? `clean in a row: ${streak.join(", ")}` : "no clean months in a row yet"}`
        + `${diffs.length ? `; DIFF in ${diffs.join(", ")}` : ""}${needs.length ? `; waiting for you: ${needs.join("; ")}` : ""}` },
    { n: 2, what: `PIT-36 ${x.firstYear} filed (ours)`, ok: !!x.confirms.pit36,
      detail: x.confirms.pit36 ? `you confirmed it on ${x.confirms.pit36}`
        : `file ours by ${pitDue} (app: Koniec roku > PIT-36 za ${x.firstYear}), then gate-cli.ts confirm pit36` },
    { n: 3, what: "a whole month on both test servers", ok: !!good,
      detail: good ? `${good.period} ran OK on ${good.when.slice(0, 10)}` : "run: bun tools/test-month/src/cli.ts run" },
    { n: 4, what: "a restore test in the last 40 days, no file lost", ok: !!r && r.missing === 0 && restoreAge <= 40,
      detail: !r ? "none yet: bun tools/backup/src/cli.ts restore-test"
        : `${r.when.slice(0, 10)}: ${r.files} files, ${r.missing} missing${restoreAge > 40 ? " (too old)" : ""}` },
    { n: 5, what: "the firm's bank account outlives the provider", ok: !!x.confirms.bank || (!!x.firmBank && !x.firmBank.toLowerCase().includes(PROVIDER.name.toLowerCase())),
      detail: x.confirms.bank ? `you confirmed it on ${x.confirms.bank}`
        : x.firmBank && !x.firmBank.toLowerCase().includes(PROVIDER.name.toLowerCase()) ? `the invoices name ${x.firmBank}`
        : `the invoices name ${x.firmBank ?? "no bank"}: an account that comes with a provider may close when you leave. run: ksiegowosc bank switch`
          + " (a firm account elsewhere, CEIDG, your client; docs/bank.md); or, if you keep that account: gate-cli.ts confirm bank" },
  ];
}

export const gateOpen = (ps: GatePoint[]) => ps.every((p) => p.ok || p.optional);

export function formatGate(ps: GatePoint[]): string {
  const lines = ps.map((p) => `${p.ok ? "OK  " : p.optional ? "opt " : "NO  "} ${p.n}. ${p.what}\n      ${p.detail}`);
  return `${lines.join("\n")}\n\n${gateOpen(ps) ? "The gate is open: you may plan the switch (GO_LIVE needs your own change)." : "The gate is closed: stay on the provider."}`;
}
