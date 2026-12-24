import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { ksefDate, party, purchaseFromProvider, saleFromProvider } from "./to-domain";

test("ksefDate reads the day KSeF gave the number", () => {
  expect(ksefDate("1111111111-20260728-AB12CD340000-7F")).toBe("2026-07-28");
  expect(() => ksefDate("x")).toThrow();
});

test("party splits an EU VAT number into country and number", () => {
  expect(party("A", "PL", "IE1234567X")).toEqual({ name: "A", country: "IE", taxId: "1234567X" });
  expect(party("B", "PL", "1111111111")).toEqual({ name: "B", country: "PL", taxId: "1111111111" });
  expect(party("C", "GB", "")).toEqual({ name: "C", country: "GB" });
});

test("only PLN np sales so far; a foreign cost needs its NBP rate and no VAT", () => {
  const sale = { number: "S/1", currency: "PLN", vatSum: 0, services: [{ vatMark: "np" }] };
  expect(() => saleFromProvider({ ...sale, currency: "EUR" })).toThrow("S/1: only PLN sales so far");
  expect(() => saleFromProvider({ ...sale, vatSum: 23 })).toThrow("S/1: only np sales so far");
  expect(() => saleFromProvider({ ...sale, services: [{ vatMark: "23" }] })).toThrow("S/1: only np sales so far");
  const cost = { number: "C/1", issue_date: "2026-08-10", currency: "USD", netSum: 100, vatSum: 0, vendorName: "X", vendorTaxNo: "IE1" };
  expect(() => purchaseFromProvider(cost, {})).toThrow("C/1: need the NBP rate for USD");
  expect(() => purchaseFromProvider({ ...cost, vatSum: 5 }, { "C/1": "4.0000" })).toThrow("not an import");
  expect(() => purchaseFromProvider({ ...cost, currency: "PLN" }, {})).toThrow("foreign seller billing in PLN");
});

// Made-up books only (a fake NIP and KSeF numbers): no real data in the repo.
test("a sale sent to KSeF on its day is in KSeF, a later one went outside; a KSeF cost keeps its number", () => {
  const sale = { number: "1/07/2026", currency: "PLN", vatSum: 0, services: [{ vatMark: "np" }], invoice_date: "2026-07-28",
    sale_date: "2026-07-28", netSum: 100_000, buyerFirm: "Client Ltd", buyerCountry: "IE", buyerTaxNo: "IE1234567X" };
  const k = "1234563218-20260728-AB12CD340000-7F";
  expect(saleFromProvider({ ...sale, ksef_number: k }).ksef).toEqual({ mode: "ksef", number: k, assignedOn: "2026-07-28" });
  expect(saleFromProvider({ ...sale, ksef_number: k.replace("0728", "0730") }).ksef.mode).toBe("outside");
  const s = saleFromProvider({ ...sale, buyerFirm: "", buyerFirst: "Jan", buyerLast: "Kowalski" });
  expect([s.buyer.name, s.ksef.mode, s.net]).toEqual(["Jan Kowalski", "outside", gr(100_000)]);
  const cost = { number: "K/1", issue_date: "2026-08-03", currency: "PLN", netSum: 1_000, vatSum: 230, vendorName: "Biuro",
    vendorTaxNo: "1234563218", source: "ksef" };
  expect(purchaseFromProvider(cost, {}, { "K/1": k }).ksef).toEqual({ mode: "ksef", number: k, assignedOn: "2026-07-28" });
  expect(purchaseFromProvider(cost, {}).ksef).toEqual({ mode: "ksef", number: "unknown-K/1", assignedOn: "2026-08-03" });
});
