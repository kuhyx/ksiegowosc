// The 19% health cap (art. 30c ust. 2 pkt 2 PIT) of a year comes in an obwieszczenie of the Minister of Finance in
// Monitor Polski, out each November for the next year (2027: M.P. 2026 poz. 1163, of 16 November 2026). This finds it
// on api.sejm.gov.pl (ELI, GET only, host-locked), reads the sum from its PDF and says if the tool's table
// HEALTH_CAP_19 (packages/domain/src/forms.ts) lacks it or holds another sum. docs/liniowy.md.
import { HEALTH_CAP_19, formatPln, gr, type Grosze } from "@ksiegowosc/domain";

export const SEJM_HOST = "api.sejm.gov.pl";
const TITLE = "zaliczanej do kosztów uzyskania przychodów lub odliczanej od dochodu";

export interface Res { status: number; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }
export type Get = (url: string) => Promise<Res>;
/** The PDF's text (pdftotext); injected so tests need no PDF. */
export type PdfText = (pdf: Uint8Array) => string;

export interface Notice { year: number; eli: string; cite: string; amount: Grosze }

async function get(f: Get, url: string): Promise<Res> {
  if (new URL(url).host !== SEJM_HOST || !url.startsWith("https://")) throw new Error("host lock: api.sejm.gov.pl only");
  const r = await f(url);
  if (r.status !== 200) throw new Error(`sejm API: HTTP ${r.status}`);
  return r;
}

/** "w roku 2027 nie może przekroczyć 15 100 zł" -> 2027 and 15100 zł; undefined if the text has no such line. */
export function capFromText(text: string): { year: number; amount: Grosze } | undefined {
  const m = text.replace(/\s+/g, " ").match(/w roku (20\d\d) nie może przekroczyć (\d{1,3}(?: \d{3})*(?:,\d\d)?) zł/);
  if (!m) return undefined;
  const [zl, g = "00"] = m[2]!.replace(/ /g, "").split(",");
  return { year: Number(m[1]), amount: gr(Number(zl) * 100 + Number(g)) };
}

/** The notice for `year` on api.sejm.gov.pl, or undefined if not out yet. Throws if the API is down or refuses. */
export async function findCapNotice(year: number, f: Get, pdfText: PdfText): Promise<Notice | undefined> {
  const url = `https://${SEJM_HOST}/eli/acts/search?publisher=MP&type=Obwieszczenie&title=${encodeURIComponent(`${TITLE}, w roku ${year}`)}&limit=50`;
  const body = await (await get(f, url)).text();
  if (!body.trimStart().startsWith("{")) throw new Error("sejm API refused the call (its firewall); try later");
  const items = (JSON.parse(body) as { items?: { ELI: string; title: string; displayAddress?: string }[] }).items ?? [];
  const hit = items.find((i) => i.title.includes(TITLE) && i.title.trimEnd().endsWith(`w roku ${year}`));
  if (!hit) return undefined;
  const pdf = new Uint8Array(await (await get(f, `https://${SEJM_HOST}/eli/acts/${hit.ELI}/text.pdf`)).arrayBuffer());
  const cap = capFromText(pdfText(pdf));
  if (!cap || cap.year !== year) throw new Error(`${hit.ELI}: no "w roku ${year} nie może przekroczyć ... zł" in its text`);
  const [, y, pos] = hit.ELI.split("/");
  return { year, eli: hit.ELI, cite: hit.displayAddress ?? `M.P. ${y} poz. ${pos}`, amount: cap.amount };
}

/** The years to look for on `today`: this year's cap if the table lacks it; next year's from 1 October. */
export function yearsToCheck(today: string, table: Record<number, Grosze> = HEALTH_CAP_19): number[] {
  const y = Number(today.slice(0, 4));
  return [y, y + 1].filter((n) => !(n in table) && (n === y || today.slice(5) >= "10-01"));
}

/** What the user should know about the notice of `year` (found or not) against the table; "" if all is well. */
export function capNote(year: number, n: Notice | undefined, today: string, table: Record<number, Grosze> = HEALTH_CAP_19): string {
  const have = table[year];
  if (n && have !== undefined && have !== n.amount) {
    return `WARN health cap ${year}: ${n.cite} says ${formatPln(n.amount)} zł, the tool has ${formatPln(have)} zł. Fix HEALTH_CAP_19 in packages/domain/src/forms.ts`;
  }
  if (n && have === undefined) {
    return `NEW health cap ${year} on 19%: ${formatPln(n.amount)} zł (${n.cite}). Add ${year}: gr(${n.amount}) to HEALTH_CAP_19 in packages/domain/src/forms.ts`;
  }
  if (!n && have === undefined && Number(today.slice(0, 4)) >= year) {
    const known = Object.keys(table).map(Number).filter((k) => k < year);
    const last = known.length ? Math.max(...known) : undefined;
    return `WARN health cap ${year}: not found on api.sejm.gov.pl yet; the tool uses ${last ?? "?"}'s ${last ? formatPln(table[last]!) : "?"} zł`;
  }
  return "";
}
