// GET /api/books?year=YYYY: the year's sales and costs from the newest provider snapshot, read-only, as the provider's
// "Przychody" and "Koszty" lists show them: each document (newest first) and the sums by month (KPiR days: a sale
// by its income day, a cost by its invoice day). Nothing here writes to the provider; the lists only shadow it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { type Grosze, type Purchase, type Sale, add, gr, incomeDate } from "@ksiegowosc/domain";
import { formOf, type Settings } from "@ksiegowosc/provider-export/snapshot";
import type { Books } from "./app";

export interface BookDoc {
  number: string; date: string; party: string; country: string; net: Grosze; vat: Grosze | null; ksef: string | null;
  /** Sales: the provider's status ("paid", "sent", ...), the day paid and the day due. Costs: the provider's category. */
  status?: string | null; paidOn?: string | null; dueOn?: string | null; category?: string | null;
  /** Sales: what "Wystaw podobną" copies (from the provider's list); null when the provider has no such invoice. */
  copy?: InvoiceCopy | null;
}

/** A sale's client, lines and terms, as a new invoice like it takes them over. Sums in grosze. */
export interface InvoiceCopy {
  client: { name: string; street: string; postCode: string; city: string; country: string; taxId: string };
  lines: { name: string; unit: string; quantity: number; unitNet: Grosze; vat: string }[];
  currency: string; saleType: string; paymentDays: number; issued: string; sold: string;
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const s = (v: unknown) => (v == null ? "" : String(v));

/** the provider's invoice (invoices.json) as an InvoiceCopy. */
export function invoiceCopy(i: any): InvoiceCopy {
  const street = [s(i.client_street), s(i.client_street_number)].join(" ").trim() + (i.client_flat_number ? `/${i.client_flat_number}` : "");
  return {
    client: { name: s(i.client_company_name) || [s(i.client_first_name), s(i.client_last_name)].join(" ").trim(), street,
      postCode: s(i.client_post_code), city: s(i.client_city), country: s(i.client_country), taxId: s(i.client_tax_code) },
    lines: (i.services ?? []).map((l: any) => ({ name: s(l.name), unit: s(l.unit), quantity: Number(l.quantity ?? 1),
      unitNet: Number(l.unit_net_price ?? 0), vat: s(l.tax_symbol) })),
    currency: s(i.currency) || "PLN", saleType: s(i.sale_type) || "service",
    paymentDays: i.payment_date && i.invoice_date ? days(i.invoice_date, i.payment_date) : 14,
    issued: s(i.invoice_date), sold: s(i.sale_date),
  };
}

/** What the domain types leave out and the provider's lists show: a sale's paid mark, a cost's category, by number. */
export interface Marks { sales: Record<string, { status: string | null; paidOn: string | null; dueOn: string | null; copy?: InvoiceCopy }>; costs: Record<string, string | null> }

/** Reads the marks from the snapshot's invoices.json and costs.json (read-only); a file missing gives none. */
export function snapshotMarks(dir: string): Marks {
  const read = (f: string): any[] => existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : [];
  const marks: Marks = { sales: {}, costs: {} };
  for (const i of read("invoices.json")) marks.sales[i.number] = { status: i.status ?? null, paidOn: i.paid_date ?? null, dueOn: i.payment_date ?? null, copy: invoiceCopy(i) };
  for (const c of read("costs.json")) marks.costs[c.number] = c.category ?? null;
  return marks;
}

const ksef = (k: Sale["ksef"]) => k.number && !k.number.startsWith("unknown") ? k.number : null;

export function booksAnswer(b: Books, year: number, marks: Marks = { sales: {}, costs: {} }) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("year must be 2000-2100");
  const y = String(year), byDate = (a: BookDoc, z: BookDoc) => z.date.localeCompare(a.date) || z.number.localeCompare(a.number);
  const sales: BookDoc[] = b.sales.filter((s) => incomeDate(s).startsWith(y)).map((s) => ({
    number: s.number, date: incomeDate(s), party: s.buyer.name, country: s.buyer.country, net: s.net, vat: null, ksef: ksef(s.ksef),
    status: marks.sales[s.number]?.status ?? null, paidOn: marks.sales[s.number]?.paidOn ?? null, dueOn: marks.sales[s.number]?.dueOn ?? null,
    copy: marks.sales[s.number]?.copy ?? null,
  })).sort(byDate);
  const costs: BookDoc[] = b.buys.filter((p: Purchase) => p.issueDate.startsWith(y)).map((p) => ({
    number: p.number, date: p.issueDate, party: p.seller.name, country: p.seller.country, net: p.net, vat: p.vat ?? null, ksef: ksef(p.ksef),
    category: marks.costs[p.number] ?? null,
  })).sort(byDate);
  const months = Array.from({ length: 12 }, (_, i) => {
    const period = `${y}-${String(i + 1).padStart(2, "0")}`, inP = (d: BookDoc) => d.date.startsWith(period);
    const income = add(...sales.filter(inP).map((d) => d.net)), cost = add(...costs.filter(inP).map((d) => d.net));
    return { period, income, costs: cost, gain: gr(income - cost) };
  });
  const income = add(...months.map((m) => m.income)), cost = add(...months.map((m) => m.costs));
  // Costs by the provider's category, the biggest first (the provider's stats: costs by kind).
  const kinds = new Map<string, Grosze>();
  for (const d of costs) kinds.set(d.category ?? "", add(kinds.get(d.category ?? "") ?? gr(0), d.net));
  const byCategory = [...kinds].map(([category, net]) => ({ category, net })).sort((a, z) => z.net - a.net || a.category.localeCompare(z.category));
  return { year, sales, costs, months, byCategory, total: { income, costs: cost, gain: gr(income - cost) } };
}

/** The books route; `form` comes along so the app's tax-step bar fits the form the year really runs. */
export function booksRoute(app: Hono, load: () => Promise<{ books: Books; snapshot: string; settings: Pick<Settings, "form"> }>, today: () => string) {
  app.get("/api/books", async (c) => {
    const { books, snapshot, settings } = await load(), q = c.req.query("year");
    try {
      const year = Number(q ?? today().slice(0, 4));
      return c.json({ ...booksAnswer(books, year, snapshotMarks(snapshot)), form: formOf(settings, year) });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
}
