// The visitor's books: the same snapshot files the real server reads (demo-data.ts has their shapes), written from a form.
import { Buffer } from "buffer";
import { dirname, join } from "node:path";
import { addMonths, kpirMonths, kpirRows, nrbValid } from "@ksiegowosc/domain";
import { dueRows } from "@ksiegowosc/provider-export/due";
import { zusByForm } from "@ksiegowosc/provider-export/pit28-dry";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { loadSettings } from "@ksiegowosc/provider-export/snapshot";
import { purchaseFromProvider, saleFromProvider } from "@ksiegowosc/provider-export/to-domain";
import { buildFa3 } from "@ksiegowosc/xml";
import { DEMO_PESEL, demoMonths, makeDemoHome } from "../src/demo-data";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "./memfs";

export const HOME = "/visitor";
const share = join(HOME, ".local/share/ksiegowosc"), cfg = join(HOME, ".config/ksiegowosc");
const pad = (n: number) => String(n).padStart(2, "0");
const put = (file: string, data: unknown) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
};
const get = (file: string): any => JSON.parse(readFileSync(file, "utf8"));
const snapDir = () => get(join(cfg, "site.json")).snap as string;

export interface Firm { name: string; owner: string; surname: string; nip: string; street: string; code: string; city: string; start: string; form: "regular" | "lump" | "linear"; zus: string }
export interface Sale { number: string; date: string; client: string; taxId: string; net: number; country: string; paid: boolean }
export interface Cost { number: string; date: string; seller: string; nip: string; net: number; vat: number }

export const hasBooks = () => existsSync(join(cfg, "site.json"));

/** The sample: the demo's invented firm, as it is. */
export function sample(today: string): void {
  rmSync(HOME, { recursive: true, force: true });
  const snap = makeDemoHome(HOME, today);
  put(join(cfg, "site.json"), { snap });
}

/** An empty firm of the visitor's own. */
export function empty(f: Firm, today: string): void {
  checkFirm(f, today);
  rmSync(HOME, { recursive: true, force: true });
  const snap = join(share, "provider", `${today}T08-00-00`);
  put(join(cfg, "site.json"), { snap });
  put(join(cfg, "tax.json"), { pesel: DEMO_PESEL, taxOffice: "0202", taxOfficeName: "Urzędu Skarbowego", pit11From: {}, cut: {}, jobs: {}, sickness: false });
  put(join(snap, "account.json"), { firm: {}, taxSetup: { zus: { value: "startRelief" } } });
  for (const n of ["invoices", "invoices-full", "corrections", "costs"]) put(join(snap, `${n}.json`), []);
  saveFirm(f, today);
}

export function firm(): Firm {
  const s = get(join(cfg, "tax.json")), a = get(join(snapDir(), "account.json"));
  const c = a.firm, seller = get(join(cfg, "company.json"));
  return { name: seller.name, owner: c.ownerFirst, surname: c.ownerLast, nip: c.tax_id, street: c.street, code: c.postal_code,
    city: c.city, start: s.firmStart, form: a.taxSetup.formHistory?.at(-1)?.value ?? "regular", zus: s.zusAccount ?? "" };
}

function checkFirm(f: Firm, today: string) {
  if (!f.name?.trim() || !/^\d{10}$/.test(f.nip)) throw new Error("Podaj nazwę firmy i NIP (10 cyfr).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.start) || f.start < "2026-01-01" || f.start > today) throw new Error(`Początek firmy: od 2026-01-01 do ${today}.`);
  if (f.zus && !nrbValid(f.zus)) throw new Error("Rachunek ZUS: to nie jest poprawny numer (26 cyfr).");
}

export function saveFirm(f: Firm, today: string): void {
  checkFirm(f, today);
  const snap = snapDir(), tax = get(join(cfg, "tax.json")), account = get(join(snap, "account.json"));
  account.firm = { tax_id: f.nip, ownerFirst: f.owner, ownerLast: f.surname, city: f.city, street: f.street, postal_code: f.code };
  account.taxSetup.formHistory = [{ fromDay: f.start, value: f.form,
    label: { regular: "Skala podatkowa", lump: "Ryczałt", linear: "Liniowy" }[f.form] }];
  put(join(snap, "account.json"), account);
  put(join(cfg, "tax.json"), { ...tax, firmStart: f.start, zusAccount: f.zus || undefined });
  put(join(cfg, "company.json"), { nip: f.nip, name: f.name.trim(), country: "PL", addressL1: `${f.street}, ${f.code} ${f.city}` });
  derive(today);
}

const rows = (name: string): any[] => get(join(snapDir(), `${name}.json`));
const safe = (s: string) => s.replace(/[^\w.-]+/g, "_");

export const sales = (): Sale[] => rows("invoices").map((i) => ({ number: i.number, date: i.invoice_date, client: i.buyerFirm,
  taxId: i.buyerTaxNo ?? "", country: i.buyerCountry, net: i.netSum / 100, paid: !!i.paid_date }));
export const costs = (): Cost[] => rows("costs").map((c) => ({ number: c.number, date: c.issue_date, seller: c.vendorName,
  nip: c.vendorTaxNo, net: c.netSum / 100, vat: c.vatSum / 100 }));

const checkItem = (number: string, date: string, net: number, today: string) => {
  if (!number?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(net > 0)) throw new Error("Podaj numer, datę i kwotę netto większą od zera.");
  const start = firm().start;
  if (date < start || date > today) throw new Error(`Data: od początku firmy (${start}) do ${today}.`);
};

export function addSale(s: Sale, today: string): void {
  checkItem(s.number, s.date, s.net, today);
  const list = rows("invoices");
  if (list.some((i) => i.number === s.number)) throw new Error("Faktura o tym numerze już jest.");
  const net = Math.round(s.net * 100), country = s.country.trim().toUpperCase() || "DE";
  if (!/^[A-Z]{2}$/.test(country) || country === "PL") throw new Error("Kraj nabywcy: dwie litery, inny niż PL (np. DE).");
  const due = new Date(Date.parse(s.date) + 14 * 86_400_000).toISOString().slice(0, 10);
  const inv = {
    number: s.number.trim(), invoice_date: s.date, sale_date: s.date, payment_date: due, paid_date: s.paid ? s.date : null,
    status: s.paid ? "paid" : "sent", currency: "PLN", netSum: net, vatSum: 0,
    services: [{ name: "Usługa", vatMark: "np", unit: "usł.", quantity: 1, unitNet: net, netSum: net }],
    buyerFirm: s.client || "Klient", buyerCountry: country, buyerTaxNo: s.taxId, buyerStreet: "-", buyerHouse: "1",
    buyerZip: "00-000", buyerCity: "-",
    bank_account: "-", bank_name: "-",
  };
  const xml = buildFa3(fa3FromProvider(inv as never, get(join(cfg, "company.json")), `${s.date}T12:00:00Z`));
  put(join(snapDir(), "ksef-xml", `${safe(inv.number)}.xml`), xml);
  putSales([...list, inv], today);
}

function putSales(list: unknown[], today: string) {
  put(join(snapDir(), "invoices.json"), list);
  put(join(snapDir(), "invoices-full.json"), list);
  derive(today);
}

export function addCost(c: Cost, today: string): void {
  checkItem(c.number, c.date, c.net, today);
  put(join(snapDir(), "costs.json"), [...rows("costs"), { number: c.number.trim(), issue_date: c.date, received_date: c.date, currency: "PLN",
    netSum: Math.round(c.net * 100), vatSum: Math.round((c.vat || 0) * 100), vendorName: c.seller || "Sprzedawca",
    vendorTaxNo: c.nip, source: "manual", category: "services" }]);
  derive(today);
}

export function remove(kind: "sale" | "cost", index: number, today: string): void {
  if (kind === "cost") {
    put(join(snapDir(), "costs.json"), rows("costs").filter((_, i) => i !== index));
    return derive(today);
  }
  const list = rows("invoices"), gone = list[index];
  if (!gone) return;
  rmSync(join(snapDir(), "ksef-xml", `${safe(gone.number)}.xml`), { force: true });
  putSales(list.filter((_, i) => i !== index), today);
}

/** The "provider's own sums" the checks compare with: what our code works out; a month keeps its paid state. */
function derive(today: string) {
  const snap = snapDir(), start = get(join(cfg, "tax.json")).firmStart as string;
  const books = { sales: rows("invoices").map(saleFromProvider), buys: rows("costs").map((c) => purchaseFromProvider(c, {})) };
  const settings = loadSettings(join(cfg, "tax.json"), snap), none = { saf: [], pit: [], zus: [] };
  const periods = demoMonths(start, today).map(([y, m]) => `${y}-${pad(m)}`);
  const kp = kpirMonths(kpirRows(books.sales, books.buys), periods as never);
  const due = periods.map((p) => dueRows(books, none, settings, `${addMonths(p as never, 1)}-01` as never, 62).filter((r) => r.period === p));
  const sum = (i: number, kind: string) => due[i]!.find((r) => r.kind === kind)?.amount ?? 0;
  const state = (file: string, p: string) => (existsSync(join(snap, file)) && get(join(snap, file)).find((r: any) => r.period === `${p}-01`)?.status)
    || (p === periods.at(-1) ? "unpaid" : "paid");
  const write = (file: string, row: (p: string, i: number) => object) => {
    const all = periods.map((p, i) => ({ period: `${p}-01`, ...row(p, i) }));
    put(join(snap, file), all);
  };
  write("books.json", (_, i) => ({ incomeSum: kp[i]!.income, costSum: kp[i]!.costs }));
  write("jpk_files.json", (p, i) => ({ taxDue: sum(i, "JPK_V7M"), status: state("jpk_files.json", p),
    sentState: state("jpk_files.json", p) === "paid" ? "sent" : "draft" }));
  write("pit_rows.json", (p, i) => ({ payableSum: sum(i, "PIT-5"), status: state("pit_rows.json", p) }));
  const zus = zusByForm(kp, settings);
  write("zus_rows.json", (p, i) => {
    const z = zus[i]!;
    return { totalSum: sum(i, "ZUS"), socialSum: z.social - z.labourFund, healthSum: z.health,
      fundSum: z.labourFund, status: state("zus_rows.json", p) };
  });
}
