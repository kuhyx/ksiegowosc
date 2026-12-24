// One text that wants to become public, against the owner's real values and the data-like rules (docs/privacy.md).
import type { Live } from "./live";
import { suspects } from "./rules";
import { amounts, lineAt, mails, numbers, plain, stamps, tokens, words } from "./text";

/** where = "file:line"; shown = the value with its middle hidden, as the output may land in a public log. */
export interface Finding { where: string; kind: string; live: boolean; shown: string; value: string }
export type Known = Set<string>;

export const mask = (v: string): string => (v.length <= 4 ? "…" : `${v[0]}…${v.at(-1)} (${v.length})`);

/** known.txt: "kind value" a line; # starts a remark. */
export const parseKnown = (text: string): Known => new Set(text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));

/** The real values in a text: [kind, value, place]. */
export function liveIn(text: string, live: Live): [string, string, number][] {
  const out: [string, string, number][] = [];
  const { sets } = live;
  for (const { value, at } of numbers(text)) {
    // A number can stand glued to the next one ("12 345 678 90 2026"): look at every part of 9 digits or more.
    for (const w of [value, ...windows(value)]) if (sets.number.has(w)) out.push(["number", w, at]);
  }
  for (const { value, at } of amounts(text)) if (sets.amount.has(value)) out.push(["amount", value, at]);
  for (const { value, at } of mails(text)) if (sets.email.has(value)) out.push(["email", value, at]);
  for (const { value, at } of tokens(text)) if (sets.id.has(value)) out.push(["id", value, at]);
  for (const { value, at } of stamps(text)) if (sets.time.has(value)) out.push(["time", value, at]);
  const list = words(text);
  list.forEach((w, i) => {
    const hit = live.phrases.get(w.value)?.find((p) => p.every((x, k) => list[i + k]?.value === x));
    if (hit) out.push(["name", hit.join(" "), w.at]);
  });
  const low = plain(text);
  for (const part of live.parts) if (low.includes(part)) out.push(["private list", part, low.indexOf(part)]);
  return out;
}

function windows(digits: string): string[] {
  const out: string[] = [];
  for (let size = digits.length - 1; size >= 9; size--) for (let i = 0; i + size <= digits.length; i++) out.push(digits.slice(i, i + size));
  return out;
}

/** What must not go public in one text. A real value is refused even when known.txt lists it. */
export function scan(name: string, text: string, live: Live | undefined, known: Known): Finding[] {
  const found = new Map<string, Finding>();
  const add = (kind: string, value: string, at: number, isLive: boolean) => {
    const f = { where: `${name}:${lineAt(text, at)}`, kind, live: isLive, shown: mask(value), value };
    const key = `${f.where} ${value}`;
    if (!found.has(key)) found.set(key, f);
  };
  if (live) for (const [kind, value, at] of liveIn(text, live)) add(kind, value, at, true);
  for (const { kind, value, at } of suspects(text)) if (!known.has(`${kind} ${value}`)) add(kind, value, at, false);
  return [...found.values()];
}
