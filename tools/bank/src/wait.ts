// `bank wait`: sleep on a buy that can wait (docs/spending.md). Put the thing on the list; once a night has
// passed (the next day, 12 hours at least) the morning note asks: still want it? Then you buy it or drop it,
// and each drop adds its price to what the list has saved.
import { today as dayOf } from "./io";

export interface WaitItem { what: string; zl?: number; at: number }
export interface WaitList { items: WaitItem[]; dropped: WaitItem[] }

const H = 3600_000;
export const emptyWait = (): WaitList => ({ items: [], dropped: [] });
/** The night has passed: a later day, and 12 hours at least. */
export const ready = (i: WaitItem, now: number) => dayOf(now) > dayOf(i.at) && now - i.at >= 12 * H;
const price = (i: WaitItem) => (i.zl ? ` (${i.zl} zł)` : "");

/** `bank wait WORDS [ZL]`, `bank wait WORDS bought|drop`: the new list and what to say. */
export function waitEdit(l: WaitList, args: string[], now: number): { list: WaitList; said: string } {
  const last = args.at(-1) ?? "", end = last === "bought" || last === "drop" ? last : Number(last) > 0 ? Number(last) : undefined;
  const what = (end === undefined ? args : args.slice(0, -1)).join(" ").trim().toLowerCase();
  if (!what) throw new Error("usage: bank wait WORDS [ZL] | bank wait WORDS bought | bank wait WORDS drop");
  const has = l.items.find((i) => i.what === what);
  if (end === "bought" || end === "drop") {
    if (!has) throw new Error(`not on the list: ${what}`);
    const items = l.items.filter((i) => i !== has);
    if (end === "bought") return { list: { ...l, items }, said: `bought: ${what}, off the list` };
    const list = { items, dropped: [...l.dropped, { ...has, at: now }] };
    return { list, said: `dropped: ${what}${price(has)}. The list has saved ${saved(list)} zł so far.` };
  }
  if (has) return { list: l, said: `${what} is on the list already, since ${dayOf(has.at)}` };
  const item: WaitItem = { what, at: now, ...(end ? { zl: end } : {}) };
  return { list: { ...l, items: [...l.items, item] }, said: `on the list: ${what}${price(item)}. Buy it tomorrow if you still want it.` };
}

export const saved = (l: WaitList) => Math.round(l.dropped.reduce((s, i) => s + (i.zl ?? 0), 0));

/** `bank wait`: each thing, ready or how long still. */
export function formatWait(l: WaitList, now: number): string {
  if (!l.items.length && !l.dropped.length) return "nothing on the list: bank wait desk lamp 100 puts a thing on it";
  const rows = l.items.map((i) => `  ${i.what}${price(i)}: ${ready(i, now) ? "the night has passed: bought or drop?" : "wait till tomorrow"} (since ${dayOf(i.at)})`);
  return [...(rows.length ? rows : ["  nothing waiting now"]), `dropped: ${l.dropped.length}, saved ${saved(l)} zł`].join("\n");
}

/** The lines for the morning note: each thing whose night has passed. */
export const waitNotes = (l: WaitList, now: number) =>
  l.items.filter((i) => ready(i, now)).map((i) => `still want ${i.what}${price(i)}? bank wait ${i.what} bought | drop`);
