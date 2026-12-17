import { expect, test } from "bun:test";
import { gr, taxMicroAccount } from "@ksiegowosc/domain";
import type { DueRow } from "./due";
import { formatTransfers, payIds, transfers, zusFormsGuide } from "./pay";
import type { Settings } from "./snapshot";

const NIP = "1234563218"; // the Ministry's sample NIP
const NRS = "61109010140000071219812874"; // the common IBAN sample, standing in for an NRS
const s: Settings = { taxOffice: "0202", firmStart: "2026-06-08", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const account = (tax = taxMicroAccount(NIP), zus = NRS) =>
  ({ company_data: { tax_id: NIP }, accounting_settings: { individual_tax_account_number: tax, insurance_fee_account_number: zus } });

test("ids: NIP and ZUS account from the provider; tax.json zusAccount wins but a mismatch warns", () => {
  expect(payIds(account(), s)).toEqual({ nip: NIP, zusAccount: NRS, warnings: [] });
  const other = taxMicroAccount("5260250995"); // a valid NRB that is not the NRS above
  const r = payIds(account(), { ...s, zusAccount: other });
  expect(r.zusAccount).toBe(other);
  expect(r.warnings).toHaveLength(1);
});

test("ids: stop when the provider's mikrorachunek is not ours, or the ZUS account fails the check", () => {
  expect(() => payIds(account(taxMicroAccount("5260250995")), s)).toThrow(/mikrorachunek/);
  expect(() => payIds(account(undefined, "61109010140000071219812875"), s)).toThrow(/IBAN/);
});

test("transfers skip dues the provider shows as paid", () => {
  const row = (o: Partial<DueRow>): DueRow => ({ date: "2026-12-21", kind: "ZUS", period: "2026-11", what: "x", check: "", ...o }) as DueRow;
  const rows = [
    row({ amount: gr(87750) }),
    row({ kind: "PIT-5", amount: gr(117000), provider: { amount: gr(117000), status: "paid", done: true } }),
  ];
  const ts = transfers(rows, payIds(account(), s));
  expect(ts.map((t) => t.to)).toEqual(["ZUS"]);
  expect(formatTransfers(ts)).toContain("ZUS, your NRS: 61 1090 1014 0000 0712 1981 2874");
});

test("a tax transfer shows the form fields and the title as they go into the bank's tax form", () => {
  const rows = [({ date: "2026-12-22", kind: "PIT-5", period: "2026-11", what: "PIT-5 11/2026", check: "", amount: gr(117000) }) as DueRow];
  const out = formatTransfers(transfers(rows, payIds(account(), s)));
  expect(out).toContain("Urząd Skarbowy, mikrorachunek");
  expect(out).toContain("\n  form     typ N, identyfikator 1234563218, okres 26M11, symbol PIT\n  as title /TI/N1234563218/OKR/26M11/");
});

test("ZUS forms guide for a firm from 2026-06-08: change on 2027-01-01, forms by 2027-01-08", () => {
  const g = zusFormsGuide(s, "2026-12-07");
  expect(g).toContain("Send both forms by 2027-01-08");
  expect(g).toContain("600 (inna przyczyna wyrejestrowania)");
  expect(zusFormsGuide(s, "2027-03-01", 12)).toMatch(/^No change/);
});
