// MF EUREKA (eureka.mf.gov.pl): tax rulings (interpretacje indywidualne, ogólne, objaśnienia), public API, no key.
// Read only: search (POST with a query, it changes nothing) and GET of one ruling. Host locked; a test checks it.
import type { Row } from "./db";

export const EUREKA_HOST = "eureka.mf.gov.pl";
const API = `https://${EUREKA_HOST}/api/public/v1`;
type Res = { status: number; json(): Promise<unknown> };
export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Res>;

export interface RulingHead { id: string; sig: string; date: string; title: string; kind: string }

const lock = (url: string) => {
  if (new URL(url).host !== EUREKA_HOST) throw new Error("host lock");
  return url;
};
export const rulingUrl = (id: string) => `https://${EUREKA_HOST}/informacje/podglad/${encodeURIComponent(id)}`;

/** The newest rulings that match the words, newest first. */
export async function searchRulings(q: string, size = 10, f: Fetch = fetch): Promise<RulingHead[]> {
  const url = lock(`${API}/wyszukiwarka/informacje?size=${size}&page=0&sort=DT_WYD%2Cdesc`);
  const body = { filter: {}, columns: ["KATEGORIA_INFORMACJI", "SYG", "DT_WYD", "AUTOR", "ID_INFORMACJI", "TEZA"],
    searchInFullPhrase: false, searchInContent: true, searchInSynonyms: false, searchQuery: q, warunkiDodatkowe: [] };
  const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status !== 200) throw new Error(`EUREKA: HTTP ${r.status}`);
  const j = (await r.json()) as { results?: Record<string, unknown>[] };
  return (j.results ?? []).map((x) => ({
    id: String(x.ID_INFORMACJI ?? ""), sig: String(x.SYG ?? ""), date: String(x.DT_WYD ?? "").slice(0, 10),
    title: String(x.TEZA ?? ""), kind: [x.KATEGORIA_INFORMACJI].flat().join(", "),
  }));
}

/** HTML of a ruling to plain text. */
export function htmlText(html: string): string {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&quot;/g, "\"").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

/** The whole text of one ruling. */
export async function getRuling(id: string, f: Fetch = fetch): Promise<string> {
  if (!/^\d+$/.test(id)) throw new Error("ruling id must be a number");
  const r = await f(lock(`${API}/informacje/${id}`), { method: "GET" });
  if (r.status !== 200) throw new Error(`EUREKA: HTTP ${r.status}`);
  const j = (await r.json()) as { dokument?: { fields?: { key: string; value?: unknown }[] } };
  const field = (k: string) => j.dokument?.fields?.find((x) => x.key === k)?.value;
  return htmlText(String(field("TRESC_INTERESARIUSZ") ?? field("TRESC") ?? ""));
}

/** Rows for the library: the ruling cut in parts of about 3,000 letters, each cited by its signature. */
export function rulingRows(h: RulingHead, text: string): Row[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > 3000) { const cut = rest.lastIndexOf(" ", 3000); parts.push(rest.slice(0, cut)); rest = rest.slice(cut + 1); }
  parts.push(rest);
  return parts.map((t, i) => ({
    kind: "ruling", source: "EUREKA", cite: parts.length > 1 ? `${h.sig} (cz. ${i + 1})` : h.sig,
    ref: `${h.kind}, ${h.date}`, url: rulingUrl(h.id), date: h.date, text: `${h.title}\n${t}`,
  }));
}
