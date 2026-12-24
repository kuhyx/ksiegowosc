// Data-like things that are refused in a public text unless known.txt lists them as invented (docs/privacy.md).
import { all, amounts, blank, digitsOf, isDummy, isNobodysMail, mails, type Found } from "./text";

export interface Suspect extends Found { kind: string }

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const KSEF = /\b\d{10}-\d{8}-[0-9A-F]{6}-?[0-9A-F]{6}-[0-9A-F]{2}\b/g;

const weighted = (d: string, weights: number[]): number => weights.reduce((sum, w, i) => sum + w * Number(d[i]), 0);

export const isNip = (d: string): boolean => d.length === 10 && weighted(d, [6, 5, 7, 2, 3, 4, 5, 6, 7]) % 11 === Number(d[9]);
export const isRegon = (d: string): boolean =>
  (d.length === 9 && (weighted(d, [8, 9, 2, 3, 4, 5, 6, 7]) % 11) % 10 === Number(d[8])) ||
  (d.length === 14 && (weighted(d, [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8]) % 11) % 10 === Number(d[13]));
/** The check digit, and a real day in the first six digits (the century is added to the month). */
export function isPesel(d: string): boolean {
  if (d.length !== 11 || (10 - (weighted(d, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]) % 10)) % 10 !== Number(d[10])) return false;
  const month = Number(d.slice(2, 4)) % 20;
  const day = Number(d.slice(4, 6));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}
export function isNrb(d: string): boolean {
  return d.length === 26 && BigInt(`${d.slice(2)}2521${d.slice(0, 2)}`) % 97n === 1n;
}
export function isCard(d: string): boolean {
  const sum = [...d].reverse().reduce((s, c, i) => s + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][Number(c)] as number : Number(c)), 0);
  return d.length === 16 && /^[2-6]/.test(d) && sum % 10 === 0;
}

/** Rules that one pattern tells. The value is kept as written. */
const PATTERNS: [string, RegExp][] = [
  ["uuid", UUID],
  ["ksef", KSEF],
  ["edoreczenia", /\bAE:PL-[0-9A-Z-]{10,}/g],
  ["phone", /\+48[ \u00a0-]?\d{3}[ \u00a0-]?\d{3}[ \u00a0-]?\d{3}\b/g],
  ["postcode", /(?<![\w-])\d\d-\d{3} \p{Lu}\p{Ll}+/gu],
  ["home", /\/(?:home|Users)\/[\w.-]+/g],
  ["host", /\b[\w-]+(?:\.[\w-]+)*\.duckdns\.org\b/gi],
  ["lan", /\b(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g],
  ["owner", /(?<!\bcom[./])\bkuhy\b(?!-credit)/gi], // not the package id, nor the tag of a package the app takes
  ["key", /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[\w-]{35}|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}|\bsk-[\w-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAGE-SECRET-KEY-1\w+|\beyJ[\w-]{10,}\.eyJ[\w-]+/g],
];

/** Numbers with a check digit that fits; first the longest. */
const NUMBERS: [string, RegExp, (d: string) => boolean][] = [
  ["account", /\bPL ?\d\d(?:[ \u00a0]?\d{4}){6}\b/g, () => true],
  ["account", /(?<![\w-])\d\d(?:[ \u00a0]?\d{4}){6}(?![\w-])/g, isNrb],
  ["card", /(?<![\w-])\d{4}(?:[ \u00a0-]?\d{4}){3}(?![\w-])/g, isCard],
  ["nip", /(?<![\w-])(?:PL)?(?:\d{10}|\d{3}-\d{3}-\d\d-\d\d|\d{3}-\d\d-\d\d-\d{3})(?![\w-])/g, isNip],
  ["pesel", /(?<![\w-])\d{11}(?![\w-])/g, isPesel],
  ["regon", /(?<![\w-])(?:\d{9}|\d{14})(?![\w-])/g, isRegon],
];

/** Amounts with grosze, as a person writes them: "12,34", "123.45", "12.34 zł". 12.12 can be a day, so it needs a currency. */
function writtenAmounts(text: string): Found[] {
  return amounts(text).filter(({ value, at }) => {
    const written = /^[\d \u00a0\u202f.,]*\d/.exec(text.slice(at, at + 24))?.[0] ?? "";
    if (value.endsWith("00") || !/^\d[\d \u00a0\u202f.,]*[.,]\d\d/.test(written)) return false;
    const sum = /^\d[\d \u00a0\u202f.,]*?[.,]\d\d(?!\d)/.exec(written)?.[0] ?? "";
    return sum.at(-3) === "," || value.length >= 5 || /^\s?(?:zł|zl|PLN|EUR|USD|€|\$)/i.test(text.slice(at + sum.length));
  });
}

/** What nobody can own: mailboxes at example.com, ids and codes of zeros. */
const NOBODY: Record<string, RegExp> = {
  uuid: /^[0-]+$/,
  edoreczenia: /^AE:PL-00000-00000-/,
  postcode: /^00-000 /,
  phone: /^\D*48\D*(?:0\D*)+$/,
};
const isNobody = ({ kind, value }: Suspect): boolean => (kind === "email" && isNobodysMail(value)) || (NOBODY[kind]?.test(value) ?? (/^\d{9,}$/.test(value) && isDummy(value)));

/** Every suspect of a text, in the order of the text. */
export function suspects(text: string): Suspect[] {
  const out: Suspect[] = mails(text).map((f) => ({ ...f, kind: "email" }));
  let rest = text;
  for (const [kind, re] of PATTERNS) {
    out.push(...all(re, rest).map((f) => ({ ...f, kind })));
    rest = blank(re, rest);
  }
  for (const [kind, re, fits] of NUMBERS) {
    const hits = all(re, rest).filter((f) => fits(digitsOf(f.value)));
    out.push(...hits.map((f) => ({ kind, value: digitsOf(f.value), at: f.at })));
    for (const h of hits) rest = rest.slice(0, h.at) + " ".repeat(h.value.length) + rest.slice(h.at + h.value.length);
  }
  out.push(...writtenAmounts(rest).map((f) => ({ ...f, kind: "amount" })));
  return out.filter((s) => !isNobody(s)).sort((a, b) => a.at - b.at);
}
