#!/usr/bin/env bun
// The cutover gate from the newest provider snapshot and the saved runs (gate.ts; docs/test-month.md). No network.
//   bun tools/test-month/src/gate-cli.ts                   each point, OK or what is missing; month by month
//   bun tools/test-month/src/gate-cli.ts confirm pit36     you filed our PIT-36 of the first year
//   bun tools/test-month/src/gate-cli.ts confirm bank      the firm keeps a bank account after the provider
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type IsoDate, type Period, addMonths, formatPln, periodOf } from "@ksiegowosc/domain";
import { draFor } from "@ksiegowosc/provider-export/dra";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { type Settings, SETTINGS, SNAPSHOTS, latestSnapshot, loadBooks, loadSettings, readJson } from "@ksiegowosc/provider-export/snapshot";
import { buildFa3 } from "@ksiegowosc/xml";
import { type Confirms, type MonthCheck, NEEDS_YOU, NOT_IN_PROVIDER, type RestoreRun, type TestRun, formatGate, gatePoints, monthState } from "./gate";
import { type Check, formatChecks, providerChecks, monthsFrom } from "./month";

/* eslint-disable @typescript-eslint/no-explicit-any */
const SHARE = join(homedir(), ".local/share/ksiegowosc");
export const CONFIRMS = join(homedir(), ".config/ksiegowosc/gate.json");
export const RESTORE_LOG = join(SHARE, "restore-test.json");
const COMPANY = join(homedir(), ".config/ksiegowosc/company.json");

/** Our FA(3) for each invoice of the month against the XML the provider sent to KSeF (P_18 aside, faktury-ksef.md). */
function fa3Checks(dir: string, period: Period, COMPANY: string): Check[] {
  if (!existsSync(COMPANY)) return [{ what: `FA(3) ${period}`, ours: "no company.json", theirs: "-", ok: false }];
  const seller = JSON.parse(readFileSync(COMPANY, "utf8"));
  const [y, m] = period.split("-");
  return readJson(dir, "invoices-full.json").filter((i) => String(i.number).endsWith(`/${m}/${y}`)).map((i) => {
    const f = join(dir, "ksef-xml", `${String(i.number).replace(/[^\w.-]+/g, "_")}.xml`);
    if (!existsSync(f)) return { what: `FA(3) ${i.number}`, ours: "built", theirs: NOT_IN_PROVIDER, ok: false };
    const theirs = readFileSync(f, "utf8");
    const at = /<tns:DataWytworzeniaFa>([^<]+)</.exec(theirs)?.[1] ?? "";
    const p18 = /<tns:P_18>(\d)</.exec(theirs)?.[1] === "1";
    // SystemInfo names the program that wrote the XML, not the invoice: take theirs, so the repo needs no provider name.
    const sys = /<tns:SystemInfo>([^<]*)</.exec(theirs)?.[1];
    const same = buildFa3({ ...fa3FromProvider(i, seller, at, p18), ...(sys !== undefined ? { systemInfo: sys } : {}) }) === theirs;
    return { what: `FA(3) ${i.number}`, ours: same ? "same XML" : "XML differs", theirs: "KSeF copy", ok: same };
  });
}

/** Where the gate reads its notes; a test points them at a temp dir. */
export interface GatePaths { share?: string; confirms?: string; restoreLog?: string; company?: string }

export async function gateData(dir: string, s: Settings, today: IsoDate, paths: GatePaths = {}) {
  const { share = SHARE, confirms: CONFIRMS_FILE = CONFIRMS, restoreLog = RESTORE_LOG, company: COMPANY_FILE = COMPANY } = paths;
  const books = await loadBooks(dir, s.firmStart);
  const inf = { saf: readJson(dir, "saf_v7_files.json"), pit: readJson(dir, "income_taxes.json"), zus: readJson(dir, "insurance_fees.json"), books: readJson(dir, "books.json") };
  const months: MonthCheck[] = monthsFrom(periodOf(s.firmStart), addMonths(periodOf(today), -1)).map((p) => {
    const checks = [...providerChecks(books, inf, s, p), ...fa3Checks(dir, p, COMPANY_FILE)];
    try {
      const d = draFor(books, inf.zus, readJson(dir, "account.json"), s, today, p);
      checks.push({ what: `DRA ${p}`, ours: formatPln(d.sums.toPay), theirs: d.provider ? formatPln(d.provider.sum) : NOT_IN_PROVIDER, ok: !!d.provider?.same });
    } catch (e) {
      const m = (e as Error).message;
      checks.push(/PESEL/.test(m) ? { what: `DRA ${p}`, ours: 'add "pesel" to ~/.config/ksiegowosc/tax.json for the DRA', theirs: NEEDS_YOU, ok: false }
        : { what: `DRA ${p}`, ours: `cannot build: ${m}`, theirs: "-", ok: false });
    }
    return { period: p, state: monthState(checks), checks };
  });
  const runs: TestRun[] = [];
  const tm = join(share, "test-month");
  for (const p of existsSync(tm) ? readdirSync(tm) : []) {
    for (const w of readdirSync(join(tm, p))) {
      const f = join(tm, p, w, "report.json");
      if (existsSync(f)) runs.push({ period: p as Period, when: w.slice(0, 10), ok: JSON.parse(readFileSync(f, "utf8")).ok === true });
    }
  }
  const restore: RestoreRun | undefined = existsSync(restoreLog) ? JSON.parse(readFileSync(restoreLog, "utf8")) : undefined;
  const confirms: Confirms = existsSync(CONFIRMS_FILE) ? JSON.parse(readFileSync(CONFIRMS_FILE, "utf8")) : {};
  const company = existsSync(COMPANY_FILE) ? JSON.parse(readFileSync(COMPANY_FILE, "utf8")) : {};
  const firmBank = company.bankName || (readJson(dir, "invoices.json") as { bank_name?: string; invoice_date?: string }[])
    .filter((i) => i.bank_name).sort((a, b) => String(b.invoice_date).localeCompare(String(a.invoice_date)))[0]?.bank_name;
  const points = gatePoints({ months, runs, restore, confirms, today, firstYear: Number(s.firmStart.slice(0, 4)), firmBank });
  return { months, points };
}

/** What a test swaps out: the day, the output, the paths (snapshots, tax.json and the gate's notes). */
export interface Deps extends GatePaths { today?: IsoDate; log?: (m: string) => void; snapshots?: string; settings?: string }

export async function run(argv: string[], d: Deps = {}): Promise<number> {
  const today = d.today ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date()) as IsoDate;
  const log = d.log ?? console.log, confirmsFile = d.confirms ?? CONFIRMS;
  const [cmd, what] = argv;
  if (cmd === "confirm") {
    if (what !== "pit36" && what !== "bank") throw new Error("confirm pit36 | confirm bank");
    const c: Confirms = existsSync(confirmsFile) ? JSON.parse(readFileSync(confirmsFile, "utf8")) : {};
    writeFileSync(confirmsFile, JSON.stringify({ ...c, [what]: today }, null, 2), { mode: 0o600 });
    log(`noted: ${what} on ${today}`);
    return 0;
  }
  const dir = latestSnapshot(d.snapshots ?? SNAPSHOTS);
  if (!dir) throw new Error("no snapshot: run `bun tools/provider-export/src/cli.ts export` first");
  const { months, points } = await gateData(dir, loadSettings(d.settings ?? SETTINGS, latestSnapshot(d.snapshots ?? SNAPSHOTS)), today, d);
  for (const m of months) log(`\n${m.period}: ${m.state.toUpperCase()}\n${formatChecks(m.checks)}`);
  log(`\nbooks from ${dir}\n\n${formatGate(points)}`);
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
