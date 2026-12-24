#!/usr/bin/env bun
// `ksiegowosc go-live ksef`: the one switch to the real KSeF (docs/invoices.md). Only a person at a terminal can
// flip it on: it refuses with no terminal, and under Claude Code (CLAUDECODE set). It checks that all is ready,
// asks twice, takes the KSeF token unseen (mode 600), tries a login on the real KSeF (no invoice goes out), and
// only then writes live.json. `go-live off ksef` turns it off at once, from anywhere. `go-live status` shows it.
// go-live is only for switches that send. The key that only reads is `ksiegowosc ksef read-key` (ksef-cli.ts).
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { KSEF_LIVE_API, KsefClient, LIVE_FILE, READ_TOKEN_FILE, TOKEN_FILE, assertKsefLiveHost, liveKsef, readToken, tokenLogin } from "@ksiegowosc/xml/ksef-live";

export const Q1 = "tak", Q2 = "WYSYŁAM NAPRAWDĘ";

export interface Deps {
  tty: boolean;
  env: Record<string, string | undefined>;
  ask: (prompt: string) => string;
  askHidden: (prompt: string) => string;
  log: (m: string) => void;
  /** A login on the real KSeF with the token; throws when it fails. */
  check: (nip: string, token: string) => Promise<void>;
  now: () => Date;
  company: string;
  live: string;
  token: string;
  /** Where `ksef read-key` keeps its token. */
  readToken: string;
}

/** Runs a program on the terminal: its exit code and what it printed. */
export type Spawn = (cmd: string[]) => { exitCode: number | null; stdout: { toString(): string } };
export const onTty: Spawn = (cmd) => Bun.spawnSync(cmd, { stdin: "inherit", stdout: "pipe", stderr: "inherit" });

/** One line from the terminal; hidden: no echo. */
export function read(prompt: string, hidden: boolean, spawn: Spawn = onTty): string {
  const r = spawn(["bash", "-c", `read -r${hidden ? "s" : ""} -p "$1" v </dev/tty || exit 1; ${hidden ? "echo >&2; " : ""}printf %s "$v"`, "_", prompt]);
  if (r.exitCode !== 0) throw new Error("no terminal to read from");
  return r.stdout.toString().trim();
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const realDeps = (spawn: Spawn = onTty, fetchFn: Fetch = fetch): Deps => ({
  tty: !!process.stdin.isTTY && !!process.stdout.isTTY, env: process.env,
  ask: (p) => read(p, false, spawn), askHidden: (p) => read(p, true, spawn), log: console.log,
  check: async (nip, token) => { await tokenLogin(new KsefClient(fetchFn, KSEF_LIVE_API, assertKsefLiveHost), nip, token); },
  now: () => new Date(), company: join(homedir(), ".config/ksiegowosc/company.json"), live: LIVE_FILE, token: TOKEN_FILE, readToken: READ_TOKEN_FILE,
});

export function save(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, text, { mode: 0o600 });
  chmodSync(file, 0o600);
}

const setLive = (d: Deps, on: boolean) => {
  const cur = existsSync(d.live) ? (() => { try { return JSON.parse(readFileSync(d.live, "utf8")); } catch { return {}; } })() : {};
  save(d.live, JSON.stringify({ ...cur, ksef: { on, at: d.now().toISOString() } }, null, 2) + "\n");
};

/** Only a person at a terminal: not with no terminal, not under Claude Code. Says why when not. */
export function byHand(d: Deps): boolean {
  if (d.tty && !d.env.CLAUDECODE && !d.env.CLAUDE_CODE_ENTRYPOINT) return true;
  d.log("refused: only you can give the app a key to the real KSeF, by hand, in your own terminal.");
  return false;
}

/** What is missing before the real KSeF can take our invoices; empty when ready. */
export function notReady(company: string): string[] {
  if (!existsSync(company)) return [`no ${company}: the seller (nip, name, country, addressL1)`];
  const c = JSON.parse(readFileSync(company, "utf8"));
  return ["nip", "name", "country", "addressL1"].filter((k) => !c[k]).map((k) => `company.json has no "${k}"`);
}

export async function run(argv: string[], d: Deps = realDeps()): Promise<number> {
  const [a, b] = argv;
  if (a === "status") {
    const s = liveKsef(d.live);
    d.log(s.on ? `KSeF: REAL (on since ${s.at})` : "KSeF: test only (the real one is off)");
    return 0;
  }
  if (a === "off" && b === "ksef") {
    setLive(d, false);
    d.log("KSeF: off. Invoices go to the KSeF test host only.");
    return 0;
  }
  if (a !== "ksef" || b) {
    d.log("usage: ksiegowosc go-live ksef | go-live off ksef | go-live status\n" +
      "(the key that only reads: ksiegowosc ksef read-key)");
    return 2;
  }
  if (!byHand(d)) return 3;
  if (liveKsef(d.live).on) {
    d.log("KSeF is already REAL. To stop: ksiegowosc go-live off ksef");
    return 0;
  }
  const missing = notReady(d.company);
  if (missing.length) {
    d.log(`not ready:\n- ${missing.join("\n- ")}`);
    return 1;
  }
  const nip = JSON.parse(readFileSync(d.company, "utf8")).nip as string;
  d.log("From now on, 'Wyślij do KSeF' sends REAL invoices to the real KSeF.\n" +
    "Each one is a legal invoice at once. It can't be taken back, only fixed with a correction.\n" +
    "If a provider also sends your invoices to KSeF, stop that first, or the same sale goes there twice.");
  if (d.ask(`Are you sure? Type "${Q1}": `) !== Q1) return (d.log("Nothing changed."), 1);
  if (d.ask(`Really sure? Type "${Q2}": `) !== Q2) return (d.log("Nothing changed."), 1);
  const had = readToken(d.token);
  const typed = d.askHidden(had ? "KSeF token (Enter keeps the saved one): " : "KSeF token from the KSeF app (Aplikacja Podatnika): ");
  const token = typed || had;
  if (!token) return (d.log("No token, nothing changed."), 1);
  try {
    await d.check(nip, token);
  } catch (e) {
    d.log(`The real KSeF refused the token, nothing changed: ${(e as Error).message}`);
    return 1;
  }
  if (typed) save(d.token, `${typed}\n`);
  setLive(d, true);
  d.log("KSeF: REAL from now on. To stop: ksiegowosc go-live off ksef");
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
