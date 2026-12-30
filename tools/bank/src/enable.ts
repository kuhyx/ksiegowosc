// Enable Banking (PSD2 account information): the bank history without the CSV export (docs/bank.md).
// Free for your own accounts ("restricted mode": the app sees only the accounts you linked in its control panel).
// Read-only: we ask for balances and transactions, never for payments. API: https://enablebanking.com/docs/api/reference/
import { createHash, createSign } from "node:crypto";
import { parsePln } from "@ksiegowosc/domain";
import type { BankOp } from "./mbank";

export const API = "https://api.enablebanking.com";

/** ~/.config/ksiegowosc/enablebanking.json; the key sits next to it (enablebanking.pem, mode 600). */
/** aspsp: the bank's name in Enable Banking (e.g. "mBank"); none = mBank. */
export interface EbConfig { appId: string; redirectUrl: string; aspsp?: string; psuType?: "personal" | "business"; iban?: string;
  /** The banks you linked in the control panel (free mode); none = mBank. */ cpLinked?: string[] }
export interface EbAccount { uid: string; iban: string; name?: string; currency?: string }
export interface EbSession { sessionId: string; validUntil: string; aspsp: string; psuType: string; accounts: EbAccount[]; ended?: string }

/** An API error; `code` is the API's own ("EXPIRED_SESSION", ...): trust it over the HTTP status. */
export class EbError extends Error {
  constructor(msg: string, readonly status: number, readonly code?: string) { super(msg); }
}
/** The bank ended the access (expired, closed or revoked early): only a new `bank link` helps. */
export const linkGone = (e: unknown) => e instanceof EbError && /^(EXPIRED|CLOSED|REVOKED)_SESSION$/.test(e.code ?? "");

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** The API's bearer token: RS256 signed with the app's key, `kid` = the application id, valid 1 hour. */
export function ebJwt(appId: string, pem: string, nowSec: number): string {
  const head = b64url(JSON.stringify({ typ: "JWT", alg: "RS256", kid: appId }));
  const body = b64url(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: nowSec, exp: nowSec + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(pem);
  return `${head}.${body}.${b64url(sig)}`;
}

// The API sends absent fields as null as well as leaving them out: `?? ""`, not a default parameter.
const digits = (s?: string | null) => (s ?? "").replace(/\s/g, "").replace(/^PL/i, "");

/** The other side's account (26 digits) wherever the bank puts it: iban, other.identification, additional ids. */
function otherAccount(t: any, out: boolean): string {
  const side = out ? "creditor" : "debtor", acc = t[`${side}_account`];
  const extra = [t[`${side}_account_additional_identification`]].flat().map((x: any) => x?.identification);
  return [acc?.iban, acc?.other?.identification, ...extra].map((x) => digits(x)).find((x) => /^\d{26}$/.test(x)) ?? "";
}

/** One booked transaction as our BankOp (+ in, - out). Pending ones still change, so they wait. */
export function toBankOp(t: any): BankOp | undefined {
  if (t.status && t.status !== "BOOK") return undefined;
  const out = t.credit_debit_indicator === "DBIT";
  const abs = parsePln(String(t.transaction_amount?.amount ?? "0").replace(/^-/, ""));
  const other = out ? t.creditor_account : t.debtor_account;
  const date: string = t.transaction_date ?? t.booking_date ?? t.value_date;
  const op: Omit<BankOp, "id"> = {
    date, booked: t.booking_date ?? undefined,
    kind: t.bank_transaction_code?.description ?? (out ? "PRZELEW WYCHODZĄCY" : "PRZELEW PRZYCHODZĄCY"),
    title: (t.remittance_information ?? []).join(" ").replace(/\s+/g, " ").trim(),
    party: ((out ? t.creditor?.name : t.debtor?.name) ?? "").trim(),
    account: otherAccount(t, out),
    amount: (out ? -abs : abs) as never, currency: t.transaction_amount?.currency ?? "PLN",
    balance: t.balance_after_transaction?.amount != null ? parsePln(String(t.balance_after_transaction.amount)) : undefined,
  };
  const ref = t.entry_reference ?? t.transaction_id ?? [op.date, op.amount, op.title, op.party, op.account].join("|");
  return { id: `eb-${createHash("sha256").update(String(ref)).digest("hex").slice(0, 16)}`, ...op };
}

/**
 * Ops from the API that the store lacks. A line from an earlier CSV import has another id, so we also skip a line
 * with the same sum and balance within 3 days (the CSV shows the operation day, the API may show the booking day).
 */
export function freshFromApi(store: BankOp[], add: BankOp[]): BankOp[] {
  const ids = new Set(store.map((o) => o.id));
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  return add.filter((a) => !ids.has(a.id) && !store.some((o) => !o.id.startsWith("eb-") && o.amount === a.amount
    && o.balance !== undefined && o.balance === a.balance && Math.abs(day(o.date) - day(a.date)) <= 3));
}

/** The bank sends the browser back to our server; it passes the code on only for the link we started. */
export interface Pending { state: string; until: number }
export function acceptCallback(p: Pending | undefined, q: Record<string, string | undefined>, now: number):
  { code?: string; error?: string } | undefined {
  if (!p || now > p.until || !q.state || q.state !== p.state) return undefined;
  return q.code ? { code: q.code } : { error: q.error_description || q.error || "the bank sent no code" };
}

/** Days left on the consent; the bank asks you to log in again after it (mBank: up to 180 days). */
export const daysLeft = (s: EbSession, now: number) => Math.floor((Date.parse(s.validUntil) - now) / 86_400_000);

/**
 * The only calls we make: the bank list, the AIS login (/auth: account information, never /payments),
 * the session (made, checked, ended) and an account's lines. Anything else (a payment, above all) is refused before it leaves.
 */
export const readOnly = (method: string, path: string) => {
  const p = path.replace(/\?.*$/s, "");
  if (method === "GET") return p === "/aspsps" || /^\/sessions\/[^/]+$/.test(p) || /^\/accounts\/[^/]+\/(transactions|balances|details)$/.test(p);
  if (method === "POST") return p === "/auth" || p === "/sessions";
  return method === "DELETE" && /^\/sessions\/[^/]+$/.test(p);
};

export class EnableBanking {
  /** psu: the PSU headers (your IP and browser) while you sit at the PC; without them the bank counts a background read (PSD2: 4 a day). */
  constructor(private cfg: EbConfig, private pem: string, private f: typeof fetch = fetch, private now = () => Date.now(),
    public psu: Record<string, string> = {}) {}

  private async call(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<any> {
    if (!readOnly(method, path)) throw new Error(`refused: ${method} ${path.split("?")[0]} is not a read-only call (no payments, ever)`);
    const r = await this.f(`${API}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${ebJwt(this.cfg.appId, this.pem, Math.floor(this.now() / 1000))}`, "Content-Type": "application/json", ...(path.startsWith("/accounts/") ? this.psu : {}) },
    });
    const text = await r.text();
    if (!r.ok) {
      let code: string | undefined;
      try { code = JSON.parse(text).error ?? undefined; } catch {}
      throw new EbError(`Enable Banking ${method} ${path.split("?")[0]}: ${r.status} ${text.slice(0, 300)}`, r.status, code);
    }
    return text ? JSON.parse(text) : {};
  }

  /** The bank in the Polish list (exact name first, then a prefix): its name, the longest consent, its user types. */
  async bank(name = "mBank"): Promise<{ name: string; maxSeconds: number; psuTypes: string[] }> {
    const { aspsps } = await this.call("GET", "/aspsps?country=PL");
    const low = name.toLowerCase(), m = (aspsps as any[]).filter((a) => a.name.toLowerCase().startsWith(low));
    const pick = m.find((a) => a.name.toLowerCase() === low) ?? m[0];
    if (!pick) throw new Error(`no "${name}" among Enable Banking's Polish banks (${(aspsps as any[]).map((a) => a.name).join(", ")})`);
    return { name: pick.name, maxSeconds: pick.maximum_consent_validity ?? 90 * 86_400, psuTypes: pick.psu_types ?? [] };
  }

  /**
   * Starts the login at the bank; returns the address to open. longHistory: also ask for lines older than 90 days.
   * Some banks end such a session minutes after the first long read, so ask for it only on an account's first link.
   */
  async start(aspsp: string, validUntil: Date, state: string, psuType: string, longHistory = true): Promise<string> {
    const r = await this.call("POST", "/auth", {
      access: { valid_until: validUntil.toISOString(), transactions_extended_history: longHistory }, aspsp: { name: aspsp, country: "PL" },
      state, redirect_url: this.cfg.redirectUrl, psu_type: psuType, language: "pl",
    });
    return r.url;
  }

  async session(code: string): Promise<EbSession> {
    const r = await this.call("POST", "/sessions", { code });
    return {
      sessionId: r.session_id, validUntil: r.access?.valid_until, aspsp: r.aspsp?.name, psuType: r.psu_type,
      accounts: (r.accounts ?? []).map((a: any) => ({ uid: a.uid, iban: digits(a.account_id?.iban), name: a.name ?? a.product, currency: a.currency })),
    };
  }

  /** Ends the access at the bank (the consent is revoked). */
  async end(sessionId: string): Promise<void> {
    await this.call("DELETE", `/sessions/${sessionId}`);
  }

  async status(sessionId: string): Promise<string> {
    return (await this.call("GET", `/sessions/${sessionId}`)).status;
  }

  /** What is on the account: the booked balance of now, else of the last close, else the nearest the bank gives. */
  async balance(uid: string): Promise<{ amount: number; currency?: string } | undefined> {
    const all: any[] = (await this.call("GET", `/accounts/${uid}/balances`)).balances ?? [];
    const b = ["ITBD", "CLBD", "XPCD", "ITAV", "CLAV"].map((t) => all.find((x) => x.balance_type === t)).find(Boolean) ?? all[0];
    return b?.balance_amount?.amount == null ? undefined : { amount: parsePln(String(b.balance_amount.amount)), currency: b.balance_amount.currency ?? undefined };
  }

  /** Every transaction from `from` on, page by page. */
  async transactions(uid: string, from: string): Promise<any[]> {
    const all: any[] = [];
    let key: string | undefined;
    for (let page = 0; page < 200; page++) {
      const q = new URLSearchParams({ date_from: from, ...(key ? { continuation_key: key } : {}) });
      const r = await this.call("GET", `/accounts/${uid}/transactions?${q}`);
      all.push(...(r.transactions ?? []));
      key = r.continuation_key ?? undefined;
      if (!key) break;
    }
    return all;
  }
}
