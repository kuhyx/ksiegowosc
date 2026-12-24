import { expect, test } from "bun:test";
import { incomeDate, kpirMonths, kpirRows } from "./kpir";
import { gr } from "./money";
import type { Purchase, Sale } from "./vat";

const sale = (number: string, workEnd: string, issueDate: string, prepaidOn?: string): Sale => ({
  number, issueDate, workEnd, prepaidOn, buyer: { name: "Example Client Ltd", country: "GB" }, kind: "np-28b", net: gr(100000),
  ksef: { mode: "ksef" },
});
const buy: Purchase = { number: "FV 1/11", issueDate: "2026-11-05", receivedOn: "2026-11-06",
  seller: { name: "Dostawca", country: "PL" }, ksef: { mode: "ksef" }, kind: "domestic", net: gr(2000), vat: gr(460) };

test("income counts on the earliest of work end, invoice and pay", () => {
  expect(incomeDate(sale("1", "2026-11-30", "2026-11-30"))).toBe("2026-11-30");
  expect(incomeDate(sale("2", "2026-11-30", "2026-11-28"))).toBe("2026-11-28");
  expect(incomeDate(sale("3", "2026-11-30", "2026-12-01", "2026-11-20"))).toBe("2026-11-20");
});

test("rows sort by date then document; months add up income and costs", () => {
  const rows = kpirRows([sale("B", "2026-11-30", "2026-11-30"), sale("A", "2026-11-30", "2026-11-30"),
    sale("C", "2026-12-31", "2026-12-31")], [buy]);
  expect(rows.map((r) => [r.date, r.doc, r.income, r.cost])).toEqual([
    ["2026-11-05", "FV 1/11", gr(0), gr(2000)],
    ["2026-11-30", "A", gr(100000), gr(0)],
    ["2026-11-30", "B", gr(100000), gr(0)],
    ["2026-12-31", "C", gr(100000), gr(0)],
  ]);
  expect(rows[0]!.party).toBe("Dostawca");
  expect(kpirMonths(rows, ["2026-10", "2026-11", "2026-12"])).toEqual([
    { period: "2026-10", income: gr(0), costs: gr(0) },
    { period: "2026-11", income: gr(200000), costs: gr(2000) },
    { period: "2026-12", income: gr(100000), costs: gr(0) },
  ]);
});
