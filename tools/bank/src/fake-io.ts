// For the tests: an Io with a temp home, a clock that sleeping moves on, recorded output and processes, and a
// fake Enable Banking (no network: a test that forgets to fake fetch gets an error, never a request).
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Io } from "./io";

export const PEM = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
export const APP = "0a1b2c3d-0000-4000-8000-00000000abcd";
/** Made-up account numbers (26 digits); never real ones. */
export const ACC1 = "11114020040000300201355387", ACC2 = "22114020040000300201350000", ACC3 = "33114020040000300201351111";
export const T0 = Date.parse("2026-12-09T10:00:00Z");

type Answer = string | ((q: string) => string);
export function fakeIo(over: Partial<Io> = {}) {
  const home = mkdtempSync(join(tmpdir(), "bank-io-"));
  const out: string[] = [], spawned: string[][] = [], answers: Answer[] = [], onSleep: (() => void)[] = [];
  const t = { now: T0 };
  const io: Io = {
    home, fetch: (async () => { throw new Error("no network in tests"); }) as never,
    now: () => t.now, sleep: async (ms) => { t.now += ms; onSleep.shift()?.(); }, log: (s) => void out.push(s), error: (s) => void out.push(`E ${s}`),
    ask: (q) => {
      out.push(q);
      const a = answers.shift() ?? "";
      const p = Promise.resolve(typeof a === "string" ? a : a(q)) as Promise<string> & { cancel(): void };
      p.cancel = () => void spawned.push(["cancel"]);
      return p;
    },
    closeInput: () => void spawned.push(["closeInput"]),
    spawn: (cmd) => (spawned.push(cmd), { unref: () => {} }), spawnSync: (cmd) => (spawned.push(cmd), { exitCode: 3 }),
    which: () => null, stdinTTY: false, stdoutTTY: false, ...over,
  };
  const put = (rel: string, v: unknown) => {
    const f = join(home, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v));
    return f;
  };
  const get = (rel: string) => JSON.parse(readFileSync(join(home, rel), "utf8"));
  return { io, out, spawned, answers, onSleep, t, home, put, get, done: () => rmSync(home, { recursive: true, force: true }) };
}

/** One booked API transaction (out when amount < 0). */
export const tx = (ref: string, date: string, amount: number, balance?: number) => ({
  entry_reference: ref, status: "BOOK", credit_debit_indicator: amount < 0 ? "DBIT" : "CRDT", booking_date: date,
  transaction_amount: { amount: Math.abs(amount).toFixed(2), currency: "PLN" }, remittance_information: [`t ${ref}`],
  ...(balance === undefined ? {} : { balance_after_transaction: { amount: balance.toFixed(2), currency: "PLN" } }),
});

export interface BankFake {
  aspsps?: object[]; aspsp?: string; notActive?: number; accounts?: object[]; validUntil?: string; ip?: string;
  /** Per call of /transactions: a status to fail with (and its error code), or the lines. */
  tx?: ({ status: number; error?: string } | object[])[];
  /** By account uid: what /balances says, or the status it fails with; none = 100.00 PLN. */
  balances?: Record<string, { status: number; error?: string } | object[]>;
}
/** Enable Banking and ipify as the tests need them; `calls` records each request. */
export function bankFetch(b: BankFake = {}) {
  const calls: string[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    if (url.includes("ipify")) return new Response(b.ip ?? "10.0.0.1");
    if (url.includes("/aspsps")) {
      if (b.notActive && b.notActive-- > 0) return Response.json({ message: "Application is not active" }, { status: 403 });
      return Response.json({ aspsps: b.aspsps ?? [{ name: "mBank", maximum_consent_validity: 15552000, psu_types: ["personal"] },
        { name: "ExampleBank", psu_types: ["personal", "business"] }] });
    }
    if (url.endsWith("/auth")) return Response.json({ url: "https://bank.example/login" });
    if (url.endsWith("/sessions")) return Response.json({ session_id: "sess-1", access: { valid_until: b.validUntil ?? "2027-06-01T00:00:00Z" },
      aspsp: { name: b.aspsp ?? "mBank" }, psu_type: "personal", accounts: b.accounts ?? [{ uid: "u1", account_id: { iban: `PL${ACC1}` }, name: "Firma", currency: "PLN" }] });
    if (init.method === "DELETE") return new Response("");
    const uid = /\/accounts\/([^/]+)\/balances$/.exec(url)?.[1];
    if (uid) {
      const said = b.balances?.[uid] ?? [{ balance_type: "CLBD", balance_amount: { currency: "PLN", amount: "100.00" } }];
      return Array.isArray(said) ? Response.json({ balances: said }) : Response.json({ error: said.error }, { status: said.status });
    }
    const next = b.tx?.shift() ?? [];
    if (Array.isArray(next)) return Response.json({ transactions: next });
    return Response.json({ error: next.error }, { status: next.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
