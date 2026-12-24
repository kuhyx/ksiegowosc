// The PIT-28 and PIT-36L dry runs on made-up books: 10,000 zł a month from February 2026, no snapshot needed.
import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { formatPit36l, pit36lDryRun } from "./liniowy-dry";
import { formatPit28, pit28DryRun } from "./pit28-dry";
import type { Settings } from "./snapshot";
import { saleFromProvider } from "./to-domain";

const S: Settings = { taxOffice: "0202", firmStart: "2026-02-02", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const sale = (p: string) => saleFromProvider({
  number: `1/${p}`, invoice_date: `${p}-28`, sale_date: `${p}-28`, netSum: 1_000_000, currency: "PLN", vatSum: 0,
  services: [{ vatMark: "np" }], buyerFirm: "Example Client Ltd", buyerCountry: "GB", buyerTaxNo: "",
});
const months = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];
const books = { sales: months.map(sale), buys: [] };

test("PIT-28: closed months as they are, the rest a repeat of the last; the text shows each month and the sum", () => {
  const d = pit28DryRun(books, { ...S, form: { 2027: "ryczalt12" } }, 2027, "2027-03-05");
  expect([d.months.length, d.guessed, d.closedTo]).toEqual([12, 10, "2027-02"]);
  expect(d.result.revenue).toBe(gr(12_000_000));
  const txt = formatPit28(d);
  expect(txt.split("\n")[0]).toBe("PIT-28 for 2027: books to 2027-02, 10 month(s) guessed as a repeat");
  expect(txt).toMatch(/\n(to pay |back   ) .*\(with PIT-28, 15 Feb to 30 Apr 2028\)$/);
  const none = pit28DryRun({ sales: [], buys: [] }, { ...S, form: { 2027: "ryczalt12" } }, 2027, "2026-12-08");
  expect([none.closedTo, none.guessed]).toEqual(["none", 12]);
  expect(formatPit28(pit28DryRun(books, { ...S, form: { 2026: "ryczalt12" } }, 2026, "2027-02-01")).split("\n")[0]).toBe("PIT-28 for 2026: books to 2026-12");
  expect(() => pit28DryRun(books, S, 2027, "2027-03-05")).toThrow(/not on ryczałt/);
});

test("PIT-36L: the same on 19%, with the health that comes off; the text ends with the rest", () => {
  const li = { ...S, form: { 2027: "liniowy" as const } };
  const d = pit36lDryRun(books, li, 2027, "2027-03-05");
  expect([d.months.length, d.guessed, d.closedTo]).toEqual([12, 10, "2027-02"]);
  const txt = formatPit36l(d);
  expect(txt.split("\n")[0]).toBe("PIT-36L for 2027: books to 2027-02, 10 month(s) guessed as a repeat");
  expect(txt).toContain("\n2027-01  gain so far ");
  expect(txt).toMatch(/\n(to pay    |back      ) .*\(with PIT-36L by 30 Apr 2028\)$/);
  const firstYear = pit36lDryRun(books, { ...S, form: { 2026: "liniowy" } }, 2026, "2027-02-01");
  expect([firstYear.closedTo, firstYear.guessed, firstYear.months.length]).toEqual(["2026-12", 0, 11]);
  expect(pit36lDryRun({ sales: [], buys: [] }, li, 2027, "2026-12-08").closedTo).toBe("none");
  expect(() => pit36lDryRun(books, S, 2027, "2027-03-05")).toThrow(/not on 19%/);
});
