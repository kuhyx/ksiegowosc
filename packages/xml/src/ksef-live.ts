// The real KSeF, behind a switch only a person can flip (tools/golive: `ksiegowosc go-live ksef`, docs/invoices.md).
// The live host is built here and nowhere else, from the TEST one, so the host scan in ksef-gate.test.ts still
// finds no other KSeF host in our code. A live client to send is made only while live.json says {"ksef":{"on":true}};
// liveSales only reads (a token login and the invoice list), with a token you gave by hand.
// Login there is by KSeF token (ksef-docs uwierzytelnianie.md 2.2): challenge, the token and the challenge's
// time locked with the MF's "KsefTokenEncryption" key (RSA-OAEP, SHA-256), status, redeem.
import { X509Certificate, constants, publicEncrypt } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type InvoiceMetadata, listInvoices } from "./ksef-costs";
import { type MfCert, pickCert } from "./ksef-crypto";
import { KSEF_QR_TEST } from "./ksef-qr";
import { KSEF_TEST_HOST, KsefTestClient, type PollOpts, login, poll } from "./ksef-gate";
import type { TestCert } from "./ksef-xades";

export const KSEF_LIVE_HOST = KSEF_TEST_HOST.replace("api-test.", "api.");
export const KSEF_LIVE_API = `https://${KSEF_LIVE_HOST}/v2/`;
/** Aplikacja Podatnika KSeF, where you make a token by hand; only opened in your browser, never called. */
export const KSEF_APP_LIVE = `https://${KSEF_LIVE_HOST.replace("api.", "ap.")}/`;
/** The QR link printed on a real invoice (kody-qr.md); never called. */
export const KSEF_QR_LIVE = KSEF_QR_TEST.replace("qr-test.", "qr.");
export const CONFIG = join(homedir(), ".config/ksiegowosc");
export const LIVE_FILE = join(CONFIG, "live.json");
export const TOKEN_FILE = join(CONFIG, "ksef-token");
/** A token only for reading (`ksiegowosc ksef read-key`): it never turns sending on. */
export const READ_TOKEN_FILE = join(CONFIG, "ksef-read-token");

export function assertKsefLiveHost(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.port || u.hostname !== KSEF_LIVE_HOST || u.username || u.password)
    throw new Error(`refused: ${u.origin} is not the live KSeF host`);
  return u;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Started = { referenceNumber: string; authenticationToken: { token: string } };

/** The KSeF client with the token calls; on the TEST host unless made by liveClient. */
export class KsefClient extends KsefTestClient {
  tokenAuth(challenge: string, nip: string, encryptedToken: string, publicKeyId?: string) {
    return this.json<Started>("ksef-token", "auth/ksef-token", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge, contextIdentifier: { type: "Nip", value: nip }, encryptedToken, ...(publicKeyId ? { publicKeyId } : {}) }),
    }, [202]);
  }

  newToken(access: string, description: string) {
    return this.json<{ referenceNumber: string; token: string }>("new token", "tokens/rev2", {
      method: "POST", token: access, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permissions: ["InvoiceWrite", "InvoiceRead"], description }),
    }, [202]);
  }

  tokenStatus(access: string, ref: string) {
    if (!/^[0-9A-Za-z-]{10,60}$/.test(ref)) throw new Error(`bad reference number: ${ref}`);
    return this.json<{ status: { code: string } }>("token status", `tokens/rev2/${ref}`, { token: access });
  }
}

/** `token|timestampMs`, locked with the MF's token key, in Base64. */
export function encryptKsefToken(token: string, timestampMs: number, cert: MfCert): string {
  const key = new X509Certificate(Buffer.from(cert.certificate, "base64")).publicKey;
  return publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(`${token}|${timestampMs}`)).toString("base64");
}

/** Login with a KSeF token; returns the access token. */
export async function tokenLogin(c: KsefClient, nip: string, token: string, o: PollOpts & { now?: Date } = {}): Promise<string> {
  const ch = (await c.challenge()) as { challenge: string; timestamp: string; timestampMs?: number };
  const cert = pickCert(await c.publicKeyCerts(), "KsefTokenEncryption", o.now);
  const init = await c.tokenAuth(ch.challenge, nip, encryptKsefToken(token, ch.timestampMs ?? Date.parse(ch.timestamp), cert), cert.publicKeyId);
  const auth = init.authenticationToken.token;
  const s = await poll("token login", () => c.authStatus(init.referenceNumber, auth), o);
  if (s.status.code !== 200) throw new Error(`token login failed: ${s.status.code} ${s.status.description} ${s.status.details ?? ""}`);
  return (await c.redeem(auth)).accessToken.token;
}

/** TEST only: a KSeF token for a fake NIP, made after a login with its self-signed cert, once it is Active. */
export async function testToken(c: KsefClient, nip: string, cert: TestCert, o: PollOpts = {}): Promise<string> {
  if (c.live) throw new Error("testToken is for the TEST host only");
  const access = await login(c, nip, cert, o);
  const t = await c.newToken(access, "ksiegowosc: test tokena");
  const s = await poll("token", async () => {
    const st = await c.tokenStatus(access, t.referenceNumber);
    return { status: { code: st.status.code === "Pending" ? 100 : st.status.code === "Active" ? 200 : 400, description: st.status.code } };
  }, o);
  if (s.status.code !== 200) throw new Error(`the token is not active: ${s.status.description}`);
  return t.token;
}

export interface LiveState { on: boolean; at?: string }

/** The switch: what live.json says for KSeF; off when the file is missing or unreadable. */
export function liveKsef(file = LIVE_FILE): LiveState {
  if (!existsSync(file)) return { on: false };
  try {
    const k = JSON.parse(readFileSync(file, "utf8"))?.ksef;
    return k?.on === true ? { on: true, at: String(k.at ?? "") } : { on: false };
  } catch {
    return { on: false };
  }
}

/** The live client: only while the switch is on. */
export function liveClient(file = LIVE_FILE, fetchFn: Fetch = fetch): KsefClient {
  if (!liveKsef(file).on) throw new Error("the real KSeF is off: only you can turn it on, with `ksiegowosc go-live ksef`");
  return new KsefClient(fetchFn, KSEF_LIVE_API, assertKsefLiveHost);
}

/** A KSeF token as KSeF gives it (open-api GenerateTokenResponseRev2): reference|nip-NIP[|exp-YYYYMMDD][|…]|secret. */
export const KSEF_TOKEN = /^\d{8}-EC-[0-9A-F]{10}-[0-9A-F]{10}-[0-9A-F]{2}\|(?:nip-(\d{10})|internalid-\d{10}-\d{5})(?:\|exp-(\d{8}))?(?:\|[a-z][a-z0-9]*-[!-{}~]+)*\|[0-9a-f]{64}$/;

/** Tokens made from this day on by the old POST /tokens (what the real KSeF and its Aplikacja Podatnika give, as
 *  /tokens/rev2 is not there yet) end 90 days after they were made (open-api, POST /tokens). */
export const TOKEN_90_DAYS_FROM = "2026-11-08";

const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;

/** What a token says of itself: its firm's NIP and the day it ends (ISO), when it holds them; null if not a token.
 *  With no exp- part, a token made since TOKEN_90_DAYS_FROM (its reference starts with that day) ends 90 days on. */
export function tokenFacts(token: string): { nip?: string; expires?: string } | null {
  const t = token.trim(), m = KSEF_TOKEN.exec(t);
  if (!m) return null;
  const [, nip, exp] = m, made = iso(t.slice(0, 8));
  const end = exp ? iso(exp) : made >= TOKEN_90_DAYS_FROM ? new Date(Date.parse(made) + 90 * 86400e3).toISOString().slice(0, 10) : undefined;
  return { ...(nip ? { nip } : {}), ...(end ? { expires: end } : {}) };
}

/** The read key's end day and the days left till then (below 0: it ended); null with no key or no known end. */
export function keyEnd(token: string | null, today: string): { expires: string; daysLeft: number } | null {
  const expires = token ? tokenFacts(token)?.expires : undefined;
  return expires ? { expires, daysLeft: Math.round((Date.parse(expires) - Date.parse(today)) / 86400e3) } : null;
}

/** Days before the end from which the daily note and Start ask for a new read key. */
export const KEY_WARN_DAYS = 14;

/** The line for the daily note and Start, from KEY_WARN_DAYS before the read key ends; null till then. */
export function keyWarning(token: string | null, today: string): string | null {
  const k = keyEnd(token, today);
  if (!k || k.daysLeft > KEY_WARN_DAYS) return null;
  const left = k.daysLeft === 0 ? "dziś" : `za ${k.daysLeft} ${k.daysLeft === 1 ? "dzień" : "dni"}`;
  return `${k.daysLeft < 0 ? `KSeF: klucz do odczytu wygasł ${k.expires}.` : `KSeF: klucz do odczytu wygasa ${k.expires} (${left}).`}`
    + " Zrób nowy na komputerze: ksiegowosc ksef read-key";
}

/** The token go-live saved; null when there is none. */
export function readToken(file = TOKEN_FILE): string | null {
  return existsSync(file) ? readFileSync(file, "utf8").trim() || null : null;
}

/** Our sales invoices (Subject1) the real KSeF stored between from and to (ISO date-times, at most MAX_DAYS):
 *  a token login and the metadata query, nothing sent. It needs no switch, only a token. */
export async function liveSales(nip: string, token: string, from: string, to: string, fetchFn: Fetch = fetch, o: PollOpts = {}): Promise<InvoiceMetadata[]> {
  const c = new KsefClient(fetchFn, KSEF_LIVE_API, assertKsefLiveHost);
  return listInvoices(c, await tokenLogin(c, nip, token, o), from, to, "Subject1");
}

/** The invoices we are the buyer of (Subject2), the same way: read-only, from the real KSeF. */
export async function liveCosts(nip: string, token: string, from: string, to: string, fetchFn: Fetch = fetch, o: PollOpts = {}): Promise<InvoiceMetadata[]> {
  const c = new KsefClient(fetchFn, KSEF_LIVE_API, assertKsefLiveHost);
  return listInvoices(c, await tokenLogin(c, nip, token, o), from, to, "Subject2");
}
