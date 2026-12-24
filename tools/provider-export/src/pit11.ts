// The PIT-11 a payer sends you (by the end of February; also in e-Urząd Skarbowy), read into tax.json "jobs"
// (pit36-dry.ts counts it into the PIT-36). From its XML (the e-Deklaracje form, P_<box>) or the PDF's text.
// Boxes of PIT-11(29) (the form for 2023 on; podatki.gov.pl), part E: przychód, koszty, zaliczka of each row that
// is taxed on the scale: 1 praca (29, 30, 33), 5 działalność wykonywana osobiście (54, 55, 57), 6 umowa zlecenia
// (58, 59, 61), 15 inne źródła (90, 91, 94); 95 the social ZUS you deduct. Rows 2, 3, 7, 8 and 11 hold pay tax-free
// under the reliefs for the young and the retired: their przychód does not count, but an advance taken on them does.
import { plainAmount } from "./pit-income";

export interface Pit11 {
  year: number; korekta: boolean; payer: string; nip: string;
  pay: string; costs: string; socialZus: string; advance: string; free: string;
}

const TAXED: [number, number, number][] = [[29, 30, 33], [54, 55, 57], [58, 59, 61], [90, 91, 94]];
const FREE: [number, number][] = [[36, 40], [43, 47], [62, 65], [66, 69], [78, 80]];
const SOCIAL = 95;

const tag = (xml: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)<`))?.[1]?.trim();
const part = (xml: string, n: string) => xml.match(new RegExp(`<(?:\\w+:)?${n}\\b[\\s\\S]*?</(?:\\w+:)?${n}>`))?.[0] ?? "";
const digits = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

/** Sums in grosze as "123.45". */
const toZl = (g: number) => `${Math.floor(g / 100)}.${String(g % 100).padStart(2, "0")}`;
const grOf = (s: string | undefined) => {
  const a = plainAmount(s);
  return a === undefined ? 0 : Number(a.replace(".", ""));
};

function build(year: number, korekta: boolean, payer: string, nip: string, box: (n: number) => string | undefined): Pit11 {
  const sum = (ns: number[]) => ns.reduce((a, n) => a + grOf(box(n)), 0);
  return {
    year, korekta, payer, nip,
    pay: toZl(sum(TAXED.map((r) => r[0]))), costs: toZl(sum(TAXED.map((r) => r[1]))),
    advance: toZl(sum([...TAXED.map((r) => r[2]), ...FREE.map((r) => r[1])])),
    socialZus: toZl(sum([SOCIAL])), free: toZl(sum(FREE.map((r) => r[0]))),
  };
}

/** A PIT-11 from its XML; undefined when the file is some other form. `me`: your PESEL or NIP; a PIT-11 of
 * someone else is skipped (the taxpayer is Podmiot2). */
export function pit11FromXml(xml: string, me = ""): Pit11 | undefined {
  const form = xml.match(/kodSystemowy="([^"]+)"/)?.[1] ?? "";
  const year = Number(tag(xml, "Rok"));
  if (!/^PIT-11 \(\d+\)$/.test(form) || !year) return undefined;
  const p1 = part(xml, "Podmiot1"), p2 = part(xml, "Podmiot2");
  const mine = digits(me);
  if (mine && ![digits(tag(p2, "PESEL")), digits(tag(p2, "NIP"))].includes(mine)) return undefined;
  const payer = tag(p1, "PelnaNazwa") ?? [tag(p1, "ImiePierwsze"), tag(p1, "Nazwisko")].filter(Boolean).join(" ");
  return build(year, tag(xml, "CelZlozenia") === "2", payer || "płatnik", digits(tag(p1, "NIP")), (n) => tag(xml, `P_${n}`));
}

/**
 * A PIT-11 from `pdftotext -layout` of its PDF: the form prints each box number ("58.") over its field, so the sum
 * sits on that line or the next two, from that column on, before the next box. undefined if it is not a PIT-11.
 */
export function pit11FromPdfText(text: string): Pit11 | undefined {
  if (!/PIT-11\s*\(\d+\)/.test(text) || !/INFORMACJA O PRZYCHODACH/i.test(text)) return undefined;
  const year = Number(text.match(/\b4\.\s*Rok\D{0,80}?(20\d\d)/)?.[1]);
  if (!year) return undefined;
  const lines = text.split("\n");
  const box = (n: number) => {
    for (const [i, l] of lines.entries()) {
      const at = l.search(new RegExp(`(^|\\s)${n}\\.(\\s|$)`));
      if (at < 0) continue;
      const next = l.slice(at + 1).search(/\s\d{1,3}\.(\s|$)/);
      const end = next < 0 ? Infinity : at + 1 + next;
      for (const raw of [l.slice(at + String(n).length + 1, end), ...lines.slice(i + 1, i + 3).map((x) => x.slice(Math.max(0, at - 4), end))]) {
        const row = raw.replace(/\s*zł\S?\s*(\d\d)\s*gr/g, ",$1");
        const hit = row.match(/\d[\d  ]*,\d\d/);
        if (hit) return hit[0];
      }
      return undefined;
    }
    return undefined;
  };
  const nip = digits(text.match(/Identyfikator podatkowy NIP[^\n]*\n(?:[^\n]*\n){0,2}?[^\d\n]*(\d{10})\b/)?.[1]);
  const payer = text.match(/Nazwa pełna[^\n]*\n\s*([^\n]+?)\s*(?:\n|$)/)?.[1]?.trim() ?? "";
  return build(year, /korekta informacji\s*[x×✓☒]|\b2\.\s*korekta/i.test(text), payer || "płatnik", nip, box);
}

/** tax.json text with this PIT-11 in jobs[year]: it takes the place of an earlier one of the same payer (by NIP,
 * else by name), where that one stood; other keys kept. */
export function withJob(taxJson: string, p: Pit11, file: string): string {
  const cfg = taxJson.trim() ? JSON.parse(taxJson) : {};
  const jobs: any[] = cfg.jobs?.[p.year] ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const same = (j: { nip?: string; payer?: string }) => (p.nip ? j.nip === p.nip : j.payer === p.payer);
  const job = { payer: p.payer, nip: p.nip, pay: p.pay, costs: p.costs, socialZus: p.socialZus, advance: p.advance,
    ...(p.korekta ? { korekta: true } : {}), file };
  const at = jobs.findIndex(same);
  const next = at < 0 ? [...jobs, job] : jobs.map((j, i) => (i === at ? job : j)).filter((j, i) => i === at || !same(j));
  return JSON.stringify({ ...cfg, jobs: { ...(cfg.jobs ?? {}), [String(p.year)]: next } }, null, 2) + "\n";
}
