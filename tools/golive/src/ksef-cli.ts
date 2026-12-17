#!/usr/bin/env bun
// `ksiegowosc ksef read-key`: a KSeF key that only reads (docs/invoices.md). The app then lists your sales
// invoices in the real KSeF, to check each one got there; nothing is ever sent with it, and live.json (the
// sending switch, `ksiegowosc go-live ksef`) is not touched. Only you, at your own terminal.
// It does all it can for you: a token already on the clipboard is taken at once; else it opens Aplikacja
// Podatnika, says what to click, and takes the token the moment you copy it (or paste it here). A token for
// another firm is refused. The key counts only if KSeF lists your invoices with it; then it is kept in
// ksef-read-token (600), the clipboard is emptied, and you see how many invoices KSeF holds and when the key
// ends. `read-key off` deletes it at once; `ksef status` shows both keys.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { KSEF_APP_LIVE, liveKsef, liveSales, tokenFacts } from "@ksiegowosc/xml/ksef-live";
import { type Deps, type Spawn, byHand, notReady, onTty, realDeps, save } from "./cli";
import { type Line, clearClipboard, clipboard, hiddenLine, openUrl } from "./desk";

export const USAGE = "usage: ksiegowosc ksef read-key | ksef read-key off | ksef status";

export interface KsefDeps extends Deps {
  open: (url: string) => boolean;
  clipboard: () => string | null;
  clearClipboard: () => void;
  line: (prompt: string) => Line;
  /** A login on the real KSeF and our sales since [from] (a day): how many; throws when either fails. */
  sales: (nip: string, token: string, from: string) => Promise<number>;
  sleep: (ms: number) => Promise<void>;
  /** How long to wait for the token. */
  waitMs: number;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const realKsefDeps = (spawn: Spawn = onTty, fetchFn: Fetch = fetch): KsefDeps => ({
  ...realDeps(spawn, fetchFn), open: openUrl, clipboard, clearClipboard, line: hiddenLine, sleep: (ms) => Bun.sleep(ms), waitMs: 15 * 60e3,
  sales: async (nip, token, from) => (await liveSales(nip, token, `${from}T00:00:00Z`, new Date().toISOString(), fetchFn)).length,
});

const STEPS = (url: string) => `In Aplikacja Podatnika KSeF (${url}), now open in your browser:
  1. Log in (login.gov.pl: mObywatel, your bank or profil zaufany).
  2. Tokeny, then Generuj token.
  3. Name it "ksiegowosc odczyt". Tick only the right to view invoices (przeglądanie faktur).
     If it asks how long: the longest it lets you.
  4. Generuj token, then copy it.
This window takes the token from the clipboard by itself, or paste it here and press Enter.`;
const PROMPT = "Waiting for the token: ";

export async function run(argv: string[], d: KsefDeps = realKsefDeps()): Promise<number> {
  const [a, b, ...rest] = argv;
  if (a === "status" && !b) {
    d.log(existsSync(d.readToken) ? "KSeF reading: on (ksef-read-token)" : "KSeF reading: off");
    d.log(liveKsef(d.live).on ? "KSeF sending: REAL (go-live)" : "KSeF sending: off (test host only)");
    return 0;
  }
  if (a !== "read-key" || rest.length || (b && b !== "off")) return (d.log(USAGE), 2);
  if (b === "off") {
    rmSync(d.readToken, { force: true });
    d.log("KSeF reading: off. The app no longer checks your invoices in KSeF.");
    return 0;
  }
  if (!byHand(d)) return 3;
  const missing = notReady(d.company);
  if (missing.length) return (d.log(`not ready:\n- ${missing.join("\n- ")}`), 1);
  const nip = JSON.parse(readFileSync(d.company, "utf8")).nip as string;
  const from = new Date(d.now().getTime() - 89 * 86400e3).toISOString().slice(0, 10);

  /** Tries one token: kept only when KSeF lists our invoices with it. */
  const take = async (token: string): Promise<boolean> => {
    const facts = tokenFacts(token);
    if (facts?.nip && facts.nip !== nip) return (d.log("That token is for another firm, not yours: not saved."), false);
    let n: number;
    try {
      n = await d.sales(nip, token, from);
    } catch (e) {
      return (d.log(`The real KSeF refused the token, nothing saved: ${(e as Error).message}`), false);
    }
    save(d.readToken, `${token}\n`);
    if (d.clipboard()?.trim() === token) d.clearClipboard();
    d.log(`KSeF reading: on. KSeF holds ${n} sales invoice(s) of yours since ${from}; nothing is ever sent with this key.`);
    if (facts?.expires) d.log(`The key works until ${facts.expires}; the app warns you 14 days before.`);
    d.log("Sprawdź u źródła now checks them against the provider. To stop: ksiegowosc ksef read-key off");
    return true;
  };

  const tried = new Set<string>();
  const onClip = () => {
    const c = d.clipboard()?.trim();
    return c && !tried.has(c) && tokenFacts(c) ? (tried.add(c), c) : null;
  };
  const first = onClip();
  if (first) {
    d.log("The clipboard holds a KSeF token: trying it.");
    if (await take(first)) return 0;
  }
  if (!d.open(KSEF_APP_LIVE)) d.log(`Open ${KSEF_APP_LIVE} in your browser.`);
  d.log(STEPS(KSEF_APP_LIVE));
  let line = d.line(PROMPT);
  try {
    for (let waited = 0; waited < d.waitMs; waited += 1000) {
      const typed = await Promise.race([line.done, d.sleep(1000).then(() => null)]);
      if (typed !== null) return !typed ? (d.log("No token, nothing changed."), 1) : (await take(typed)) ? 0 : 1;
      const token = onClip();
      if (!token) continue;
      line.stop();
      d.log("Got the token from the clipboard.");
      if (await take(token)) return 0;
      d.log("Copy another token, or paste it here.");
      line = d.line(PROMPT);
    }
    return (d.log("No token came, nothing changed. Run it again when you have one."), 1);
  } finally {
    line.stop();
  }
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
