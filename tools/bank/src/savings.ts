// The app's Oszczędzanie tab (docs/spending.md): all the bank tool knows about where the money goes, in one answer,
// in zł and in Polish. Read-only but for importAllegro: the bank lines come from the daily fetch, the limits from
// `bank cap`, the wait list from `bank wait`, the Allegro orders from the pasted page, and your own notes (what
// you found out and decided) from ~/.config/ksiegowosc/savings.json, which stays on this computer.
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { formOf, latestSnapshot, readJson } from "@ksiegowosc/provider-export/snapshot";
import { type AllegroSummary, type Order, allegroSummary, mergeOrders, parseAllegro } from "./allegro";
import { type Group, classify } from "./classify";
import { paths, readJ, save, settingsOf, today as todayOf } from "./io";
import { mask } from "./match";
import { type BankOp, mergeOps } from "./mbank";
import { capRows } from "./caps";
import { isSpent, spend } from "./spend";
import { type WaitList, emptyWait, ready, saved } from "./wait";

/** For `spend` and the tab: the lines of each account (ops.json and the ones moved aside), with your name, the dues, the booked costs. */
export function spendData(home: string) {
  const P = paths(home);
  const byAcc = new Map<string, BankOp[]>();
  for (const f of existsSync(P.bank) ? readdirSync(P.bank).filter((n) => /^ops(-.+)?\.json$/.test(n)) : []) {
    const s = readJ(join(P.bank, f)) as { account?: string; ops: BankOp[] };
    byAcc.set(s.account ?? f, mergeOps(byAcc.get(s.account ?? f) ?? [], s.ops).ops);
  }
  const dir = latestSnapshot(P.snapshots);
  const arr = (f: string): any[] => (dir && existsSync(join(dir, f)) ? readJson(dir, f) : []);
  const dues = ["income_taxes.json", "insurance_fees.json", "saf_v7_files.json"].flatMap(arr)
    .map((d) => ({ date: String(d.payment_date), amount: gr(Number(d.real_pay || d.to_pay_price || d.sum_amount_price || d.tax_to_pay_price || 0)) }))
    .filter((d) => d.amount > 0);
  const costs = arr("costs.json").map((c) => ({ seller: String(c.seller_name ?? ""), date: String(c.issue_date) }));
  const owners = existsSync(P.company) ? [String(readJ(P.company).name ?? "")] : [];
  const ops = [...byAcc.values()].flat();
  const year = ops.map((o) => o.date).sort().at(-1)?.slice(0, 4) ?? "";
  const form = existsSync(P.settings) ? formOf(settingsOf(home), year) : "";
  return { lines: classify(ops, owners, dues), accounts: byAcc.size, costs, form };
}

export const GROUP_PL: Record<Group, string> = {
  housing: "Mieszkanie i kredyt", bills: "Media", phone: "Telefon i internet", insurance: "Ubezpieczenia", subscriptions: "Subskrypcje",
  accounting: "Księgowość", groceries: "Zakupy spożywcze", convenience: "Żabka i sklepy osiedlowe", delivery: "Dostawy i catering",
  "eating out": "Jedzenie na mieście", transport: "Transport", travel: "Podróże", shopping: "Zakupy (Allegro, sklepy)", fun: "Rozrywka",
  health: "Zdrowie", cash: "Gotówka", fees: "Opłaty bankowe", people: "Przelewy do ludzi", other: "Inne", savings: "Oszczędności",
  own: "Między własnymi kontami", tax: "Podatki i ZUS", income: "Wpływy",
};

const zl = (g: number) => Math.round(g) / 100;
export interface Note { title: string; text: string; save?: string }
export interface Savings {
  today: string;
  bank: null | {
    from: string; to: string; months: number; accounts: number;
    totals: { spent: number; income: number; saved: number; tax: number; own: number; fromPeople: number };
    /** The 12 months to the last line: spent in each, the 5 biggest groups apart and "Pozostałe". */
    monthly: { month: string; total: number; parts: { label: string; zl: number }[] }[];
    groups: { label: string; month: number; year: number; share: number; n: number }[];
    payees: { payee: string; label: string; year: number; n: number }[];
    repeats: { payee: string; label: string; month: number; year: number; months: number; last: string; stopped: boolean; rise: number | null }[];
    ideas: { text: string; year: number | null }[];
  };
  caps: { words: string; limit: number; spent: number; n: number; pace: number }[];
  wait: { items: { what: string; zl: number | null; since: string; ready: boolean }[]; dropped: number; saved: number };
  allegro: AllegroSummary | null;
  notes: Note[];
}

/** The 12 months ending with `to`'s month, oldest first: "2026-01" .. "2026-12". */
const last12 = (to: string) => Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 12 + i, 1)).toISOString().slice(0, 7));

function bankPart(home: string): Savings["bank"] {
  const x = spendData(home);
  if (!x.lines.length) return null;
  const s = spend({ ...x, months: 12 }), per = s.months || 1, top = s.groups.slice(0, 5).map((g) => g.group);
  const monthly = last12(s.to).map((month) => {
    const ls = x.lines.filter((l) => l.date.startsWith(month) && isSpent(l));
    const out = (f: (g: Group) => boolean) => Math.max(0, -ls.filter((l) => f(l.group)).reduce((a, l) => a + l.amount, 0));
    const parts = [...top.map((g) => ({ label: GROUP_PL[g], zl: zl(out((h) => h === g)) })), { label: "Pozostałe", zl: zl(out((h) => !top.includes(h))) }];
    return { month, total: zl(parts.reduce((a, p) => a + p.zl * 100, 0)), parts };
  });
  const t = s.totals;
  return {
    from: s.from, to: s.to, months: s.months, accounts: x.accounts,
    totals: { spent: zl(t.spent), income: zl(t.income), saved: zl(t.saved), tax: zl(t.tax), own: zl(t.own), fromPeople: zl(t.fromPeople) },
    monthly,
    groups: s.groups.map((g) => ({ label: GROUP_PL[g.group], month: zl(g.out / per), year: zl((g.out * 12) / per), share: Math.round((g.out * 100) / (t.spent || 1)), n: g.n })),
    payees: s.payees.slice(0, 15).map((p) => ({ payee: mask(p.payee), label: GROUP_PL[p.group], year: zl((p.out * 12) / per), n: p.n })),
    repeats: s.repeats.map((r) => ({ payee: mask(r.payee), label: GROUP_PL[r.group], month: zl(r.now), year: zl(r.now * 12), months: r.months, last: r.last, stopped: r.stopped, rise: r.rise ? zl(r.rise.from) : null })),
    ideas: s.ideas.map((i) => ({ text: mask(i.pl), year: i.year === undefined ? null : zl(i.year) })),
  };
}

/** savings.json: { notes: [{ title, text, save? }] }; anything else in it is left out. */
function notesOf(f: string): Note[] {
  if (!existsSync(f)) return [];
  const v = readJ(f)?.notes;
  return (Array.isArray(v) ? v : []).filter((n) => typeof n?.title === "string" && typeof n?.text === "string")
    .map((n) => ({ title: n.title, text: n.text, ...(typeof n.save === "string" ? { save: n.save } : {}) }));
}

const ordersOf = (home: string): Order[] => (existsSync(paths(home).allegro) ? readJ(paths(home).allegro) : []);

/** GET /api/savings: the whole tab. */
export function savings(home: string, now: number): Savings {
  const P = paths(home), today = todayOf(now);
  const limits: Record<string, number> = existsSync(P.caps) ? readJ(P.caps) : {};
  const caps = Object.keys(limits).length ? capRows(spendData(home).lines, limits, today) : [];
  const list: WaitList = existsSync(P.wait) ? readJ(P.wait) : emptyWait();
  const orders = ordersOf(home);
  return {
    today,
    bank: bankPart(home),
    caps: caps.map((c) => ({ words: c.words, limit: zl(c.limit), spent: zl(c.spent), n: c.n, pace: zl(c.pace) })),
    wait: { items: list.items.map((i) => ({ what: i.what, zl: i.zl ?? null, since: todayOf(i.at), ready: ready(i, now) })), dropped: list.dropped.length, saved: saved(list) },
    allegro: orders.length ? allegroSummary(orders, today) : null,
    notes: notesOf(P.savings),
  };
}

/** `bank allegro` and POST /api/savings/allegro: the orders in the pasted page added to the saved ones (0600). */
export function importAllegro(home: string, text: string): { found: number; added: number; orders: number } {
  const found = parseAllegro(text);
  if (!found.length) throw new Error("no Allegro orders in the text: copy the whole page allegro.pl/moje-allegro/zakupy/kupione (Ctrl+A, Ctrl+C)");
  const m = mergeOrders(ordersOf(home), found);
  save(paths(home).allegro, m.orders);
  rmSync(join(dirname(paths(home).allegro), "note.txt"), { force: true });
  return { found: found.length, added: m.added, orders: m.orders.length };
}

/**
 * The daily fetch: once the last paste (orders.json's time) is over 30 days old, a line for the morning note in
 * allegro/note.txt (remind reads it); fresh, or no orders ever, no note. Helium's extension (allegro-ext) refreshes it weekly, so a note means it stopped (logged out, Helium closed).
 */
export function allegroNote(home: string, now: number): string | undefined {
  const P = paths(home).allegro, note = join(dirname(P), "note.txt");
  const days = existsSync(P) ? Math.floor((now - statSync(P).mtimeMs) / 86_400_000) : 0;
  if (days <= 30) return void rmSync(note, { force: true });
  const line = `allegro: no new orders for ${days} days (Helium logged out of Allegro?); log in there, or Oszczędzanie tab: "Otwórz Allegro", Ctrl+A, Ctrl+C, paste in the box ("Dodaj zamówienia")`;
  writeFileSync(note, `${line}\n`, { mode: 0o600 });
  return line;
}
