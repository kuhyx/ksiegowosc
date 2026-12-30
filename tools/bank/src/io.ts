// The outside world of the bank commands in one object: the home folder, fetch, the clock, the terminal, processes.
// The CLI passes the real ones (defaultIo); tests pass a temp home, a fake fetch and a fake clock.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface, type Interface } from "node:readline";
import type { Readable } from "node:stream";
import { type Settings, latestSnapshot, loadSettings } from "@ksiegowosc/provider-export/snapshot";

export type Ask = (q: string) => Promise<string> & { cancel(): void };
type Spawned = { unref(): void };
export interface Io {
  home: string;
  fetch: typeof fetch;
  now: () => number;
  sleep: (ms: number) => Promise<unknown>;
  log: (s: string) => void;
  error: (s: string) => void;
  /** One line from the terminal; a question still open (the paste offer) can be withdrawn. */
  ask: Ask;
  closeInput: () => void;
  spawn: (cmd: string[], opts: { stdout: "ignore"; stderr: "ignore" }) => Spawned;
  spawnSync: (cmd: string[], opts: object) => { exitCode: number | null };
  which: (bin: string) => string | null;
  stdinTTY: boolean;
  stdoutTTY: boolean;
}

/** One line reader for every question (created on the first one, so stdin stays free until then). */
export function makeAsk(input: Readable, write: (s: string) => unknown): { ask: Ask; close: () => void } {
  let rl: Interface | undefined;
  const waiting: ((l: string) => void)[] = [];
  const ask: Ask = (q) => {
    write(q);
    rl ??= createInterface({ input }).on("line", (l) => waiting.shift()?.(l.trim()));
    let w!: (l: string) => void;
    const p = new Promise<string>((r) => waiting.push((w = r))) as Promise<string> & { cancel(): void };
    p.cancel = () => void waiting.splice(waiting.indexOf(w) >>> 0, waiting.includes(w) ? 1 : 0);
    return p;
  };
  return { ask, close: () => rl?.close() };
}

export function defaultIo(): Io {
  const { ask, close } = makeAsk(process.stdin, process.stdout.write.bind(process.stdout));
  return {
    home: homedir(), fetch, now: Date.now, sleep: Bun.sleep, log: console.log, error: console.error, ask, closeInput: close,
    spawn: Bun.spawn as unknown as Io["spawn"], spawnSync: Bun.spawnSync as unknown as Io["spawnSync"], which: Bun.which,
    stdinTTY: !!process.stdin.isTTY, stdoutTTY: !!process.stdout.isTTY,
  };
}

export type SideKey = "revolut" | "pko";

/** Where things live under a home folder (the real one: ~). */
export function paths(home: string) {
  const conf = join(home, ".config/ksiegowosc"), bank = join(home, ".local/share/ksiegowosc/bank");
  const side = (k: SideKey) => ({
    conf: join(conf, `enablebanking-${k}.json`), session: join(conf, `enablebanking-${k}-session.json`),
    token: join(conf, `${k}-link-token`), store: join(bank, `${k}.json`), pending: join(bank, `eb-${k}-pending.json`),
    callback: join(bank, `eb-${k}-callback.json`), balance: join(bank, `${k}-balance.json`), note: join(home, `.local/share/ksiegowosc/${k}/note.txt`), status: join(bank, `${k}-status.json`),
  });
  return {
    conf, bank, store: join(bank, "ops.json"), balance: join(bank, "main-balance.json"), downloads: join(home, "Downloads"), company: join(conf, "company.json"),
    settings: join(conf, "tax.json"), snapshots: join(home, ".local/share/ksiegowosc/provider"),
    /** `bank cap`: the monthly limits (words -> zł), and the note they leave for remind (a folder of its own: fetch clears the bank's). */
    caps: join(conf, "caps.json"), capNote: join(home, ".local/share/ksiegowosc/caps/note.txt"),
    /** `bank spend`: shops the built-in list lacks, as [group, words, payee] rows. */
    merchants: join(conf, "merchants.json"),
    /** `bank wait`: the things you sleep on before buying, and the note for those whose night has passed. */
    wait: join(conf, "wait.json"), waitNote: join(home, ".local/share/ksiegowosc/wait/note.txt"),
    /** The Allegro orders so far (allegro-orders.ts); another app can read them. */
    allegro: join(home, ".local/share/ksiegowosc/allegro/orders.json"),
    eb: {
      conf: join(conf, "enablebanking.json"), pem: join(conf, "enablebanking.pem"), session: join(conf, "enablebanking-session.json"),
      pending: join(bank, "eb-pending.json"), callback: join(bank, "eb-callback.json"),
      /** One line for the daily note (remind) while the link needs you; gone when it works again. */
      note: join(bank, "note.txt"),
    },
    /** The side links (side.ts), each apart from the main one: same app and key as eb; its own session, store and waiting mark; the note in a folder of its own (the main fetch clears the bank's note.txt). */
    side: { revolut: side("revolut"), pko: side("pko") } satisfies Record<SideKey, unknown>,
  };
}

/** tax.json with the newest provider snapshot, as loadSettings() reads them from ~. */
export const settingsOf = (home: string): Settings => loadSettings(paths(home).settings, latestSnapshot(paths(home).snapshots));
export const today = (now: number) => new Date(now).toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
export const readJ = (f: string) => JSON.parse(readFileSync(f, "utf8"));
export const save = (f: string, v: unknown) => (mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 }), writeFileSync(f, JSON.stringify(v, null, 1), { mode: 0o600 }), chmodSync(f, 0o600));
export const open = (io: Io, u: string) => void io.spawn(["xdg-open", u], { stdout: "ignore", stderr: "ignore" }).unref();
export function note(io: Io, l: string) {
  const p = paths(io.home);
  mkdirSync(p.bank, { recursive: true, mode: 0o700 }), writeFileSync(p.eb.note, `${l}\n`, { mode: 0o600 }), io.log(l);
}
