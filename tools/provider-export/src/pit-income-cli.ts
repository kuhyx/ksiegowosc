#!/usr/bin/env bun
// `ksiegowosc pit-income [YEAR] [AMOUNT|none]`: puts the przychód of your PIT for YEAR into tax.json "pitIncome"
// (pit-income.ts; docs/jpk-year.md). With no AMOUNT it reads the return from ~/Downloads (XML, else PDF). If none
// is there, it opens e-Urząd Skarbowy and waits for you to download it. Your PESEL stays unshown.
import { chmodSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type PitIncome, fromPdfText, fromXml, neededYear, withPitIncome } from "./pit-income";
import { SETTINGS } from "./snapshot";

export interface PitIncomeDeps {
  /** Where the browser saves: ~/Downloads. */
  downloads: string;
  /** tax.json. */
  settings: string;
  /** YYYY-MM-DD in Warsaw. */
  today: string;
  log: (s: string) => void;
  open: (url: string) => void;
  /** `pdftotext -layout` of a file. */
  pdfToText: (file: string) => string;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
}
type Opener = (cmd: string[], o: { stdout: "ignore"; stderr: "ignore" }) => { unref(): void };

const EUS = "https://www.podatki.gov.pl/e-urzad-skarbowy/";
export const xdgOpen = (u: string, spawn: Opener = Bun.spawn) => void spawn(["xdg-open", u], { stdout: "ignore", stderr: "ignore" }).unref();
export const pdfToText = (file: string): string => Bun.spawnSync(["pdftotext", "-layout", file, "-"]).stdout.toString();

function me(d: PitIncomeDeps): string {
  try {
    return String(JSON.parse(readFileSync(d.settings, "utf8")).pesel ?? "");
  } catch {
    return "";
  }
}

/** The return for `year` in a file (.xml, else .pdf: findReturn passes no other), or undefined. */
function readReturn(d: PitIncomeDeps, file: string, year: number): PitIncome | undefined {
  try {
    const r = /\.xml$/i.test(file) ? fromXml(readFileSync(file, "utf8"), me(d)) : fromPdfText(d.pdfToText(file));
    return r?.year === year ? r : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The return for `year` in Downloads changed after `since` (ms): a korekta before a first return, then the newest
 * file. Several forms for one year (PIT-37 and PIT-38): any one of them signs, never their sum (MF); PIT-38 and the
 * other forms without a box map are skipped, so a PIT-37 or PIT-36 is taken.
 */
function findReturn(d: PitIncomeDeps, year: number, since = 0): { file: string; r: PitIncome } | undefined {
  if (!existsSync(d.downloads)) return undefined;
  const found = readdirSync(d.downloads).filter((f) => /\.(xml|pdf)$/i.test(f)).map((f) => join(d.downloads, f))
    .map((f) => ({ file: f, t: statSync(f).mtimeMs })).filter((x) => x.t > since)
    .flatMap(({ file, t }) => { const r = readReturn(d, file, year); return r ? [{ file, t, r }] : []; });
  found.sort((a, b) => Number(b.r.korekta) - Number(a.r.korekta) || b.t - a.t);
  return found[0] && { file: found[0].file, r: found[0].r };
}

function save(d: PitIncomeDeps, year: number, amount: string, from: string) {
  const before = existsSync(d.settings) ? readFileSync(d.settings, "utf8") : "";
  writeFileSync(d.settings, withPitIncome(before, year, amount), { mode: 0o600 });
  chmodSync(d.settings, 0o600);
  d.log(`saved "pitIncome": {"${year}": "${JSON.parse(readFileSync(d.settings, "utf8")).pitIncome[year]}"} in ${d.settings} (${from})`);
}

function saveFound(d: PitIncomeDeps, year: number, x: { file: string; r: PitIncome }) {
  const { r } = x;
  save(d, year, r.amount, `${r.form}${r.korekta ? " korekta" : ""}, box ${r.box}${r.spouse ? " (you as the spouse)" : ""}, ${x.file}`);
}

export async function run(argv: string[], deps: Partial<PitIncomeDeps> = {}): Promise<number> {
  const d: PitIncomeDeps = {
    downloads: join(homedir(), "Downloads"), settings: SETTINGS, today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }),
    log: console.log, open: xdgOpen, pdfToText, sleep: Bun.sleep, now: Date.now, ...deps,
  };
  const args = [...argv];
  const year = /^\d{4}$/.test(args[0] ?? "") ? Number(args.shift()) : neededYear(d.today);
  const typed = args[0];
  if (typed !== undefined) {
    save(d, year, typed === "none" ? "0" : typed, typed === "none" ? "no PIT filed for that year" : "typed");
    return 0;
  }
  const found = findReturn(d, year);
  if (found) {
    saveFound(d, year, found);
    return 0;
  }
  d.log([
    `No PIT for ${year} in ${d.downloads}. Opening e-Urząd Skarbowy:`,
    "  1. Log in (Profil Zaufany, your bank, or the e-dowód).",
    `  2. Open your filed documents and find the PIT for ${year} (the korekta, if you made one).`,
    "  3. Download it, as XML if offered, else PDF. Save it to Downloads.",
    "I watch Downloads for 30 minutes and save the sum myself. Ctrl+C stops.",
    `No PIT filed for ${year}? Run: ksiegowosc pit-income ${year} none`,
  ].join("\n"));
  d.open(EUS);
  const start = d.now() - 5_000;
  while (d.now() - start < 30 * 60_000) {
    await d.sleep(3_000);
    const f = findReturn(d, year, start);
    if (f) {
      saveFound(d, year, f);
      return 0;
    }
  }
  d.log(`Nothing read in 30 minutes. If the file is there, type the sum from the RAZEM row of your income\n`
    + `(PIT-37: box 85; PIT-36: box 135): ksiegowosc pit-income ${year} 123456.78`);
  return 1;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
