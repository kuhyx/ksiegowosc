// What CEIDG knows of the firm, for the year-end list (year-end-route.ts): the PKD codes and the e-Doręczenia address.
// Two sources. The CEIDG API (dane.biznes.gov.pl/api/ceidg/v3/firma?nip=, "HD CEIDG API v3, dokumentacja dla
// integratorów" v1.1: firma[].pkdGlowny.kod, pkd[].kod, rokPkd, adresDoreczenElektronicznych, status) needs a free
// key (a JWT you get once on dane.biznes.gov.pl with Profil Zaufany), kept in ~/.config/ksiegowosc/ceidg-token (600).
// Without it: the firm's first CEIDG-1 (wniosek_ceidg.xml, in any folder of the manual files), which says the
// PKD asked for and whether it asked for an e-Doręczenia box, not whether the box exists now.
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CEIDG_API = "https://dane.biznes.gov.pl/api/ceidg/v3/firma";
export const TOKEN_FILE = "ceidg-token";

export interface CeidgNow { pkd: string; pkdYear: string; others: string[]; ade: string; status: string }
export interface CeidgForm { date: string; pkd: string; others: string[]; adeAsked: boolean; adeEmail: string; adeOwn: string }

/** "6210B" or "62.10.B" -> "62.10.B"; anything else as it came. */
export function pkdDots(code: string): string {
  const c = code.replace(/[.\s]/g, "").toUpperCase();
  return /^\d{4}[A-Z]$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c[4]}` : code;
}

const text = (xml: string, tag: string) => xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([^<]*)<`))?.[1]?.trim() ?? "";
const block = (xml: string, tag: string) => xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>[\\s\\S]*?</(?:\\w+:)?${tag}>`))?.[0] ?? "";
const attr = (xml: string, tag: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*\\b${name}="([^"]*)"`))?.[1] ?? "";

/** The firm's first CEIDG-1 (wniosek_ceidg.xml) in `manual` or in one of its folders; "" when there is none. */
export function ceidgFile(manual: string): string {
  if (!existsSync(manual)) return "";
  const dirs = readdirSync(manual, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  return ["", ...dirs].map((d) => join(manual, d, "wniosek_ceidg.xml")).find((f) => existsSync(f)) ?? "";
}

/** What that CEIDG-1 says; null when it is not there or not a CEIDG-1. */
export function ceidgForm(manual: string): CeidgForm | null {
  const f = ceidgFile(manual);
  if (!f) return null;
  const xml = readFileSync(f, "utf8"), pkd = text(xml, "Przewazajacy");
  if (!pkd) return null;
  const ade = block(xml, "AdresDoEDoreczen");
  const others = [...block(xml, "RodzajeDzialalnosciGospodarczej").matchAll(/<(?:\w+:)?(\w+)\b[^>]*>\s*(\d{4}[A-Z])\s*</g)]
    .filter((m) => m[1] !== "Przewazajacy").map((m) => pkdDots(m[2]!));
  return {
    date: text(block(xml, "DataZlozeniaWniosku"), "Czas"), pkd: pkdDots(pkd), others,
    adeAsked: attr(xml, "AdresDoEDoreczen", "UtworzenieAktualizacjaDanych") === "1", adeEmail: text(ade, "Email"),
    adeOwn: text(ade, "AdresDoEDoreczenNiepublicznegoDostawcy"),
  };
}

export function readCeidgToken(config: string): string | null {
  const f = join(config, TOKEN_FILE);
  const t = existsSync(f) ? readFileSync(f, "utf8").trim() : "";
  return t || null;
}

/** Keeps the key (600). */
export function saveCeidgToken(config: string, token: string): void {
  const f = join(config, TOKEN_FILE);
  writeFileSync(f, `${token.trim()}\n`, { mode: 0o600 });
  chmodSync(f, 0o600);
}

/** A JWT: three base64url parts. */
export const looksLikeJwt = (t: string) => /^[\w-]+\.[\w-]+\.[\w-]+$/.test(t.trim());

/** The firm by NIP from the CEIDG API: its active entry (else the first). Throws with the HTTP status on a refusal. */
export async function ceidgNow(nip: string, token: string, fetcher: typeof fetch = fetch): Promise<CeidgNow | null> {
  const r = await fetcher(`${CEIDG_API}?nip=${encodeURIComponent(nip)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(15_000),
  });
  if (r.status === 204 || r.status === 404) return null;
  if (!r.ok) throw new Error(`CEIDG ${r.status}`);
  const all: any[] = ((await r.json()) as any)?.firma ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const f = all.find((x) => x?.status === "AKTYWNY") ?? all[0];
  if (!f) return null;
  const main = String(f.pkdGlowny?.kod ?? "");
  const ade = f.adresDoreczenElektronicznych;
  return {
    pkd: pkdDots(main), pkdYear: String(f.rokPkd ?? ""), status: String(f.status ?? ""),
    others: (f.pkd ?? []).map((p: { kod?: string }) => pkdDots(String(p?.kod ?? ""))).filter((k: string) => k && k !== pkdDots(main)),
    ade: typeof ade === "string" ? ade.trim() : String(ade?.adres ?? ade?.adresDoDoreczen ?? "").trim(),
  };
}
