// What cli.ts reaches outside itself (the home folder, the clock, the console, the provider, programs), so tests pass fakes.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Purchase, Sale } from "@ksiegowosc/domain";
import { renderPdf } from "../../invoice/src/pdf";
import { archiveCmd } from "./archive-cli";
import { ProviderClient } from "./client";
import type { ProviderDues } from "./due";
import { exportAll } from "./export";
import { type Note, saveNote } from "./phone-note";
import { type Settings, latestSnapshot, loadBooks, loadSettings, readJson, withSentJpk } from "./snapshot";
import { type Today, tasksToday } from "./tasks-today";
import type { wlCheck } from "./wl";

export interface CliDeps {
  home: string;
  now: () => Date;
  log: (s: string) => void;
  err: (s: string) => void;
  /** The read-only provider client, its key from ~/.config/ksiegowosc/provider-api-key. */
  client: () => ProviderClient;
  /** For the Biała lista (wl.ts): GET only. */
  fetch: NonNullable<Parameters<typeof wlCheck>[3]>;
  which: (bin: string) => string | null;
  spawn: (cmd: string[]) => { exitCode: number | null; stderr: { toString(): string } };
  books: (dir: string, firmStart: string) => Promise<{ sales: Sale[]; buys: Purchase[] }>;
  exportAll: typeof exportAll;
  archive: typeof archiveCmd;
  /** Keeps the note the phone app fetches (phone-note.ts); one line for the log. */
  note: (n: Note, day: string) => string;
  /** What the Tasks app has for today (tasks-today.ts). */
  tasks: () => Today | undefined;
  /** Prints HTML to a PDF (renderPdf: headless Chromium). */
  pdf: (html: string, out: string) => void;
  /** The repo root and the bun binary, for the systemd units. */
  repo: string;
  execPath: string;
}

export function cliDefaults(home = homedir()): CliDeps {
  return {
    home, now: () => new Date(), log: (s) => console.log(s), err: (s) => console.error(s),
    client: () => new ProviderClient({ apiKey: readFileSync(join(home, ".config/ksiegowosc/provider-api-key"), "utf8").trim() }),
    fetch: (u, i) => fetch(u, i), which: (b) => Bun.which(b), spawn: (c) => Bun.spawnSync(c),
    note: (n, day) => saveNote(join(home, ".local/share/ksiegowosc/note.json"), n, day),
    tasks: () => tasksToday(home),
    books: loadBooks, exportAll, pdf: renderPdf, archive: archiveCmd, repo: join(import.meta.dir, "../../.."), execPath: process.execPath,
  };
}

/** The deps plus what each command asks of them: today in Warsaw, the folders under the home, the newest snapshot. */
export class Cli {
  constructor(readonly d: CliDeps) {}
  get data() { return join(this.d.home, ".local/share/ksiegowosc/provider"); }
  get share() { return join(this.d.home, ".local/share/ksiegowosc"); }
  get contract() { return join(this.d.home, ".config/ksiegowosc/contract.json"); }
  today(): string { return this.d.now().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }); }
  /** A folder name for a new snapshot or archive: the UTC time, e.g. 2026-01-02T10-00-00. */
  stamp(): string { return this.d.now().toISOString().slice(0, 19).replace(/:/g, "-"); }
  latest(): string | undefined { return latestSnapshot(this.data); }
  snapshot(): string {
    const dir = this.latest();
    if (!dir) throw new Error("no snapshot: run `cli.ts export` first");
    return dir;
  }
  settings(): Settings { return loadSettings(join(this.d.home, ".config/ksiegowosc/tax.json"), this.latest()); }
  dues(dir: string): ProviderDues {
    return { saf: withSentJpk(readJson(dir, "jpk_files.json"), join(this.d.home, ".local/share/ksiegowosc/jpk-mail.json")), pit: readJson(dir, "pit_rows.json"), zus: readJson(dir, "zus_rows.json") };
  }
}
