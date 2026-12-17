// `cli.ts archive` and `cli.ts archive-manual`: the full copy of the provider before you stop paying (archive.ts).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { renderPdf } from "../../invoice/src/pdf";
import type { ProviderClient } from "./client";
import { archiveAll, manualChecklist, sweepDownloads } from "./archive";
import { PROVIDER } from "./provider";

/** What `archiveCmd` reaches outside itself; tests pass fakes. */
export interface ArchiveCliDeps {
  home: string;
  now: () => Date;
  log: (s: string) => void;
  which: (bin: string) => string | null;
  /** The download folder `xdg-user-dir` names; throws when the tool is missing. */
  xdgDownload: () => string;
  /** Start a program detached from this one (the browser). */
  open: (bin: string, args: string[]) => void;
  sleep: (ms: number) => Promise<void>;
  pdf: (html: string, out: string) => void;
}

export const archiveCliDefaults = (): ArchiveCliDeps => ({
  home: homedir(),
  now: () => new Date(),
  log: (s) => console.log(s),
  which: (b) => Bun.which(b),
  xdgDownload: () => execFileSync("xdg-user-dir", ["DOWNLOAD"], { encoding: "utf8" }).trim(),
  open: (bin, args) => spawn(bin, args, { detached: true, stdio: "ignore" }).unref(),
  sleep: (ms) => Bun.sleep(ms),
  pdf: renderPdf,
});

function downloadsDir(d: ArchiveCliDeps): string {
  try {
    const dir = d.xdgDownload();
    if (dir && existsSync(dir)) return dir;
  } catch {}
  return join(d.home, "Downloads");
}

function printChecklist(archives: string, manual: string, log: (s: string) => void) {
  const last = existsSync(archives) ? readdirSync(archives).sort().at(-1) : undefined;
  const saf = last && existsSync(join(archives, last, "snapshot/saf_v7_files.json"))
    ? JSON.parse(readFileSync(join(archives, last, "snapshot/saf_v7_files.json"), "utf8")) : [];
  for (const c of manualChecklist(saf, existsSync(manual) ? readdirSync(manual) : [])) log(`${c.done ? "[x]" : "[ ]"} ${c.item}`);
  log(`files in ${manual}: ${existsSync(manual) ? readdirSync(manual).length : 0}`);
}

export async function archiveCmd(cmd: string, arg: string | undefined, client: () => ProviderClient, firmStart: string,
  over: Partial<ArchiveCliDeps> = {}): Promise<void> {
  const d = { ...archiveCliDefaults(), ...over }, log = d.log;
  const root = join(d.home, ".local/share/ksiegowosc"), archives = join(root, "provider-archive"), manual = join(root, "provider-manual");
  if (cmd === "archive") {
    const out = arg ?? join(archives, d.now().toISOString().slice(0, 19).replace(/:/g, "-"));
    const today = d.now().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
    const pdf = d.which("chromium") || d.which("google-chrome") ? d.pdf : undefined;
    const problems = await archiveAll(client(), out, { pdf, today, firmStart }, log);
    log(`\nsaved to ${out} (mode 700, SHA256SUMS inside; the nightly backup takes it)`);
    if (problems.length) log(`\n${problems.length} step(s) failed; run it again later:\n  ${problems.join("\n  ")}`);
    if (problems.some((p) => p.includes("rate limit"))) log("The provider allows few KSeF list calls per hour: run `archive` again in an hour.");
    log("\nThe API can't give these. Run `ksiegowosc archive-manual` and download them in the window it opens:");
    printChecklist(archives, manual, log);
    return;
  }
  // archive-manual [minutes]: open the provider in the tool's browser profile, move each new download into the manual folder.
  const minutes = Number(arg ?? 30), downloads = downloadsDir(d);
  mkdirSync(manual, { recursive: true, mode: 0o700 });
  const before = new Set(existsSync(downloads) ? readdirSync(downloads) : []);
  const browser = ["google-chrome-stable", "thorium-browser", "chromium", "brave"].map((b) => d.which(b)).find(Boolean);
  const url = `${PROVIDER.app}/`;
  if (browser) d.open(browser, [`--user-data-dir=${join(root, "chrome-profile")}`, "--no-first-run", url]);
  else log(`open ${url} in your browser`);
  log(`In the provider, download:
  1. Each JPK_V7M: its XML file and its UPO (the receipt from the ministry).
  2. Each PIT and ZUS form the provider shows, with its UPO.
  3. The whole document folder (Dokumenty: Urzędowe, UPO, Startowe, Pozostałe).
Each new file in ${downloads} moves to ${manual}. This runs ${minutes} min; Ctrl+C ends it.\n`);
  printChecklist(archives, manual, log);
  const end = d.now().getTime() + minutes * 60_000;
  while (d.now().getTime() < end) {
    await d.sleep(2000);
    for (const n of sweepDownloads(downloads, before, manual)) log(`saved ${n}`);
  }
  log("\ntime is up:");
  printChecklist(archives, manual, log);
}
