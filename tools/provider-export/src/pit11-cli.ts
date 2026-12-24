#!/usr/bin/env bun
// `ksiegowosc pit11`: reads each PIT-11 in ~/Downloads and in the phone's folder into tax.json "jobs" (pit11-sync.ts).
// When none is new, it opens e-Urząd Skarbowy and waits 30 minutes for you to download it. The app does the same
// by itself before each PIT-36 preview, so this is only for when you sit at the PC.
import { homedir } from "node:os";
import { join } from "node:path";
import { pdfToText, xdgOpen } from "./pit-income-cli";
import { type Pit11Sync, syncPit11 } from "./pit11-sync";
import { SETTINGS } from "./snapshot";

export interface Pit11CliDeps extends Pit11Sync {
  log: (s: string) => void;
  open: (url: string) => void;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
}

const EUS = "https://www.podatki.gov.pl/e-urzad-skarbowy/";

export function defaultDirs(home = homedir()): string[] {
  return [join(home, "Downloads"), join(home, ".local/share/ksiegowosc/documents/z-telefonu")];
}

function said(d: Pit11CliDeps, xs: ReturnType<typeof syncPit11>) {
  for (const { file, p } of xs) {
    d.log(`saved the PIT-11 ${p.year}${p.korekta ? " (korekta)" : ""} of ${p.payer}: przychód ${p.pay}, koszty ${p.costs}, `
      + `ZUS ${p.socialZus}, zaliczka ${p.advance} zł (${file})`);
    if (p.free !== "0.00") d.log(`  it also shows ${p.free} zł tax-free (ulga dla młodych or for the retired): left out of the tax base`);
  }
}

export async function run(deps: Partial<Pit11CliDeps> = {}): Promise<number> {
  const d: Pit11CliDeps = {
    dirs: defaultDirs(), settings: SETTINGS, pdfToText, log: console.log, open: xdgOpen, sleep: Bun.sleep, now: Date.now, ...deps,
  };
  const now = syncPit11(d);
  if (now.length) return said(d, now), 0;
  d.log([
    `No new PIT-11 in ${d.dirs.join(" or ")}. Opening e-Urząd Skarbowy:`,
    "  1. Log in (Profil Zaufany, your bank, or the e-dowód).",
    "  2. Open Dokumenty > Informacje od płatników (PIT-11), from about 15 February.",
    "  3. Download it, as XML if offered, else PDF, to Downloads (or send it from the phone: Dokumenty firmy).",
    "I watch for 30 minutes and save its sums in tax.json myself. Ctrl+C stops.",
  ].join("\n"));
  d.open(EUS);
  const start = d.now() - 5_000;
  while (d.now() - start < 30 * 60_000) {
    await d.sleep(3_000);
    const got = syncPit11(d, start);
    if (got.length) return said(d, got), 0;
  }
  d.log("Nothing read in 30 minutes. The app reads the file by itself whenever it lands there.");
  return 1;
}

if (import.meta.main) process.exit(await run());
