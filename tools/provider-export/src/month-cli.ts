#!/usr/bin/env bun
// ksiegowosc month: the month's ZUS and tax round in one command (docs/dra-kedu.md, "Each month").
// 1. fresh books from the provider (when the snapshot is a day old); 2. the DRA for last month, checked against the
// ZUS schema, copied to ~/Downloads; 3. eZUS opens; 4. the transfers, with a QR code for ZUS and its account
// in the clipboard. eZUS and the bank have no API for us: the send and the payment stay with you.
// With "draFiledBy": "accountant" in tax.json, steps 2-3 only keep the DRA PDFs from eZUS and check their sums.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ensureKeduXsd } from "@ksiegowosc/xml/xsd";
import { openRows, dueRows } from "./due";
import { formatTransfers, payIds, transfers } from "./pay";
import { isStale } from "./remind";
import { latestSnapshot, loadBooks, loadSettings, readJson } from "./snapshot";
import { formatPln } from "@ksiegowosc/domain";
import { draFor } from "./dra";
import { compareDra, filedDraName, parseFiledDra, transferQr } from "./month";

/** A local program, waited for. */
export type Spawn = (cmd: string[], o?: { stdin?: Buffer; stdout?: "pipe" | "inherit"; stderr?: "pipe" | "inherit" }) =>
  { exitCode: number | null; stdout: { toString(): string }; stderr: { toString(): string } };
type Opener = (cmd: string[], o: { stdout: "ignore"; stderr: "ignore" }) => { unref(): void };

const CLI = join(import.meta.dir, "cli.ts");
export const spawnSync: Spawn = (cmd, o) => {
  const r = Bun.spawnSync(cmd, o);
  return { exitCode: r.exitCode, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};
/** `bun cli.ts ARGS` on the terminal (export: GET from the provider; dra: the DRA file). */
export const runCli = (args: string[], spawn: Spawn = spawnSync) => spawn(["bun", CLI, ...args], { stdout: "inherit", stderr: "inherit" }).exitCode;
export const xdgOpen = (u: string, spawn: Opener = Bun.spawn) => void spawn(["xdg-open", u], { stdout: "ignore", stderr: "ignore" }).unref();

export interface MonthDeps {
  home: string;
  /** YYYY-MM-DD in Warsaw. */
  today: string;
  now: () => number;
  log: (s: string) => void;
  err: (s: string) => void;
  cli: (args: string[]) => number | null;
  open: (url: string) => void;
  spawn: Spawn;
  which: (bin: string) => string | null;
  keduXsd: () => Promise<string>;
  /** GET to NBP for a cost in a foreign currency. */
  fetch: Parameters<typeof loadBooks>[2];
  /** Temp folders where the browser may keep an opened PDF. */
  temps: (string | undefined)[];
}

export async function run(_argv: string[] = [], deps: Partial<MonthDeps> = {}): Promise<number> {
  const d: MonthDeps = {
    home: homedir(), today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }), now: Date.now,
    log: console.log, err: console.error, cli: runCli, open: xdgOpen, spawn: spawnSync, which: Bun.which, keduXsd: ensureKeduXsd,
    fetch, temps: [process.env.TMPDIR, "/tmp"], ...deps,
  };
  const { home, log, today } = d;
  const DATA = join(home, ".local/share/ksiegowosc/provider"), DRA = join(home, ".local/share/ksiegowosc/dra");
  const MANUAL = join(home, ".local/share/ksiegowosc/provider-manual");

  log("== 1. books");
  if (isStale(existsSync(DATA) ? readdirSync(DATA) : [], d.now()) && d.cli(["export"]) !== 0) log("The provider not reachable: the last snapshot is used");

  log("\n== 2. ZUS DRA for last month");
  const s = loadSettings(join(home, ".config/ksiegowosc/tax.json"), latestSnapshot(DATA)), byAccountant = s.draFiledBy === "accountant";
  if (d.cli(["dra"]) !== 0) return 1;
  const xml = readdirSync(DRA).filter((n) => n.endsWith(".xml")).map((n) => join(DRA, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]!;
  const period = xml.split("/").pop()!.replace(/\.xml$/, "");
  const v = d.spawn(["xmllint", "--noout", "--schema", await d.keduXsd(), xml], { stderr: "pipe" });
  if (v.exitCode !== 0) return (d.err(`the DRA fails the ZUS schema; don't send it:\n${v.stderr.toString().slice(0, 600)}`), 1);
  const dir = latestSnapshot(DATA)!, books = await loadBooks(dir, s.firmStart, d.fetch, join(home, ".cache/ksiegowosc/nbp.json"));

  if (byAccountant) {
    log(`passes the ZUS schema (KEDU 5.7). Your accountant sends the DRA (tax.json "draFiledBy"), so ours is only the check:`);
    // eZUS's DRA PDFs: an opened one may sit in the browser's temp folder (mozilla_*) until it closes; a saved one in ~/Downloads.
    const temps = d.temps.filter((t): t is string => !!t && existsSync(t))
      .flatMap((t) => readdirSync(t).filter((n) => n.startsWith("mozilla_")).map((n) => join(t, n)));
    mkdirSync(MANUAL, { recursive: true, mode: 0o700 });
    for (const t of [...new Set([...temps, join(home, "Downloads")])]) {
      for (const n of existsSync(t) ? readdirSync(t) : []) {
        const to = filedDraName(n);
        if (to && !existsSync(join(MANUAL, to))) (copyFileSync(join(t, n), join(MANUAL, to)), chmodSync(join(MANUAL, to), 0o600), log(`kept ${n} as ${MANUAL}/${to}`));
      }
    }
    const pln = (g: number) => formatPln(g as never);
    const filed = readdirSync(MANUAL).filter((n) => /^zus-dra-.*-filed\.pdf$/.test(n)).sort().flatMap((n) => {
      const t = d.spawn(["pdftotext", "-layout", join(MANUAL, n), "-"], { stdout: "pipe" });
      const f = t.exitCode === 0 ? parseFiledDra(t.stdout.toString()) : undefined;
      return f ? [f] : (log(`${n}: can't read it (is pdftotext there?)`), []);
    });
    for (const f of filed) {
      let ours: { health: number; toPay: number } | undefined;
      try { ours = draFor(books, readJson(dir, "zus_rows.json"), readJson(dir, "account.json"), s, today, f.period).sums; } catch {}
      log(compareDra(f, ours, pln));
    }
    if (!filed.some((f) => f.period === period)) {
      log(`\nThe DRA for ${period} isn't here yet. When eZUS shows it (Płatnik > Dokumenty, usually by the 20th),
open its PDF (or save it to ~/Downloads) and run \`ksiegowosc month\` again: it keeps the PDF and checks the sum.`);
      d.open("https://www.zus.pl/portal/logowanie.npi");
    }
  } else {
    const dl = join(home, "Downloads", `DRA-${period}.xml`);
    copyFileSync(xml, dl);
    log(`passes the ZUS schema (KEDU 5.7); copy for eZUS: ${dl}`);
    log("\n== 3. eZUS (opens now)");
    log("Log in > Płatnik > Dokumenty > Importuj > pick that file > check the sum > Podpisz > Wyślij.");
    log(`If an accountant sends your DRA, don't send this one (a second one is a correction): set "draFiledBy": "accountant" in tax.json.`);
    d.open("https://www.zus.pl/portal/logowanie.npi");
  }

  log(`\n== ${byAccountant ? 3 : 4}. pay (open dues, not yet paid in the provider)`);
  const inf = { saf: readJson(dir, "jpk_files.json"), pit: readJson(dir, "pit_rows.json"), zus: readJson(dir, "zus_rows.json") };
  const ts = transfers(openRows(dueRows(books, inf, s, today, 45), today), payIds(readJson(dir, "account.json"), s));
  log(ts.length ? formatTransfers(ts) : "nothing to pay");
  const zus = ts.find((t) => transferQr(t));
  if (zus) {
    log(`\nZUS ${zus.what}: scan this in the bank app, or paste the account (it is in the clipboard):`);
    d.spawn(["qrencode", "-t", "ANSIUTF8", "-m", "2", transferQr(zus)!], { stdout: "inherit" });
    if (d.which("xclip")) d.spawn(["xclip", "-selection", "clipboard"], { stdin: Buffer.from(zus.account.replace(/\s/g, "")) });
  }
  if (ts.some((t) => t.tax)) log("\nTax: in your bank pick Przelew podatkowy and copy the form fields shown above (a QR code can't carry them).");
  log("\nAfter paying: `ksiegowosc bank import` (it fetches from the bank once `ksiegowosc bank link` is done, else it opens the bank's page for a CSV).");
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
