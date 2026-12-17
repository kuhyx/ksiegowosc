// `jpk-year [YEAR] [korekta]`: the yearly JPK of the income-tax books from the provider snapshot (docs/jpk-year.md).
// Skala or liniowy: JPK_PKPIR(3); ryczałt: JPK_EWP(4). Due with the PIT-36 / PIT-28, by 30 April of the next year.
// Sales take the client's address from the invoice; costs take the seller's from the MF white list (by NIP), or
// for an EU seller from VIES (the EU VAT register), or from ~/.config/ksiegowosc/addresses.json
// ({ "NIP or name": "address" }) where neither has one.
import {
  type IsoDate, type Purchase, type Sale, add, gr, incomeDate, kpirMonths, kpirRows,
} from "@ksiegowosc/domain";
import type { Taxpayer } from "@ksiegowosc/xml/jpk";
import { type BookLine, type YearHeader, buildJpkEwp, buildJpkPkpir } from "@ksiegowosc/xml/jpk-pd";
import { peselBirthDate } from "@ksiegowosc/xml/kedu-dra";
import { draPayer } from "./dra";
import { type Settings, formOf } from "./snapshot";
import { saleFromProvider } from "./to-domain";
import { WL_HOST } from "./wl";

/* eslint-disable @typescript-eslint/no-explicit-any */

type Fetch = (url: string, init?: { method?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** White list search by NIP: only GET, only to WL_HOST (a test asserts the URL). */
export function wlSearchUrl(nip: string, date: IsoDate): string {
  if (!/^\d{10}$/.test(nip)) throw new Error("NIP must have 10 digits");
  return `https://${WL_HOST}/api/search/nip/${nip}?date=${date}`;
}

/** The firm's address on the white list (its working address, else its seat), or undefined when not listed. */
export async function wlAddress(nip: string, date: IsoDate, f: Fetch = fetch): Promise<string | undefined> {
  const url = wlSearchUrl(nip, date);
  if (new URL(url).host !== WL_HOST) throw new Error("host lock");
  const r = await f(url, { method: "GET" });
  if (r.status !== 200) throw new Error(`Biała lista: HTTP ${r.status}`);
  const s = ((await r.json()) as { result?: { subject?: { workingAddress?: string | null; residenceAddress?: string | null } | null } }).result?.subject;
  return s?.workingAddress || s?.residenceAddress || undefined;
}

export const VIES_HOST = "ec.europa.eu";
const EU = new Set("AT BE BG CY CZ DE DK EE EL ES FI FR HR HU IE IT LT LU LV MT NL PT RO SE SI SK XI".split(" "));

/** VIES lookup of an EU VAT number: only GET, only to VIES_HOST (a test asserts the URL). */
export function viesUrl(country: string, vat: string): string {
  const c = country === "GR" ? "EL" : country;
  if (!EU.has(c) || !/^[0-9A-Z+*]{2,12}$/.test(vat)) throw new Error("not an EU VAT number");
  return `https://${VIES_HOST}/taxation_customs/vies/rest-api/ms/${c}/vat/${vat}`;
}

/** The firm's address in VIES, or undefined when the number is not valid or the state gives no address. */
export async function viesAddress(country: string, vat: string, f: Fetch = fetch): Promise<string | undefined> {
  const url = viesUrl(country, vat);
  if (new URL(url).host !== VIES_HOST) throw new Error("host lock");
  const r = await f(url, { method: "GET" });
  if (r.status !== 200) throw new Error(`VIES: HTTP ${r.status}`);
  const j = (await r.json()) as { isValid?: boolean; address?: string };
  const a = j.isValid ? (j.address ?? "").replace(/,?\s*\n\s*/g, ", ").trim() : "";
  return a && a !== "---" ? `${a}, ${country === "EL" ? "GR" : country}` : undefined;
}

const clientAddress = (i: any) => {
  const street = [i.client_street, [i.client_street_number, i.client_flat_number].filter(Boolean).join("/")].filter(Boolean).join(" ");
  return [street, [i.client_post_code, i.client_city].filter(Boolean).join(" "), i.client_country].filter(Boolean).join(", ");
};

export interface YearInput {
  year: number;
  invoices: any[]; // invoices-full.json
  costs: any[]; // costs.json
  buys: Purchase[]; // loadBooks: costs with the NBP rate applied
  account: any;
  books: any[]; // books.json: the provider's KPiR sums by month
}

export interface MonthSums { period: string; income: number; costs: number }
export interface YearJpk {
  kind: "JPK_PKPIR" | "JPK_EWP"; xml: string; who: Taxpayer; lines: number; income: number; costs: number;
  /** The file's own lines summed by month, and the provider's KPiR by month (books.json), to find the month that differs. */
  byMonth: MonthSums[]; provider?: { income: number; costs: number; byMonth: MonthSums[] };
}

/** The lines of `year` (the KPiR day: sales by incomeDate, costs by the invoice day) and the file. */
export async function jpkYear(d: YearInput, s: Settings, generatedAt: string, o: { korekta?: boolean; addresses?: Record<string, string>; fetch?: Fetch } = {}): Promise<YearJpk> {
  const y = String(d.year), from = `${y}-01-01`, to = `${y}-12-31`, inY = (x: IsoDate) => x >= from && x <= to;
  const form = formOf(s, y);
  const sales: [Sale, any][] = d.invoices.map((i) => [saleFromProvider(i), i] as [Sale, any]).filter(([x]) => inY(incomeDate(x)));
  const buys = d.buys.filter((p) => inY(p.issueDate));
  const known = o.addresses ?? {}, cache = new Map<string, string | undefined>(), missing: string[] = [];
  const costAddress = async (p: Purchase) => {
    const { country, taxId } = p.seller, nip = country === "PL" ? taxId : undefined;
    const vat = taxId && country !== "PL" && EU.has(country === "GR" ? "EL" : country) ? taxId : undefined;
    const own = (taxId && (known[taxId] || known[country + taxId])) || known[p.seller.name];
    if (own) return own;
    const key = nip ?? (vat ? country + vat : undefined);
    if (key && !cache.has(key)) cache.set(key, nip ? await wlAddress(nip, p.issueDate, o.fetch ?? fetch) : await viesAddress(country, vat!, o.fetch ?? fetch));
    const a = key ? cache.get(key) : undefined;
    if (!a) missing.push(`${p.number} ${p.seller.name}${nip ? ` (NIP ${nip}, not on the white list)` : vat ? ` (VAT ${country}${vat}, no address in VIES)` : ""}`);
    return a ?? "";
  };
  const lines: BookLine[] = sales.map(([x, i]) => ({
    date: incomeDate(x), doc: x.number, ksef: x.ksef.number, country: x.buyer.country, taxId: x.buyer.taxId,
    party: x.buyer.name, address: clientAddress(i), what: String(i.services?.[0]?.name ?? "Sprzedaż usług"), income: x.net, cost: gr(0),
  }));
  if (form !== "ryczalt12") {
    for (const p of buys) {
      const c = d.costs.find((k) => k.number === p.number) ?? {};
      lines.push({
        date: p.issueDate, doc: p.number, ksef: p.ksef.mode === "ksef" && !p.ksef.number?.startsWith("unknown") ? p.ksef.number : undefined,
        country: p.seller.taxId ? p.seller.country : undefined, taxId: p.seller.taxId, party: p.seller.name,
        address: await costAddress(p), what: String(c.description || c.category || "Koszt"), income: gr(0), cost: p.net,
      });
    }
  }
  if (missing.length) {
    throw new Error(`no address for:\n  ${missing.join("\n  ")}\nput them in ~/.config/ksiegowosc/addresses.json as { "NIP or name": "address" }`);
  }
  const payer = draPayer(d.account, s);
  const c = (Array.isArray(d.account) ? d.account[0] : d.account)?.company_data ?? {};
  const t: Taxpayer = { nip: payer.nip, firstName: payer.firstName, lastName: payer.lastName, birthDate: peselBirthDate(payer.pesel), email: c.email ?? "" };
  const h: YearHeader = { generatedAt, purpose: o.korekta ? 2 : 1, taxOffice: s.taxOffice, from, to };
  const xml = form === "ryczalt12" ? buildJpkEwp(h, t, lines) : buildJpkPkpir(h, t, lines);
  // Our own monthly sums of the same books, and the provider's KPiR, to catch a line lost on the way.
  const months = kpirMonths(kpirRows(sales.map(([x]) => x), buys), Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`));
  const own = { income: add(...months.map((m) => m.income)), costs: add(...months.map((m) => m.costs)) };
  const inf = d.books.filter((b) => String(b.period ?? "").startsWith(y));
  const periods = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`);
  const byMonth = periods.map((p) => {
    const ls = lines.filter((l) => l.date.startsWith(p));
    return { period: p, income: add(...ls.map((l) => l.income)), costs: add(...ls.map((l) => l.cost)) };
  });
  const infMonth = periods.map((p) => {
    const bs = inf.filter((b) => String(b.period).startsWith(p));
    return { period: p, income: add(...bs.map((b) => gr(b.income_price))), costs: add(...bs.map((b) => gr(b.expenses_price))) };
  });
  return {
    kind: form === "ryczalt12" ? "JPK_EWP" : "JPK_PKPIR", xml, who: t, lines: form === "ryczalt12" ? sales.length : lines.length, ...own, byMonth,
    ...(inf.length ? { provider: { income: add(...inf.map((b) => gr(b.income_price))), costs: add(...inf.map((b) => gr(b.expenses_price))), byMonth: infMonth } } : {}),
  };
}
