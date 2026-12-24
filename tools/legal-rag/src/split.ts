// Cut the text of an act into units the agent can cite: one per article, or one per ustęp for a long article.
// Input: pdftotext -layout of the official PDF. Page heads ("Dziennik Ustaw – 12 – Poz. 592") and line-end hyphens go.

export interface Unit { art: string; ust?: string; part?: number; text: string }

const LONG = 2500; // an article longer than this is cut per ustęp
const PART = 3000; // a ustęp longer than this is cut in parts

/** One line of text: no page heads, no hyphen at a line end, single spaces. */
export function flatten(raw: string): string {
  return raw
    .split("\n")
    .filter((l) => !/^\s*Dziennik Ustaw\s+–\s*\d+\s*–\s*Poz\.\s*\d+\s*$/.test(l) && !/^\s*\f/.test(l.replace(/\S.*/, "")))
    .join("\n")
    .replace(/\f/g, " ")
    .replace(/(\p{Ll})-\s*\n\s*(\p{Ll})/gu, "$1$2")
    .replace(/(\p{Ll})- (\p{Ll})/gu, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

const ART = /(?:^| )Art\. (\d+[a-z]*)\. (?=[\d(A-ZĄĆĘŁŃÓŚŹŻ„§])/gu;
const PARA = /(?:^| )§ (\d+[a-z]*)\. (?=[\d(A-ZĄĆĘŁŃÓŚŹŻ„])/gu;

/** A consolidated text quotes old amending acts first; the act itself starts in the annex. */
export const actBody = (flat: string) => {
  const i = flat.search(/Załącznik do obwieszczenia/i);
  return i < 0 ? flat : flat.slice(i);
};

/**
 * Articles in order; the first copy of an article number wins (later ones sit in footnotes or quotes).
 * A rule (rozporządzenie) has paragraphs instead: then art is "§ 2".
 */
export function articles(flat: string): { art: string; text: string }[] {
  const body = actBody(flat);
  let heads = [...body.matchAll(ART)].map((m) => ({ art: m[1]!, at: m.index! + (m[0].startsWith(" ") ? 1 : 0) }));
  if (heads.length < 2) heads = [...body.matchAll(PARA)].map((m) => ({ art: `§ ${m[1]!}`, at: m.index! + (m[0].startsWith(" ") ? 1 : 0) }));
  flat = body;
  const out: { art: string; text: string }[] = [];
  const seen = new Set<string>();
  heads.forEach((h, i) => {
    const text = flat.slice(h.at, heads[i + 1]?.at ?? flat.length).trim();
    if (seen.has(h.art)) return;
    seen.add(h.art);
    // Repealed; a chapter title may follow ("Art. 81c. (uchylony) Rozdział 11 Informacje podatkowe").
    if (/^(Art\.|§) \d+[a-z]*\. \(uchylon[ya]\)(?: (?:DZIAŁ|Dział|Rozdział|Oddział) .{0,200})?$/.test(text)) return;
    out.push({ art: h.art, text });
  });
  return out;
}

const num = (s: string) => Number.parseInt(s, 10);

/**
 * Ustępy of one article: "1. ... 2. ... 2a. ..." (or "§ 1. ... § 2. ..." in OP and KKS); a number counts only if it
 * goes on from the last one, and not after "ust." or "art." (a reference such as "w ust. 3.").
 */
export function ustepy(text: string): { ust: string; text: string }[] {
  const body = text.replace(/^(Art\.|§) \d+[a-z]*\. /, "");
  const para = /^§ 1\. /.test(body);
  if (!para && !/^1\. /.test(body)) return [];
  const re = para ? /(?<=[.;:)] )§ (\d+[a-z]*)\. (?=[A-ZĄĆĘŁŃÓŚŹŻ„(])/gu : /(?<=[.;:)] )(\d+[a-z]*)\. (?=[A-ZĄĆĘŁŃÓŚŹŻ„(])/gu;
  const cuts: { ust: string; at: number }[] = [{ ust: "1", at: 0 }];
  for (const m of body.matchAll(re)) {
    if (/(?:ust|art|pkt|lit|poz|nr)\. $|§ $/.test(body.slice(Math.max(0, m.index! - 6), m.index!))) continue;
    const cur = num(cuts.at(-1)!.ust), n = num(m[1]!);
    const letter = /[a-z]$/.test(m[1]!);
    if ((n === cur && letter && m[1] !== cuts.at(-1)!.ust) || (n === cur + 1)) cuts.push({ ust: m[1]!, at: m.index! });
  }
  return cuts.map((c, i) => ({ ust: para ? `§ ${c.ust}` : c.ust, text: body.slice(c.at, cuts[i + 1]?.at ?? body.length).trim() }));
}

function parts(text: string): string[] {
  if (text.length <= PART) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > PART) {
    const cut = rest.lastIndexOf(" ", PART);
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut + 1);
  }
  return [...out, rest];
}

export function splitAct(raw: string): Unit[] {
  const out: Unit[] = [];
  for (const a of articles(flatten(raw))) {
    const us = a.text.length > LONG ? ustepy(a.text) : [];
    if (us.length < 2) {
      parts(a.text).forEach((t, i, all) => out.push({ art: a.art, ...(all.length > 1 ? { part: i + 1 } : {}), text: t }));
      continue;
    }
    const head = a.art.startsWith("§") ? `${a.art}. ` : `Art. ${a.art}. `;
    for (const u of us) {
      parts(u.text).forEach((t, i, all) => out.push({ art: a.art, ust: u.ust, ...(all.length > 1 ? { part: i + 1 } : {}), text: head + t }));
    }
  }
  return out;
}

/** "art. 22p ust. 4 PIT", "art. 117ba § 3 OP" */
export const unitCite = (u: Pick<Unit, "art" | "ust" | "part">, act: string) =>
  `${u.art.startsWith("§") ? u.art : `art. ${u.art}`}${u.ust ? (u.ust.startsWith("§") ? ` ${u.ust}` : ` ust. ${u.ust}`) : ""} ${act}${u.part ? ` (cz. ${u.part})` : ""}`;

/** A note in docs/legal: one unit per "## " part, cited as "docs/legal/x.md: <heading>". */
export function splitNote(md: string): { heading: string; text: string }[] {
  const title = md.match(/^# (.+)$/m)?.[1] ?? "";
  return md.split(/^## /m).slice(1).map((s) => {
    const heading = s.split("\n")[0]!.trim();
    return { heading, text: `${title}. ${heading}. ${s.slice(heading.length).replace(/\s+/g, " ").trim()}` };
  });
}
