// The go-live and ksef read-key tests: a firm, fake answers and a fake login, all in a temp folder.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Deps } from "./cli";
import type { KsefDeps } from "./ksef-cli";

const COMPANY = { nip: "1111111111", name: "Firma", country: "PL", addressL1: "ul. A 1, 00-001 Warszawa" };

export function setup(o: { answers?: string[]; tty?: boolean; env?: Record<string, string>; company?: object | null; check?: () => Promise<void> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ks-golive-")), out: string[] = [], answers = [...(o.answers ?? [])], checked: string[] = [];
  const company = join(dir, "company.json");
  if (o.company !== null) writeFileSync(company, JSON.stringify(o.company ?? COMPANY));
  const d: Deps = {
    tty: o.tty ?? true, env: o.env ?? {}, log: (m) => out.push(m),
    ask: () => answers.shift() ?? "", askHidden: () => answers.shift() ?? "",
    check: async (nip, token) => { checked.push(`${nip} ${token}`); await o.check?.(); },
    now: () => new Date("2026-12-10T10:00:00Z"), company, live: join(dir, "cfg", "live.json"), token: join(dir, "cfg", "ksef-token"),
    readToken: join(dir, "cfg", "ksef-read-token"),
  };
  const live = () => (existsSync(d.live) ? JSON.parse(readFileSync(d.live, "utf8")) : null);
  return { d, out, checked, live, text: () => out.join("\n") };
}


/** A KSeF token as KSeF makes them, for a NIP, with an end day or none. */
export const tok = (nip = COMPANY.nip, exp?: string, secret = "a") =>
  `20261210-EC-0123456789-ABCDEF0123-AB|nip-${nip}${exp ? `|exp-${exp}` : ""}|${secret.repeat(64).slice(0, 64)}`;

/** read-key's desk, faked: the clipboard gives each value in turn (the last one stays); each terminal line
 *  gives its typed text, or waits forever (null); KSeF lists [count] invoices, or refuses the tokens in [refuse]. */
export function ksefSetup(o: Parameters<typeof setup>[0] & { clip?: (string | null)[]; lines?: (string | null)[]; refuse?: string[]; opens?: boolean } = {}) {
  const s = setup(o), clip = [...(o.clip ?? [null])], lines = [...(o.lines ?? [null])];
  const opened: string[] = [], tried: string[] = [];
  let cleared = 0, made = 0, stopped = 0;
  const d: KsefDeps = {
    ...s.d,
    open: (u) => (opened.push(u), o.opens ?? true),
    clipboard: () => (clip.length > 1 ? clip.shift()! : clip[0]!),
    clearClipboard: () => { cleared++; },
    line: () => {
      made++;
      const t = lines.length > 1 ? lines.shift()! : lines[0]!;
      return { done: t === null ? new Promise<string>(() => {}) : Promise.resolve(t), stop: () => { stopped++; } };
    },
    sales: async (nip, token, from) => {
      tried.push(`${nip} ${token} ${from}`);
      if (o.refuse?.includes(token)) throw new Error("401 refused");
      return 3;
    },
    sleep: async () => {},
    waitMs: 5000,
  };
  return { ...s, d, opened, tried, cleared: () => cleared, made: () => made, stopped: () => stopped };
}
