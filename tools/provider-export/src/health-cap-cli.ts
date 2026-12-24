#!/usr/bin/env bun
// ksiegowosc health-cap          look up this and next year's 19% health cap on api.sejm.gov.pl now (health-cap.ts)
// ksiegowosc health-cap quiet    the daily timer: at most every 3 days, only while a cap is missing from the table;
//                                writes the news to ~/.local/share/ksiegowosc/health-cap/note.txt for `remind`
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { formatPln, HEALTH_CAP_19 } from "@ksiegowosc/domain";
import { capNote, findCapNotice, yearsToCheck, type Get, type PdfText } from "./health-cap";

/** Runs a local program and hands back its exit code and output. */
export type Spawn = (cmd: string[]) => { exitCode: number | null; stdout: { toString(): string } };

export const pdfText = (pdf: Uint8Array, spawn: Spawn = (cmd) => Bun.spawnSync(cmd)): string => {
  const d = mkdtempSync(join(tmpdir(), "health-cap-"));
  try {
    writeFileSync(join(d, "a.pdf"), pdf);
    const r = spawn(["pdftotext", "-layout", join(d, "a.pdf"), "-"]);
    if (r.exitCode !== 0) throw new Error("pdftotext failed (poppler-utils installed?)");
    return r.stdout.toString();
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const sejmGet: Get = (url) => fetch(url, { redirect: "error", headers: { accept: "application/json, application/pdf" } });

export interface HealthCapDeps {
  home: string;
  /** YYYY-MM-DD in Warsaw. */
  today: string;
  get: Get;
  pdfText: PdfText;
  log: (s: string) => void;
}

async function notes(years: number[], d: HealthCapDeps): Promise<{ lines: string[]; failed: boolean }> {
  const lines: string[] = [];
  let failed = false;
  for (const y of years) {
    try {
      const n = await findCapNotice(y, d.get, d.pdfText);
      const note = capNote(y, n, d.today);
      if (note) lines.push(note);
      else if (n) lines.push(`ok   health cap ${y}: ${formatPln(n.amount)} zł (${n.cite}), the same in the tool`);
      else lines.push(`     health cap ${y}: not out yet on api.sejm.gov.pl (it comes in November)`);
    } catch (e) {
      failed = true;
      lines.push(`WARN health cap ${y}: can't check now (${(e as Error).message})`);
    }
  }
  return { lines, failed };
}

export async function run(argv: string[], deps: Partial<HealthCapDeps> = {}): Promise<number> {
  const d: HealthCapDeps = {
    home: homedir(), today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }),
    get: sejmGet, pdfText: (pdf) => pdfText(pdf), log: console.log, ...deps,
  };
  const DIR = join(d.home, ".local/share/ksiegowosc/health-cap");
  const NOTE = join(DIR, "note.txt"), STATE = join(DIR, "state.json");
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  if (argv[0] === "quiet") {
    const years = yearsToCheck(d.today);
    const last = existsSync(STATE) ? String(JSON.parse(readFileSync(STATE, "utf8")).checked ?? "") : "";
    if (!years.length) rmSync(NOTE, { force: true });
    else if (!last || (Date.parse(d.today) - Date.parse(last)) / 86_400_000 >= 3) {
      const { lines, failed } = await notes(years, d);
      const keep = lines.filter((l) => /^(NEW|WARN) /.test(l) && !/can't check now/.test(l));
      if (keep.length) writeFileSync(NOTE, keep.join("\n") + "\n");
      else if (!failed) rmSync(NOTE, { force: true });
      // A refusal is tried again tomorrow; a clean check rests 3 days.
      if (!failed) writeFileSync(STATE, JSON.stringify({ checked: d.today }) + "\n");
    }
  } else {
    const y = Number(d.today.slice(0, 4));
    const known = Object.entries(HEALTH_CAP_19).map(([k, v]) => `${k}: ${formatPln(v)}`).join(", ");
    d.log(`the tool's 19% health caps (zł): ${known}`);
    const { lines } = await notes([y, y + 1], d);
    d.log(lines.join("\n"));
  }
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
