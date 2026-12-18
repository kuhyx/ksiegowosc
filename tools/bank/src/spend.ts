// Where the money goes (docs/spending.md): from the lines classify.ts grouped, the sums, the payments that
// repeat, and ideas to cut. Pure: the CLI feeds it the lines of all accounts, the firm's booked costs and the tax form.
import type { Grosze } from "@ksiegowosc/domain";
import { type Group, type Line, days, norm } from "./classify";
import { mask } from "./match";

export const NOT_SPENT = new Set<Group>(["savings", "own", "tax", "income"]);
/** Bills that come each month: a repeat here may change in sum, so we watch its price. */
const FIXED = new Set<Group>(["housing", "bills", "phone", "insurance", "subscriptions", "accounting"]);
/** What a firm on skala or liniowy may book as a cost, when the work needs it. */
const WORK = new Set<Group>(["phone", "subscriptions", "accounting"]);

export interface Repeat {
  payee: string; group: Group; months: number; last: string;
  /** What one month costs now: the mean of the last 3 months with a line; `amounts`: the lines of the last month. */
  now: Grosze; amounts: Grosze[];
  /** No line in the 45 days before the end of the data: did it stop? */
  stopped: boolean;
  /** The month at the start cost less: from, and the day of its first line. */
  rise?: { from: Grosze; since: string };
}
/** An idea, in English for the CLI and in Polish (`pl`) for the app's Oszczędzanie tab. */
export interface Idea { text: string; pl: string; year?: Grosze }
export interface Spend {
  from: string; to: string; months: number;
  totals: { spent: Grosze; income: Grosze; saved: Grosze; tax: Grosze; own: Grosze; fromPeople: Grosze };
  groups: { group: Group; out: Grosze; n: number }[];
  payees: { payee: string; group: Group; out: Grosze; n: number }[];
  repeats: Repeat[];
  ideas: Idea[];
}
export interface Cost { seller: string; date: string }
export interface SpendInput { lines: Line[]; months: number; costs: Cost[]; form: string }

/** Money spent: not saved, moved, tax or income; for people, only what went out. */
export const isSpent = (l: Line) => !NOT_SPENT.has(l.group) && (l.group !== "people" || l.amount < 0);
export const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0) as Grosze;
const group = <T, K>(xs: T[], key: (x: T) => K) => xs.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map<K, T[]>());
const desc = <T extends { out: number }>(xs: T[]) => xs.sort((a, b) => b.out - a.out);

/** The repeats of one payee: lines in 3 months or more; outside the monthly bills, the same sum (5%) in 3 months. */
function repeatOf(payee: string, ls: Line[], to: string): Repeat | undefined {
  const out = ls.filter((l) => l.amount <= -200).sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = group(out, (l) => l.date.slice(0, 7));
  if (byMonth.size < 3) return undefined;
  const g = out[0]!.group, last = out.at(-1)!;
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * 0.05;
  if (!FIXED.has(g) && (out.length > 2 * byMonth.size || [...byMonth.values()].filter((m) => m.some((l) => near(l.amount, last.amount))).length < 3)) return undefined;
  // A month now: the mean of the last 3 months with a line; at the start: of the first 3. A rise counts only when both stay steady.
  const sums = [...byMonth.values()].map((m) => -sum(m)), steady = (xs: number[]) => Math.max(...xs) <= Math.min(...xs) * 1.1;
  const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) as Grosze;
  const lastM = byMonth.get(last.date.slice(0, 7))!, now = mean(sums.slice(-3)), was = mean(sums.slice(0, 3));
  return {
    payee, group: g, months: byMonth.size, last: last.date, now, amounts: lastM.map((l) => -l.amount as Grosze),
    stopped: days(last.date, to) > 45,
    rise: byMonth.size >= 6 && steady(sums.slice(0, 3)) && steady(sums.slice(-3)) && now > was * 1.03 ? { from: was, since: out[0]!.date } : undefined,
  };
}

export function spend(x: SpendInput): Spend {
  const ls = [...x.lines].sort((a, b) => a.date.localeCompare(b.date));
  const to = ls.at(-1)?.date ?? "", start = new Date(Date.parse(to || "1970-01-01") - x.months * 30.44 * 86_400_000).toISOString().slice(0, 10);
  const w = ls.filter((l) => l.date > start), from = w[0]?.date ?? "";
  const months = w.length ? Math.max(1, Math.round(((days(from, to) + 1) / 30.44) * 10) / 10) : 0;
  const perYear = (g: number) => Math.round((g * 12) / (months || 1)) as Grosze;
  // Spending: what went out of a group, less what came back to it (a refund); for people, only what went out.
  const spent = w.filter(isSpent);
  const of = (g: Group) => -sum(w.filter((l) => l.group === g)) as Grosze;
  const groups = desc([...group(spent, (l) => l.group)].map(([g, xs]) => ({ group: g, out: -sum(xs) as Grosze, n: xs.length }))).filter((g) => g.out > 0);
  const payees = desc([...group(spent, (l) => `${l.group}|${l.payee}`)].map(([, xs]) => ({ payee: xs[0]!.payee, group: xs[0]!.group, out: -sum(xs) as Grosze, n: xs.length })));
  const repeats = [...group(spent.filter((l) => l.group !== "people" && l.group !== "cash"), (l) => `${l.group}|${l.payee}`)]
    .map(([, xs]) => repeatOf(xs[0]!.payee, xs, to)).filter((r): r is Repeat => !!r)
    .sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.now - a.now);

  const ideas: Idea[] = [];
  const live = repeats.filter((r) => !r.stopped);
  const zl = (g: number) => fmt(g);
  for (const r of live.filter((r) => r.group === "accounting"))
    ideas.push({ text: `${r.payee} keeps the books for ${zl(r.now)} a month: the ksiegowosc books take over after go-live`, pl: `${r.payee} prowadzi księgi za ${zl(r.now)} zł miesięcznie: po starcie przejmie je ksiegowosc`, year: (r.now * 12) as Grosze });
  for (const r of live.filter((r) => r.rise))
    ideas.push({ text: `${r.payee} went up from ${zl(r.rise!.from)} to ${zl(r.now)} a month (first seen ${r.rise!.since}): ask for the old price, or switch`, pl: `${r.payee} podrożał z ${zl(r.rise!.from)} do ${zl(r.now)} zł miesięcznie (od ${r.rise!.since}): poproś o starą cenę albo zmień`, year: ((r.now - r.rise!.from) * 12) as Grosze });
  for (const r of live.filter((r) => (r.group === "phone" || r.group === "subscriptions") && r.amounts.length > 1 && new Set(r.amounts).size > 1))
    ideas.push({ text: `${r.payee} bills ${r.amounts.length} times a month (${r.amounts.map(zl).join(" + ")}): do you need each line or plan?`, pl: `${r.payee} pobiera ${r.amounts.length} razy w miesiącu (${r.amounts.map(zl).join(" + ")}): czy każdy numer lub plan jest potrzebny?`, year: (Math.min(...r.amounts) * 12) as Grosze });
  // Work costs paid as private: no booked cost from a seller of that name within a month of the line.
  const rate = x.form === "liniowy" ? 0.239 : x.form === "skala" ? 0.21 : 0;
  const booked = (l: Line) => { const k = l.payee.split(" ")[0]!; return x.costs.some((c) => norm(c.seller).includes(k) && days(c.date, l.date) <= 31); };
  if (rate) for (const [p, xs] of group(spent.filter((l) => WORK.has(l.group) && l.amount < 0 && !booked(l)), (l) => l.payee)) {
    const y = perYear(-sum(xs));
    ideas.push({ text: `${p}: ${zl(y)} a year paid with no firm cost booked; if the work uses it, an invoice to the firm gives back about ${Math.round(rate * 100)}% (PIT and health), and the VAT of a Polish one`, pl: `${p}: ${zl(y)} zł rocznie bez kosztu w firmie; jeśli służy pracy, faktura na firmę zwraca około ${Math.round(rate * 100)}% (PIT i zdrowotna), a od polskiej także VAT`, year: Math.round(y * rate) as Grosze });
  }
  const twins = spent.filter((l, i) => FIXED.has(l.group) && l.amount < 0 && spent.some((o, j) => j < i && o.payee === l.payee && o.amount === l.amount && days(o.date, l.date) <= 3));
  for (const l of twins) ideas.push({ text: `${l.payee} took ${zl(-l.amount)} twice within 3 days (${l.date}): charged twice?`, pl: `${l.payee} pobrał ${zl(-l.amount)} zł dwa razy w 3 dni (${l.date}): podwójne obciążenie?`, year: -l.amount as Grosze });
  const fees = of("fees");
  if (fees > 0) ideas.push({ text: `bank fees: ${zl(perYear(fees))} a year: meet the free terms of the account, or move to a free one`, pl: `opłaty bankowe: ${zl(perYear(fees))} zł rocznie: spełnij warunki darmowego konta albo przenieś się do darmowego`, year: perYear(fees) });
  const ins = new Set(live.filter((r) => r.group === "insurance").map((r) => r.payee)).size;
  if (ins >= 3) ideas.push({ text: `${ins} insurance policies, ${zl(perYear(of("insurance")))} a year: check what each covers, cut the overlap, compare offers`, pl: `${ins} polis, ${zl(perYear(of("insurance")))} zł rocznie: sprawdź, co każda obejmuje, usuń dublujące się, porównaj oferty` });
  const home = live.find((r) => r.payee === "mortgage");
  if (home) ideas.push({ text: `the mortgage costs ${zl(home.now)} a month: ask the bank for a lower margin, or compare a refinance`, pl: `kredyt hipoteczny kosztuje ${zl(home.now)} zł miesięcznie: poproś bank o niższą marżę albo porównaj refinansowanie` });
  for (const [g, what, pl] of [["delivery", "delivery and catering", "dostawy i catering"], ["convenience", "corner shops", "sklepy osiedlowe"], ["eating out", "eating out", "jedzenie na mieście"]] as const) {
    const n = spent.filter((l) => l.group === g && l.amount < 0).length;
    if (of(g) > 0) ideas.push({ text: `${what}: ${zl(perYear(of(g)))} a year, ${n} payments of ${zl(of(g) / n)} on average: the biggest choice you control`, pl: `${pl}: ${zl(perYear(of(g)))} zł rocznie, ${n} płatności po średnio ${zl(of(g) / n)} zł: to zależy tylko od ciebie` });
  }
  const moved = -sum(w.filter((l) => l.group === "own" && l.amount < 0 && /REVOLUT|\bWISE\b/.test(norm(l.title))));
  if (moved > 0) ideas.push({ text: `${zl(perYear(moved))} a year went to Revolut or Wise: this tool does not see what you spent there`, pl: `${zl(perYear(moved))} zł rocznie poszło na Revolut lub Wise: tego, co tam wydasz, tu nie widać` });
  ideas.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));

  const inOf = (g: Group) => sum(w.filter((l) => l.group === g && l.amount > 0)) as Grosze;
  return {
    from, to, months, groups, payees, repeats, ideas,
    totals: { spent: -sum(spent) as Grosze, income: inOf("income"), saved: -sum(w.filter((l) => l.group === "savings")) as Grosze,
      tax: of("tax"), own: -sum(w.filter((l) => l.group === "own" && l.amount < 0)) as Grosze, fromPeople: inOf("people") },
  };
}

/** Whole zł with a space each three digits: 12345.67 -> "12 346". */
export const fmt = (g: number) => String(Math.round(g / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export const exact = (g: number) => (g / 100).toFixed(2);
/** A payee in a column of `n`: masked, cut to fit. */
export const col = (p: string, n: number) => mask(p).slice(0, n - 1).padEnd(n);

export function formatSpend(s: Spend, accounts: number): string {
  const y = (g: number) => fmt((g * 12) / (s.months || 1));
  const t = s.totals;
  const out = [
    `Spending ${s.from} .. ${s.to} (${s.months} months, ${accounts} account${accounts === 1 ? "" : "s"})`,
    `  spent ${fmt(t.spent)} zł (${fmt(t.spent / (s.months || 1))} a month); in: ${fmt(t.income)} income, ${fmt(t.fromPeople)} from people`,
    `  not counted as spent: ${fmt(t.saved)} saved, ${fmt(t.tax)} tax and ZUS, ${fmt(t.own)} moved to your own accounts`,
    "", "Where it goes                 a month     a year  share",
  ];
  for (const g of s.groups) out.push(`  ${g.group.padEnd(26)}${fmt(g.out / (s.months || 1)).padStart(9)}${y(g.out).padStart(11)}${`${Math.round((g.out * 100) / (t.spent || 1))}%`.padStart(7)}`);
  out.push("", "The biggest payees            a year  payments");
  for (const p of s.payees.slice(0, 20)) out.push(`  ${col(p.payee, 26)}${y(p.out).padStart(10)}${String(p.n).padStart(10)}  ${p.group}`);
  out.push("", "Payments that repeat          a month     a year");
  for (const r of s.repeats) {
    const note = r.stopped ? `stopped? last ${r.last}` : r.amounts.length > 1 ? r.amounts.map(exact).join(" + ") : "";
    out.push(`  ${col(r.payee, 26)}${exact(r.now).padStart(10)}${fmt(r.now * 12).padStart(11)}  ${r.group}${note ? `  (${note})` : ""}`);
  }
  out.push("", "Ideas to cut                                                  a year");
  for (const i of s.ideas) out.push(`  ${i.year === undefined ? "        " : `~${fmt(i.year)}`.padStart(7) + " "} ${mask(i.text)}`);
  return out.join("\n");
}
