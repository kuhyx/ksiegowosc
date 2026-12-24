// Bank lines vs the books (docs/bank.md): which tax and ZUS dues the bank shows paid, which invoices the
// client paid, and what does not add up. Pure: the CLI feeds it the ops, the dues and the invoices.
import { type Grosze, formatPln } from "@ksiegowosc/domain";
import type { BankOp } from "./mbank";

export interface Due { date: string; kind: string; period?: string; amount?: Grosze; what: string; providerDone?: boolean }
export interface Invoice { number: string; gross: Grosze; currency: string; date: string; status: string; paidDate?: string }

export interface Paid { op: BankOp; to: "US" | "ZUS"; due?: Due; symbol?: string; period?: string }
export interface Received { op: BankOp; invoice?: Invoice; how?: "number" | "amount" }
export interface BankReport { paid: Paid[]; received: Received[]; warnings: string[]; from?: string; to?: string }

/** Digits runs of 10+ (NIP, PESEL, account numbers) never reach the screen. */
export const mask = (s: string) => s.replace(/\d{10,}/g, (d) => `${"*".repeat(d.length - 4)}${d.slice(-4)}`);

/** "/TI/N.../OKR/26M11/SFP/PIT/" -> period "2026-11" (or "2026" for 26R) and the symbol. */
export function taxTitle(title: string): { period?: string; symbol?: string } {
  const okr = /\/OKR\/(\d{2})([MRK])(\d{2})?/i.exec(title);
  const sfp = /\/SFP\/([^/]+)/i.exec(title);
  const period = okr ? (okr[2]!.toUpperCase() === "M" ? `20${okr[1]}-${okr[3]}` : `20${okr[1]}`) : undefined;
  return { period, symbol: sfp?.[1]?.trim().toUpperCase() };
}

const KIND_OF: Record<string, string> = { PIT: "PIT-5", PPL: "PIT-5L", "PIT-36L": "PIT-36L", "PIT-36": "PIT-36", PPE: "ryczałt", "PIT-28": "PIT-28", "JPK-V7M": "JPK_V7M", "VAT-7": "JPK_V7M", VAT: "JPK_V7M" };
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const flat = (s: string) => s.replace(/\s+/g, "").toUpperCase();

export function matchBank(ops: BankOp[], d: { taxAccount: string; zusAccount?: string; dues: Due[]; invoices: Invoice[]; today: string }): BankReport {
  const warnings: string[] = [];
  const paid: Paid[] = [], received: Received[] = [];
  const usedDue = new Set<Due>(), usedInv = new Set<Invoice>();
  const money = d.dues.filter((x) => x.amount !== undefined && x.amount > 0 && ["PIT-5", "PIT-36", "ryczałt", "PIT-28", "PIT-5L", "PIT-36L", "JPK_V7M", "ZUS"].includes(x.kind));

  for (const op of ops.filter((o) => o.amount < 0)) {
    const to = op.account === d.taxAccount ? "US" : d.zusAccount && op.account === d.zusAccount ? "ZUS" : undefined;
    if (!to) continue;
    const t = to === "US" ? taxTitle(op.title) : {};
    const kind = to === "ZUS" ? "ZUS" : t.symbol ? KIND_OF[t.symbol] : undefined;
    const fits = (x: Due) => !usedDue.has(x) && (to === "ZUS" ? x.kind === "ZUS" : x.kind !== "ZUS") && (!kind || x.kind === kind);
    const byPeriod = t.period && money.find((x) => fits(x) && (x.period === t.period || ((x.kind === "PIT-36" || x.kind === "PIT-28" || x.kind === "PIT-36L") && x.date.startsWith(String(Number(t.period) + 1)))));
    const byAmount = money.filter((x) => fits(x) && x.amount === -op.amount && days(x.date, op.date) <= 60)
      .sort((a, b) => days(a.date, op.date) - days(b.date, op.date))[0];
    const due = byPeriod || byAmount || undefined;
    if (due) usedDue.add(due);
    paid.push({ op, to, due, symbol: t.symbol, period: t.period });
    if (due && due.amount !== -op.amount) warnings.push(`${op.date} paid ${formatPln(-op.amount as Grosze)} for ${due.kind} ${due.period ?? ""}, the books say ${formatPln(due.amount!)}`);
    if (due && op.date > due.date) warnings.push(`${op.date} paid ${due.kind} ${due.period ?? ""} late (due ${due.date}): see odsetki`);
    if (!due) warnings.push(`${op.date} paid ${formatPln(-op.amount as Grosze)} to ${to === "US" ? "the mikrorachunek" : "ZUS"}, matching no due`);
  }

  const open = [...d.invoices].sort((a, b) => a.date.localeCompare(b.date));
  for (const op of ops.filter((o) => o.amount > 0)) {
    const t = flat(op.title);
    let inv = open.find((i) => !usedInv.has(i) && t.includes(flat(i.number)) && i.currency === op.currency);
    let how: Received["how"] = inv ? "number" : undefined;
    if (!inv) {
      // Same sum each month, so: the provider's paid day near this day first, then an unpaid one, then the oldest.
      const c = open.filter((i) => !usedInv.has(i) && i.gross === op.amount && i.currency === op.currency && i.date <= op.date);
      inv = c.find((i) => i.paidDate && days(i.paidDate, op.date) <= 5) ?? c.find((i) => i.status !== "paid") ?? c[0];
      if (inv) how = "amount";
    }
    if (inv) usedInv.add(inv);
    received.push({ op, invoice: inv, how });
    if (inv && inv.gross !== op.amount) warnings.push(`${op.date} got ${formatPln(op.amount)} for invoice ${inv.number} of ${formatPln(inv.gross)}`);
    if (inv && inv.status !== "paid") warnings.push(`invoice ${inv.number}: the bank shows it paid on ${op.date}; mark it paid in the provider`);
  }

  const from = ops[0]?.date, to = ops.at(-1)?.date;
  if (from && to) {
    for (const x of money) {
      if (usedDue.has(x) || x.date < from || x.date > to || x.date >= d.today) continue;
      warnings.push(`${x.kind} ${x.period ?? ""} (${formatPln(x.amount!)}, due ${x.date}): no transfer in the bank${x.providerDone ? " (the provider says paid: another account?)" : ""}`);
    }
    for (const i of open) {
      if (usedInv.has(i) || i.date < from) continue;
      if (i.status === "paid") warnings.push(`invoice ${i.number}: the provider says paid, but no such money came in`);
      else if (i.date <= to) warnings.push(`invoice ${i.number} (${formatPln(i.gross)} ${i.currency}, ${i.date}): not paid yet`);
    }
  }
  return { paid, received, warnings, from, to };
}

/** Sums in and out per month and currency. */
export function monthSums(ops: BankOp[]): { month: string; currency: string; in: Grosze; out: Grosze; n: number }[] {
  const m = new Map<string, { month: string; currency: string; in: number; out: number; n: number }>();
  for (const o of ops) {
    const k = `${o.date.slice(0, 7)} ${o.currency}`;
    const r = m.get(k) ?? { month: o.date.slice(0, 7), currency: o.currency, in: 0, out: 0, n: 0 };
    if (o.amount > 0) r.in += o.amount; else r.out -= o.amount;
    r.n++;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => (a.month + a.currency).localeCompare(b.month + b.currency)) as never;
}

export function formatReport(r: BankReport): string {
  const out: string[] = [`bank data: ${r.from ?? "-"} .. ${r.to ?? "-"}`, "", "Taxes and ZUS paid:"];
  for (const p of r.paid) out.push(`  ${p.op.date}  ${formatPln(-p.op.amount as Grosze).padStart(10)}  ${p.to.padEnd(3)}  ${p.due ? `${p.due.kind} ${p.due.period ?? ""}` : `? ${p.symbol ?? ""} ${p.period ?? ""}`}`);
  out.push("", "Money in:");
  for (const x of r.received) {
    const who = mask(x.op.party).slice(0, 40);
    out.push(`  ${x.op.date}  ${formatPln(x.op.amount).padStart(10)} ${x.op.currency}  ${x.invoice ? `invoice ${x.invoice.number} (by ${x.how})` : `no invoice: ${who}`}`);
  }
  out.push("", r.warnings.length ? "Check these:" : "All matches.");
  for (const w of r.warnings) out.push(`  ! ${mask(w)}`);
  return out.join("\n");
}
