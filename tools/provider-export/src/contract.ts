// The contract with the client (~/.config/ksiegowosc/contract.json, docs/contract.md): the monthly rate by month,
// so the tool can say what each invoice must hold, flag an invoice that differs and project the year's tax forms.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { addMonths, gr, parsePln, socialZus, taxForms, zusScheme, type Grosze, type IsoDate, type Period } from "@ksiegowosc/domain";
import { readSnapshot } from "./provider";

export const CONTRACT = join(homedir(), ".config/ksiegowosc/contract.json");
export interface Contract { client: string; rates: { from: Period; net: string; source: string }[]; paymentDays?: number }
/** the provider's invoice fields we read: netSum in grosze, sale_date = the month of the work. */
export interface InvoiceLite { number: string; sale_date: IsoDate; netSum: number }

export function readContract(file = CONTRACT): Contract | undefined {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
}

/** The rate in force in `period` and where it comes from (the last entry with from <= period). */
export function rateFor(c: Contract, period: Period): { net: Grosze; source: string } | undefined {
  const r = [...c.rates].sort((a, b) => a.from.localeCompare(b.from)).filter((x) => x.from <= period).at(-1);
  return r ? { net: parsePln(r.net), source: r.source } : undefined;
}

const zl = (g: Grosze) => (g / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2 }) + " zł";
const lastDay = (p: Period) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).getUTCDate();

/** For the months `from`..last month: no invoice, or a net sum off the rate. For this month, near its end: what to invoice. */
export function invoiceAlerts(c: Contract, invoices: InvoiceLite[], today: IsoDate, from: Period): string[] {
  const out: string[] = [];
  const now = today.slice(0, 7);
  for (let p = from; p < now; p = addMonths(p, 1)) {
    const rate = rateFor(c, p);
    if (!rate) continue;
    const xs = invoices.filter((i) => i.sale_date.slice(0, 7) === p);
    const sum = gr(xs.reduce((s, i) => s + i.netSum, 0));
    if (!xs.length) out.push(`INVOICE ${p}: no invoice yet; the contract (${rate.source}) says ${zl(rate.net)} net`);
    else if (sum !== rate.net) out.push(`INVOICE ${p}: ${xs.map((i) => i.number).join(", ")} make ${zl(sum)} net; the contract (${rate.source}) says ${zl(rate.net)}`);
  }
  const rate = rateFor(c, now);
  if (rate && Number(today.slice(8)) >= lastDay(now) - 2 && !invoices.some((i) => i.sale_date.slice(0, 7) === now)) {
    out.push(`INVOICE ${now}: make it on the last day of the month: ${zl(rate.net)} net (${rate.source}), ${c.client}`);
  }
  return out;
}

/** The year at the contract's rates: the three tax forms, cheapest first, as lines for the CLI. */
export function formsText(c: Contract, year: number, firmStart: IsoDate, sickness: boolean, costs: Grosze): string[] {
  let revenue = 0, social = 0;
  for (let m = 1; m <= 12; m++) {
    const p = `${year}-${String(m).padStart(2, "0")}`;
    revenue += rateFor(c, p)?.net ?? 0;
    social += socialZus(p, zusScheme(p, firmStart), sickness).social;
  }
  const names = { skala: "skala 12/32%", liniowy: "liniowy 19%", ryczalt12: "ryczałt 12%" };
  return [
    `${year} at the contract's rates: revenue ${zl(gr(revenue))}, costs ${zl(costs)}, social ZUS ${zl(gr(social))}`,
    ...taxForms(gr(revenue), costs, gr(social), year).map((f) =>
      `  ${names[f.form].padEnd(14)} tax ${zl(f.tax).padStart(14)}  health ${zl(f.health).padStart(13)}  sum ${zl(f.total).padStart(14)}`),
    `To change the form for ${year}: CEIDG by the 20th of the month after the first revenue of ${year} (20 Feb for a January invoice).`,
  ];
}

/** The invoice alerts from a snapshot folder; none without contract.json or invoices-full.json. */
export function snapshotInvoiceAlerts(dir: string, today: IsoDate, from: Period, file = CONTRACT): string[] {
  const c = readContract(file), f = join(dir, "invoices-full.json");
  return c && existsSync(f) ? invoiceAlerts(c, readSnapshot(f), today, from) : [];
}

/** `cli.ts forms [YEAR] [COSTS zł]`: the year's tax forms at the contract's rates (default: next year, no costs). */
export function formsCmd(args: string[], firmStart: IsoDate, sickness: boolean, today: IsoDate, file = CONTRACT): string {
  const c = readContract(file);
  if (!c) return `no ${file}: see docs/contract.md`;
  const year = Number(args[0] ?? Number(today.slice(0, 4)) + 1);
  return formsText(c, year, firmStart, sickness, parsePln(args[1] ?? "0")).join("\n");
}
