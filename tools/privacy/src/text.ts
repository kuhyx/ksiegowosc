// What a text holds that could be somebody's data: numbers, amounts, addresses, ids. Both sides of the check use it:
// the private files on this PC (live.ts) and the text that wants to become public (scan.ts).

/** One data-like thing in a text; at = its place in the text. */
export interface Found { value: string; at: number }

const MIXED = /(?<![\w+/=-])(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{12,}/gi;
const STAMP = /\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/g;
/** 2026-12-31, 20261231, 31.12.2026, 31122026: also with a word glued to it (JPK_20261231). */
const DATE = /(?<!\d)(?:(?:19|20)\d\d-?[01]\d-?[0-3]\d(?:T[\d:.]+Z?)?|[0-3]\d[.-]?[01]\d[.-]?20\d\d)(?!\d)/g;
const AMOUNT = /(?<![\w.,])(\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+|\d+)([.,])(\d\d)(?![\w%]|[.,]\d)/g;
/** 123456, 1_234_567, 1_234_56, 1234_56; not 1_10_2026. */
const WHOLE = /(?<![\w.,-])(?:\d{1,3}(?:_\d{3})+(?:_\d\d)?|\d+_\d\d|\d{5,})(?![\w-]|[.,]\d)/g;
const MAIL = /[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi;

export const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;

export function all(re: RegExp, text: string): Found[] {
  return [...text.matchAll(re)].map((m) => ({ value: m[0], at: m.index }));
}

/** The text with every match blanked: the places of the rest stay. */
export const blank = (re: RegExp, text: string): string => text.replace(re, (m) => " ".repeat(m.length));

/** Lower case, no Polish marks, one kind of space. As long as the input, so places stay. */
export function plain(text: string): string {
  return text.replace(/[^\x00-\x7f]/g, (c) => {
    if (c === "ł" || c === "Ł") return "l";
    if (c === "\u00a0" || c === "\u202f") return " ";
    const base = c.normalize("NFD")[0] ?? c;
    return c.length === 1 ? base : c;
  }).toLowerCase();
}

export const digitsOf = (s: string): string => s.replace(/\D/g, "");

/** Numbers of 8 digits or more, with their spaces, dashes and underscores taken out. No dates. */
export function numbers(text: string): Found[] {
  return all(/\d(?:[ \u00a0_-]?\d){7,}/g, blank(DATE, text)).map((f) => ({ value: digitsOf(f.value), at: f.at }));
}

/** A number nobody would think is real: 00000000, 11111111, 1234567890, 2000000000. */
export const isDummy = (digits: string): boolean => new Set(digits).size <= 2 || digits.endsWith("000000") || "123456789012345678901234567890".startsWith(digits);

/** Amounts in grosze: "1 234,56", "1234.56", and whole numbers as code writes grosze (123456, 1_234_56). */
export function amounts(text: string): Found[] {
  const written = [...text.matchAll(AMOUNT)].map((m) => ({ value: digitsOf(m[1] as string) + m[3], at: m.index }));
  const whole = all(WHOLE, blank(DATE, text)).map((f) => ({ value: digitsOf(f.value), at: f.at }));
  return [...written, ...whole].map((f) => ({ value: f.value.replace(/^0+(?=\d)/, ""), at: f.at }));
}

/** Tokens of letters and digits, 12 or longer: uuids, session ids, KSeF numbers, keys. Not a name with a year
 *  or a version in it (JPK_V7M_2026-11, X509Certificate): without its dates an id still has 4 digits. */
export const tokens = (text: string): Found[] =>
  all(MIXED, text).filter((f) => digitsOf(f.value.replace(DATE, "").replace(/20\d\d([-/]\d\d)?/g, "")).length >= 4)
    .map((f) => ({ value: f.value.toLowerCase(), at: f.at }));
export const mails = (text: string): Found[] => all(MAIL, text).map((f) => ({ value: f.value.toLowerCase(), at: f.at }));
/** The domains kept for examples (RFC 2606): nobody has a mailbox there. */
export const isNobodysMail = (mail: string): boolean => /[@.]example(?:\.\w+)?$|\.(?:test|invalid)$/.test(mail);
/** Moments to the second. */
export const stamps = (text: string): Found[] => all(STAMP, text).map((f) => ({ value: f.value.replace(" ", "T"), at: f.at }));
/** The words, plain. */
export const words = (text: string): Found[] => all(/[a-z0-9]+/g, plain(text));
