import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { ksefDate, party, purchaseFromProvider, saleFromProvider } from "./to-domain";

test("ksefDate reads the day KSeF gave the number", () => {
  expect(ksefDate("8506553500-20260728-AB12CD340000-7F")).toBe("2026-07-28");
  expect(() => ksefDate("x")).toThrow();
});

test("party splits an EU VAT number into country and number", () => {
  expect(party("A", "PL", "IE7509203XO")).toEqual({ name: "A", country: "IE", taxId: "7509203XO" });
  expect(party("B", "PL", "2785454916")).toEqual({ name: "B", country: "PL", taxId: "2785454916" });
  expect(party("C", "US", "")).toEqual({ name: "C", country: "US" });
});

test("only PLN np sales so far; a foreign cost needs its NBP rate and no VAT", () => {
  const sale = { number: "S/1", currency: "PLN", tax_price: 0, services: [{ tax_symbol: "np" }] };
  expect(() => saleFromProvider({ ...sale, currency: "EUR" })).toThrow("S/1: only PLN sales so far");
  expect(() => saleFromProvider({ ...sale, tax_price: 23 })).toThrow("S/1: only np sales so far");
  expect(() => saleFromProvider({ ...sale, services: [{ tax_symbol: "23" }] })).toThrow("S/1: only np sales so far");
  const cost = { number: "C/1", issue_date: "2026-08-10", currency: "USD", net_price: 100, tax_price: 0, seller_name: "X", seller_tax_code: "IE1" };
  expect(() => purchaseFromProvider(cost, {})).toThrow("C/1: need the NBP rate for USD");
  expect(() => purchaseFromProvider({ ...cost, tax_price: 5 }, { "C/1": "4.0000" })).toThrow("not an import");
  expect(() => purchaseFromProvider({ ...cost, currency: "PLN" }, {})).toThrow("foreign seller billing in PLN");
});

// Made-up books only (a fake NIP and KSeF numbers): no real data in the repo.
test("a sale sent to KSeF on its day is in KSeF, a later one went outside; a KSeF cost keeps its number", () => {
  const sale = { number: "1/07/2026", currency: "PLN", tax_price: 0, services: [{ tax_symbol: "np" }], invoice_date: "2026-07-28",
    sale_date: "2026-07-28", net_price: 100_000, client_company_name: "Client Ltd", client_country: "IE", client_tax_code: "IE1234567X" };
  const k = "5260250995-20260728-AB12CD340000-7F";
  expect(saleFromProvider({ ...sale, ksef_number: k }).ksef).toEqual({ mode: "ksef", number: k, assignedOn: "2026-07-28" });
  expect(saleFromProvider({ ...sale, ksef_number: k.replace("0728", "0730") }).ksef.mode).toBe("outside");
  const s = saleFromProvider({ ...sale, client_company_name: "", client_first_name: "Jan", client_last_name: "Kowalski" });
  expect([s.buyer.name, s.ksef.mode, s.net]).toEqual(["Jan Kowalski", "outside", gr(100_000)]);
  const cost = { number: "K/1", issue_date: "2026-08-03", currency: "PLN", net_price: 1_000, tax_price: 230, seller_name: "Biuro",
    seller_tax_code: "5260250995", source: "ksef" };
  expect(purchaseFromProvider(cost, {}, { "K/1": k }).ksef).toEqual({ mode: "ksef", number: k, assignedOn: "2026-07-28" });
  expect(purchaseFromProvider(cost, {}).ksef).toEqual({ mode: "ksef", number: "unknown-K/1", assignedOn: "2026-08-03" });
});
