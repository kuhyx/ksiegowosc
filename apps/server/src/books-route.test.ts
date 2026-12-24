// /api/books (the Przychody and Koszty lists): made-up documents only.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Purchase, type Sale, gr } from "@ksiegowosc/domain";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type Data, createApp } from "./app";
import { createAuth } from "./auth";
import { booksAnswer, snapshotMarks } from "./books-route";

const sale = (n: string, workEnd: string, net: number, ksef?: string): Sale => ({
  number: n, issueDate: workEnd, workEnd, buyer: { name: "Example Client Ltd", country: "GB" }, kind: "np-28b", net: gr(net),
  ksef: { mode: "ksef", ...(ksef ? { number: ksef } : {}) },
});
const buy = (n: string, day: string, net: number, vat?: number): Purchase => ({
  number: n, issueDate: day, receivedOn: day, seller: { name: `Seller ${n}`, country: "PL", taxId: "5260250274" }, kind: "domestic",
  net: gr(net), ...(vat === undefined ? {} : { vat: gr(vat) }), ksef: { mode: "outside" },
});
const books = {
  sales: [sale("1/02/2026", "2026-02-28", 1_000_000, "5260250274-20260228-ABC"), sale("1/03/2026", "2026-03-31", 1_000_000, "unknown-1"), sale("1/01/2027", "2027-01-31", 5)],
  buys: [buy("K/1", "2026-03-03", 20_000, 4_600), buy("K/2", "2026-03-03", 1_000), buy("K/9", "2027-01-03", 1)],
};

test("booksAnswer: the year's documents newest first, sums by month and for the year", () => {
  const a = booksAnswer(books, 2026);
  expect(a.sales.map((d) => d.number)).toEqual(["1/03/2026", "1/02/2026"]);
  expect(a.sales[1]).toEqual({
    number: "1/02/2026", date: "2026-02-28", party: "Example Client Ltd", country: "GB", net: gr(1_000_000), vat: null, ksef: "5260250274-20260228-ABC",
    status: null, paidOn: null, dueOn: null, copy: null,
  });
  expect(a.sales[0]!.ksef).toBeNull(); // a placeholder number is no KSeF number
  expect(a.costs.map((d) => [d.number, d.vat])).toEqual([["K/2", null], ["K/1", gr(4_600)]]);
  expect(a.months[2]).toEqual({ period: "2026-03", income: gr(1_000_000), costs: gr(21_000), gain: gr(979_000) });
  expect(a.months[0]).toEqual({ period: "2026-01", income: gr(0), costs: gr(0), gain: gr(0) });
  expect(a.total).toEqual({ income: gr(2_000_000), costs: gr(21_000), gain: gr(1_979_000) });
  expect(a.byCategory).toEqual([{ category: "", net: gr(21_000) }]); // no marks: one blank category
  expect(() => booksAnswer(books, 1999)).toThrow(/year/);
});

// A made-up snapshot: the provider's own fields, as its API lists them.
const snap = mkdtempSync(join(tmpdir(), "ks-books-snap-"));
writeFileSync(join(snap, "invoices.json"), JSON.stringify([
  { number: "1/02/2026", status: "paid", paid_date: "2026-03-09", payment_date: "2026-03-14", invoice_date: "2026-02-28", sale_date: "2026-02-28",
    buyerFirm: "Example Client Ltd", buyerStreet: "Main St", buyerHouse: "1", buyerFlat: "2", buyerZip: "00000",
    buyerCity: "London", buyerCountry: "GB", buyerTaxNo: "GB1", currency: "PLN", saleKind: "service",
    services: [{ name: "Service A", unit: "szt.", quantity: 1, unitNet: 1_000_000, vatMark: "np" }, { name: "x" }] },
  { number: "2/02/2026", buyerFirst: "Jan", buyerLast: "Kowalski" },
  { number: "1/03/2026", status: "sent", paid_date: null, payment_date: "2026-04-14" },
  { number: "1/99/2026" },
]));
writeFileSync(join(snap, "costs.json"), JSON.stringify([{ number: "K/1", category: "Kategoria A" }, { number: "K/2", category: "Kategoria B" }]));

test("snapshotMarks: the paid mark of each sale and the category of each cost; none from a folder without the files", () => {
  const m = snapshotMarks(snap);
  expect(m.sales["1/02/2026"]).toMatchObject({ status: "paid", paidOn: "2026-03-09", dueOn: "2026-03-14" });
  expect(m.sales["1/02/2026"]!.copy).toEqual({
    client: { name: "Example Client Ltd", street: "Main St 1/2", postCode: "00000", city: "London", country: "GB", taxId: "GB1" },
    lines: [{ name: "Service A", unit: "szt.", quantity: 1, unitNet: gr(1_000_000), vat: "np" }, { name: "x", unit: "", quantity: 1, unitNet: gr(0), vat: "" }],
    currency: "PLN", saleType: "service", paymentDays: 14, issued: "2026-02-28", sold: "2026-02-28",
  });
  expect(m.sales["2/02/2026"]!.copy).toMatchObject({ client: { name: "Jan Kowalski", street: "" }, lines: [], currency: "PLN", saleType: "service", paymentDays: 14 });
  expect(m.sales["1/99/2026"]).toMatchObject({ status: null, paidOn: null, dueOn: null });
  expect(m.costs["K/2"]).toBe("Kategoria B");
  expect(snapshotMarks(join(snap, "none"))).toEqual({ sales: {}, costs: {} });
  const a = booksAnswer(books, 2026, m);
  expect(a.sales.map((d) => [d.number, d.status, d.paidOn, d.dueOn])).toEqual([["1/03/2026", "sent", null, "2026-04-14"], ["1/02/2026", "paid", "2026-03-09", "2026-03-14"]]);
  expect(a.costs.map((d) => d.category)).toEqual(["Kategoria B", "Kategoria A"]);
  // the biggest first; a tie goes by name
  expect(a.byCategory).toEqual([{ category: "Kategoria A", net: gr(20_000) }, { category: "Kategoria B", net: gr(1_000) }]);
  const tie = booksAnswer({ sales: [], buys: [buy("A", "2026-01-01", 5), buy("B", "2026-01-01", 5)] }, 2026, { sales: {}, costs: { A: "b", B: "a" } });
  expect(tie.byCategory.map((k) => k.category)).toEqual(["a", "b"]);
});

const settings: Settings = { taxOffice: "", firmStart: "2026-02-02", sickness: false, cut: {}, pit11From: {}, jobs: {}, form: { "2027": "ryczalt12" } };
const data = { snapshot: snap, settings, books, account: [], inf: { saf: [], pit: [], zus: [] } } as Data;
const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), "ks-books-")), "p.json"), localOrigins: ["http://localhost:8787"] });
const open = { ...auth, guard: async (_c: unknown, next: () => Promise<void>) => next() } as typeof auth;
const H = { host: "localhost:8787", origin: "http://localhost:8787" };
const app = createApp({ load: async () => data, today: () => "2027-02-01" }, open);

test("GET /api/books: this year by default, a year by ?year, 400 on a bad year", async () => {
  const now = (await (await app.request("/api/books", { headers: H })).json()) as any;
  expect(now.year).toBe(2027);
  expect(now.total.income).toBe(5);
  expect(now.form).toBe("ryczalt12"); // the year's own tax form, for the app's tax-step bar
  const y = (await (await app.request("/api/books?year=2026", { headers: H })).json()) as any;
  expect(y.sales).toHaveLength(2);
  expect(y.form).toBe("skala"); // no form set for 2026: skala
  expect(y.sales[1].status).toBe("paid"); // the route reads the marks from the snapshot
  const bad = await app.request("/api/books?year=x", { headers: H });
  expect(bad.status).toBe(400);
});
