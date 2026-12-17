// The e-Doręczenia address (adres do doręczeń elektronicznych) from CEIDG's public search, with no API key: the
// biznes.gov.pl "Wyszukiwarka firm" page asks its own API (api/data-warehouse: SearchAdvance by NIP, then
// GetCompanyDetails by the entry's id; the address is contactData.electronicDelivery, read from the page's script
// on 2026-12-12). Its gate (Akamai) turns away plain HTTP clients and a browser that calls itself headless, so the
// PC asks from inside the page in a headless Chromium (cdp.ts inPage). At most once a day, in the background; the
// answer waits in a small file for GET /api/year-end.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { inPage } from "./cdp";

export const SEARCH_PAGE = "https://www.biznes.gov.pl/pl/wyszukiwarka-firm/";
const API = `${SEARCH_PAGE}api/data-warehouse/`;

/** What the search said on day `at`: the address (empty: none in CEIDG), or why it could not tell. */
export interface PublicAde { at: string; ade?: string; error?: string; tried?: number }

/** The script for the page: the search by NIP, then the first CEIDG entry's details; both answers as JSON text. */
export const lookupScript = (nip: string, api = API) => `(async () => {
  const get = (u) => fetch(${JSON.stringify(api)} + u, { headers: { Accept: "application/json, text/plain, */*" } }).then((r) => r.text());
  const search = await get("SearchAdvance?nip=${nip.replace(/\D/g, "")}&pageNumber=0&pageSize=20");
  let id = "";
  try { id = (JSON.parse(search).companyList || []).find((c) => c.source !== "KRS")?.id || ""; } catch (e) {}
  return JSON.stringify({ search, details: id ? await get("GetCompanyDetails?id=" + encodeURIComponent(id)) : "" });
})()`;

/** The address from the two answers; an error when CEIDG answered with a page (its "Przerwa serwisowa") or no firm. */
export function adeOf(raw: string): string {
  const { search, details } = JSON.parse(raw) as { search: string; details: string };
  const json = (s: string) => {
    try {
      return JSON.parse(s);
    } catch {
      throw new Error(/Przerwa serwisowa/.test(s) ? "przerwa serwisowa w CEIDG" : "CEIDG odpowiedział stroną zamiast danych");
    }
  };
  json(search);
  if (!details) throw new Error("CEIDG nie znalazł firmy o tym NIP");
  return String(json(details)?.contactData?.electronicDelivery ?? "").trim();
}

export const readPublicAde = (file: string): PublicAde | null => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as PublicAde : null;

/** Asks CEIDG once a day, or again an hour after an error such as "przerwa serwisowa" (not while one ask runs), and keeps
 *  the answer in `file`. */
let running = false;
const HOUR = 3_600_000;
export async function refreshPublicAde(file: string, nip: string, today: string, ask?: (nip: string) => Promise<string>, now = Date.now()): Promise<void> {
  const last = readPublicAde(file);
  if (running || !/^\d{10}$/.test(nip) || (last?.at === today && (!last.error || now - (last.tried ?? 0) < HOUR))) return;
  running = true;
  let out: PublicAde;
  try {
    out = { at: today, ade: adeOf(await (ask ? ask(nip) : inPage(SEARCH_PAGE, lookupScript(nip)))) };
  } catch (e) {
    out = { at: today, error: (e as Error).message, tried: now };
  } finally {
    running = false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(out)}\n`);
}

/** For GET /api/year-end: the last answer kept in `file` now; a new ask starts in the background once a day. */
export function publicAdeNow(file: string, nip: string, today: string, ask?: (nip: string) => Promise<string>): PublicAde | null {
  void refreshPublicAde(file, nip, today, ask);
  return readPublicAde(file);
}
