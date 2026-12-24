// pit36Ready (pit36-dry.ts): the year's PIT-36 can be filed once December is closed and another payer's PIT-11 is read.
import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { pit36Ready } from "./pit36-dry";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up books: 10,000 zł a month from February 2026, no costs.
const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
const months = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const books = { sales: months.map(sale), buys: [] };
const job = { payer: "Firma X", pay: "20000.00", costs: "4000.00", socialZus: "2742.00", advance: "1200.00" };
const settings = (o: any = {}): any => ({ taxOffice: "0202", firmStart: "2026-02-01", sickness: false, cut: {},
  pit11From: { 2026: "Firma X" }, jobs: { 2026: [job] }, ...o });

test("ready from 21 January with December in the books and the PIT-11 read", () => {
  expect(pit36Ready(books, settings(), 2026, "2027-02-20")).toBe(true);
  expect(pit36Ready(books, settings({ pit11From: {}, jobs: {} }), 2026, "2027-01-21")).toBe(true);
});

test("not ready: before 21 January (December still open), the PIT-11 not read, or not on the scale", () => {
  expect(pit36Ready(books, settings(), 2026, "2027-01-20")).toBe(false);
  expect(pit36Ready(books, settings({ jobs: {} }), 2026, "2027-02-20")).toBe(false);
  expect(pit36Ready(books, settings(), 2026, "2026-12-13")).toBe(false);
  // A December with no sale is closed too: nothing was earned.
  expect(pit36Ready({ sales: books.sales.slice(0, -1), buys: [] }, settings(), 2026, "2027-02-20")).toBe(true);
  expect(pit36Ready(books, settings({ form: { 2026: "ryczalt12" } }), 2026, "2027-02-20")).toBe(false);
  expect(pit36Ready(books, settings(), 2020, "2027-02-20")).toBe(false);
});
