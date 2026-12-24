// GET /api/official: what the app checks by itself on the state's own services (docs/official.md), read-only, no login:
//   whiteList: our firm on the MF white list today (by NIP); not there is normal while VAT-exempt (art. 113), so only a
//   listed firm has its account (the one on the newest invoice) checked; each answer keeps the MF's requestId;
//   jpk: each JPK_V7 whose UPO we hold (provider-manual, `archive manual`), its state at the MF gate now;
//   ksef: our sales invoices in the real KSeF over 90 days against the provider's, only with a token you gave by hand
//   (`ksiegowosc ksef read-key`, or the sending one while it is on); a login and a list, kept 10 minutes
//   (asked again at once when the token changes); with the day the token ends, when it says so.
// GET /api/official/ids: what the app types into the official pages for you (the phone's WebScreen): the NIP, the PESEL
// (tax.json, when given) and the JPK reference numbers, the newest first. Never logged, never cached.
// The gate part is one GET to GATE_STATUS + {ref}, the call Klient JPK_WEB makes; it sends
// nothing (packages/xml jpk-gate.ts, the sending side, stays locked to the test gate).
import { readSnapshot } from "@ksiegowosc/provider-export/provider";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { draPayer } from "@ksiegowosc/provider-export/dra";
import { payIds } from "@ksiegowosc/provider-export/pay";
import { wlCheck, wlFirm } from "@ksiegowosc/provider-export/wl";
import type { IsoDate } from "@ksiegowosc/domain";
import { liveKsef, liveSales, readToken, tokenFacts } from "@ksiegowosc/xml/ksef-live";

/* eslint-disable @typescript-eslint/no-explicit-any */

type Fetch = (url: string, init?: { method?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

export const GATE_STATUS = "https://e-dokumenty.mf.gov.pl/api/Storage/Status/";
const REF = /^[0-9a-f]{32}$/;

export interface OfficialDeps {
  load: () => Promise<{ snapshot: string; account: any; settings: any }>;
  today: () => IsoDate;
  /** ~/.local/share/ksiegowosc/provider-manual: the UPOs downloaded from the provider. */
  manual: string;
  fetch?: Fetch;
  /** The text of a PDF (pdftotext). */
  text?: (pdf: string) => string;
  /** ~/.config/ksiegowosc: live.json, ksef-token, ksef-read-token. */
  config: string;
  sales?: typeof liveSales;
  clock?: () => number;
}

export interface JpkRef { ref: string; period: string | null }
export interface JpkState extends JpkRef { code: number | null; description: string; ok: boolean }

export const pdfText = (f: string) => execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().flatMap((n) => {
    const f = join(dir, n);
    return statSync(f).isDirectory() ? files(f) : [f];
  });
}

/** The reference number and the period of one UPO's text; null when it is no JPK UPO. */
export function jpkRef(text: string): JpkRef | null {
  const ref = /<NumerReferencyjny>([0-9a-f]{32})</.exec(text)?.[1] ?? (/Identyfikator dokumentu/.test(text) ? /\b([0-9a-f]{32})\b/.exec(text)?.[1] : undefined);
  if (!ref) return null;
  const p = /Część deklaracyjna:\s*(\d{1,2})\/(\d{4})/.exec(text);
  return { ref, period: p ? `${p[2]}-${p[1]!.padStart(2, "0")}` : null };
}

/** Each JPK UPO under [dir] (PDF or XML), once per reference number, the newest period first. */
export function jpkRefs(dir: string, text: (pdf: string) => string = pdfText): JpkRef[] {
  const seen = new Map<string, JpkRef>();
  for (const f of files(dir)) {
    let t = "";
    try { t = /\.pdf$/i.test(f) ? text(f) : /\.xml$/i.test(f) ? readFileSync(f, "utf8") : ""; } catch { /* not readable: skip */ }
    const r = jpkRef(t);
    if (r && !seen.has(r.ref)) seen.set(r.ref, r);
  }
  return [...seen.values()].sort((a, b) => (b.period ?? "").localeCompare(a.period ?? ""));
}

/** The gate's state of [r]: code 200 means the MF took the file and made its UPO. */
export async function jpkState(r: JpkRef, f: Fetch = fetch): Promise<JpkState> {
  if (!REF.test(r.ref)) throw new Error("not a reference number");
  try {
    const res = await f(GATE_STATUS + r.ref, { method: "GET" });
    const j = (await res.json()) as { Code?: unknown; Description?: unknown };
    const code = typeof j.Code === "number" ? j.Code : null;
    return { ...r, code, description: String(j.Description ?? `HTTP ${res.status}`), ok: code === 200 };
  } catch (e) {
    return { ...r, code: null, description: `Bramka MF nie odpowiada: ${(e as Error).message}`, ok: false };
  }
}

const invoicesOf = (snapshot: string): any[] => {
  const f = join(snapshot, "invoices.json");
  return existsSync(f) ? readSnapshot(f) : [];
};

/** The account our clients pay to: the one on the newest invoice of the snapshot. */
export function firmAccount(snapshot: string): string | null {
  const newest = [...invoicesOf(snapshot)].sort((a, b) => String(b.invoice_date ?? "").localeCompare(String(a.invoice_date ?? ""))).find((i) => i.bank_account);
  return newest ? String(newest.bank_account).replace(/\s|^PL/gi, "") : null;
}

/** The token the KSeF check logs in with: the one that only reads, else the sending one while it is on. */
export function ksefToken(d: OfficialDeps): string | null {
  const live = liveKsef(join(d.config, "live.json")).on;
  return readToken(join(d.config, "ksef-read-token")) ?? (live ? readToken(join(d.config, "ksef-token")) : null);
}

/** Our sales in the real KSeF since 89 days before [today] against the provider's invoices of that time, by KSeF number
 *  or invoice number: each provider invoice KSeF lacks, and each KSeF one the provider lacks (e.g. sent from the app). */
export async function ksefCheck(d: OfficialDeps, snapshot: string, nip: () => string, today: IsoDate) {
  const token = ksefToken(d);
  if (!token) return { on: false };
  const expires = tokenFacts(token)?.expires, end = expires ? { expires } : {};
  try {
    const from = new Date(Date.parse(today) - 89 * 86400e3).toISOString().slice(0, 10);
    const list = await (d.sales ?? liveSales)(nip(), token, `${from}T00:00:00Z`, new Date((d.clock ?? Date.now)()).toISOString());
    const ours = invoicesOf(snapshot).filter((i) => String(i.invoice_date ?? "") >= from);
    const there = new Set(list.flatMap((m) => [m.ksefNumber, m.invoiceNumber]));
    const known = new Set(ours.flatMap((i) => [i.ksef_number, i.number]));
    return {
      on: true, ...end, from, found: list.length,
      missing: ours.filter((i) => !there.has(i.ksef_number) && !there.has(i.number)).map((i) => String(i.number)),
      extra: list.filter((m) => !known.has(m.ksefNumber) && !known.has(m.invoiceNumber)).map((m) => m.invoiceNumber),
    };
  } catch (e) {
    return { on: true, ...end, error: (e as Error).message };
  }
}

/** Our own ids for the official pages' forms: no PESEL when tax.json has none (or it differs from the provider's). */
export function officialIds(account: any, settings: any, refs: JpkRef[]): { nip: string; pesel?: string; jpk: string[] } {
  const c = (Array.isArray(account) ? account[0] : account)?.firm ?? {};
  let pesel = "";
  try { pesel = draPayer(account, settings).pesel; } catch { /* the page asks you instead */ }
  return { nip: String(c.tax_id ?? "").replace(/\D/g, ""), ...(pesel ? { pesel } : {}), jpk: refs.map((r) => r.ref) };
}

export function officialRoute(app: Hono, d: OfficialDeps): void {
  app.get("/api/official/ids", async (c) => {
    const data = await d.load();
    c.header("Cache-Control", "no-store");
    return c.json(officialIds(data.account, data.settings, jpkRefs(d.manual, d.text)));
  });
  let kept: { at: number; token: string | null; v: Awaited<ReturnType<typeof ksefCheck>> } | undefined;
  app.get("/api/official", async (c) => {
    const data = await d.load(), today = d.today(), f = d.fetch ?? fetch;
    const whiteList = await (async () => {
      try {
        const nip = payIds(data.account, data.settings).nip;
        const firm = await wlFirm(nip, today, f);
        if (!firm.listed) return { listed: false, requestId: firm.requestId, date: today };
        const account = firmAccount(data.snapshot);
        if (!account) return { listed: true, statusVat: firm.statusVat, error: "Brak konta firmowego na fakturach." };
        const r = await wlCheck(nip, account, today, f);
        return { listed: true, statusVat: firm.statusVat, onList: r.onList, requestId: r.requestId, date: r.date, account: `…${account.slice(-4)}` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    })();
    const jpk = await Promise.all(jpkRefs(d.manual, d.text).map((r) => jpkState(r, f)));
    const now = (d.clock ?? Date.now)(), token = ksefToken(d);
    if (!kept || now - kept.at > 600e3 || "error" in kept.v || kept.token !== token)
      kept = { at: now, token, v: await ksefCheck(d, data.snapshot, () => payIds(data.account, data.settings).nip, today) };
    return c.json({ today, whiteList, jpk, ksef: kept.v });
  });
}
