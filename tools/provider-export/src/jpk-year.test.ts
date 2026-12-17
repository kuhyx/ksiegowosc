// jpk-year: a made-up firm (NIP 1111111111, the ZUS test-set PESEL), made-up invoices and costs, a fake white list.
import { expect, test } from "bun:test";
import { type Purchase, gr } from "@ksiegowosc/domain";
import { type YearInput, jpkYear, viesUrl, wlSearchUrl } from "./jpk-year";
import type { Settings } from "./snapshot";

const ACCOUNT = [{ company_data: { tax_id: "1111111111", pesel: "18111193241", owner_name: "Jan", owner_surname: "Testowy" } }];
const S: Settings = { taxOffice: "1471", firmStart: "2026-06-08", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const inv = (n: string, day: string, net: number) => ({
  number: n, invoice_date: day, sale_date: day, net_price: net, currency: "PLN", tax_price: 0,
  services: [{ tax_symbol: "np", name: "Software development" }], client_company_name: "Acme Inc.", client_country: "US",
  client_tax_code: "12-3456789", client_street: "Main St", client_street_number: "5", client_post_code: "94105", client_city: "San Francisco",
});
const buy = (n: string, day: string, net: number, nip?: string): Purchase => ({
  number: n, issueDate: day, receivedOn: day, kind: "domestic", net: gr(net), vat: gr(0), ksef: { mode: "outside" },
  seller: { name: `Seller ${n}`, country: "PL", ...(nip ? { taxId: nip } : {}) },
});
const D: YearInput = {
  year: 2026, account: ACCOUNT, invoices: [inv("1/06/2026", "2026-06-30", 1_000_000), inv("1/01/2027", "2027-01-31", 5)],
  costs: [{ number: "K/1", description: "Biuro rachunkowe" }],
  buys: [buy("K/1", "2026-07-03", 20_000, "5260250274"), buy("K/9", "2027-01-03", 1, "5260250274")],
  books: [{ period: "2026-06", income_price: 1_000_000, expenses_price: 0 }, { period: "2026-07", income_price: 0, expenses_price: 20_000 }],
};
const urls: string[] = [];
const wl = async (url: string) => (urls.push(url), {
  status: 200, json: async () => ({ result: { subject: url.includes("5260250274") ? { workingAddress: "PROSTA 1, 00-001 WARSZAWA", residenceAddress: null } : null } }),
});

test("skala: JPK_PKPIR of the year's lines; client address from the invoice, seller's from the white list; sums match the provider", async () => {
  const r = await jpkYear(D, S, "2027-03-01T10:00:00Z", { fetch: wl });
  expect(r.kind).toBe("JPK_PKPIR");
  expect(r.lines).toBe(2);
  expect(r.xml).toContain("<K_5B>Main St 5, 94105 San Francisco, US</K_5B>");
  expect(r.xml).toContain("<K_5B>PROSTA 1, 00-001 WARSZAWA</K_5B><K_6>Biuro rachunkowe</K_6>");
  expect(r.xml).toContain("<K_4A>US</K_4A><K_4B>123456789</K_4B>");
  expect(r.xml).toContain("<DataOd>2026-01-01</DataOd><DataDo>2026-12-31</DataDo><KodUrzedu>1471</KodUrzedu>");
  expect(r.xml).toContain("<etd:DataUrodzenia>1918-11-11</etd:DataUrodzenia>");
  expect(r.xml).toContain("<CelZlozenia>1</CelZlozenia>");
  expect({ income: r.income, costs: r.costs }).toEqual({ income: gr(1_000_000), costs: gr(20_000) });
  const { byMonth: inf, ...infYear } = r.provider!;
  expect(infYear).toEqual({ income: gr(1_000_000), costs: gr(20_000) });
  expect(inf).toEqual(r.byMonth); // The provider's months agree with the file's lines
  expect(r.byMonth[5]).toEqual({ period: "2026-06", income: gr(1_000_000), costs: gr(0) });
  expect(r.byMonth[6]).toEqual({ period: "2026-07", income: gr(0), costs: gr(20_000) });
  expect(r.byMonth.map((m) => m.period)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
  expect(urls).toEqual(["https://wl-api.mf.gov.pl/api/search/nip/5260250274?date=2026-07-03"]);
});

test("ryczałt: JPK_EWP with the sales only; korekta sets CelZlozenia 2", async () => {
  const r = await jpkYear(D, { ...S, form: { 2026: "ryczalt12" } }, "2027-03-01T10:00:00Z", { fetch: wl, korekta: true });
  expect(r.kind).toBe("JPK_EWP");
  expect(r.lines).toBe(1);
  expect(r.xml).toContain("<K_8>10000.00</K_8><K_9>12</K_9>");
  expect(r.xml).toContain("<CelZlozenia>2</CelZlozenia>");
});

test("a seller off the white list needs addresses.json; a bad NIP never reaches the list", async () => {
  const off = { ...D, buys: [buy("K/1", "2026-07-03", 20_000, "1111111111")] };
  await expect(jpkYear(off, S, "2027-03-01T10:00:00Z", { fetch: wl })).rejects.toThrow(/addresses.json/);
  const r = await jpkYear(off, S, "2027-03-01T10:00:00Z", { fetch: wl, addresses: { "1111111111": "ul. Krótka 2, 00-002 Warszawa" } });
  expect(r.xml).toContain("<K_5B>ul. Krótka 2, 00-002 Warszawa</K_5B>");
  expect(() => wlSearchUrl("123", "2026-07-03")).toThrow(/10 digits/);
});

test("an EU seller: the address from VIES (GET to the EU host); addresses.json still wins", async () => {
  const eu: Purchase = { ...buy("INV-3", "2026-08-10", 12_000), kind: "import-28b", seller: { name: "Cloud Ltd", country: "IE", taxId: "1234567X" } };
  const seen: string[] = [];
  const vies = async (url: string) => (seen.push(url), { status: 200, json: async () => ({ isValid: true, address: "1 DOCK ROAD,\nDUBLIN 2" }) });
  const r = await jpkYear({ ...D, buys: [eu] }, S, "2027-03-01T10:00:00Z", { fetch: vies });
  expect(r.xml).toContain("<K_5B>1 DOCK ROAD, DUBLIN 2, IE</K_5B>");
  expect(seen).toEqual(["https://ec.europa.eu/taxation_customs/vies/rest-api/ms/IE/vat/1234567X"]);
  const own = await jpkYear({ ...D, buys: [eu] }, S, "2027-03-01T10:00:00Z", { fetch: vies, addresses: { "Cloud Ltd": "Own 1, Dublin" } });
  expect(own.xml).toContain("<K_5B>Own 1, Dublin</K_5B>");
  const none = async () => ({ status: 200, json: async () => ({ isValid: false }) });
  await expect(jpkYear({ ...D, buys: [eu] }, S, "2027-03-01T10:00:00Z", { fetch: none })).rejects.toThrow(/no address in VIES/);
  expect(() => viesUrl("US", "123")).toThrow(/EU VAT/);
});
