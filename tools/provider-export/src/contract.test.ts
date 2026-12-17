import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formsCmd, formsText, invoiceAlerts, rateFor, readContract, snapshotInvoiceAlerts, type Contract } from "./contract";

const c: Contract = { client: "Client Inc.", rates: [{ from: "2026-12", net: "15000", source: "Amendment One" }, { from: "2026-06", net: "10000", source: "Exhibit A" }] };
const inv = (number: string, sale_date: string, zl: number) => ({ number, sale_date, net_price: zl * 100 });

test("contract: the rate in force by month, from the newest entry that started", () => {
  expect(rateFor(c, "2026-05")).toBeUndefined();
  expect(rateFor(c, "2026-11")).toEqual({ net: gr(1_000_000), source: "Exhibit A" });
  expect(rateFor(c, "2027-03")).toEqual({ net: gr(1_500_000), source: "Amendment One" });
});

test("contract: an invoice off the rate, a month with none, and this month's invoice near its end", () => {
  const xs = [inv("1/11/2026", "2026-11-30", 10000), inv("1/12/2026", "2026-12-31", 10000)];
  expect(invoiceAlerts(c, xs, "2026-12-08", "2026-11")).toEqual([]);
  const a = invoiceAlerts(c, xs, "2027-02-27", "2026-11");
  expect(a[0]).toContain("INVOICE 2026-12: 1/12/2026 make 10");
  expect(a[0]).toContain("Amendment One");
  expect(a[1]).toContain("INVOICE 2027-01: no invoice yet");
  expect(a[2]).toContain("INVOICE 2027-02: make it on the last day");
  expect(a).toHaveLength(3);
});

test("contract: the year's forms list ryczałt first at 15,000 zł a month", () => {
  const t = formsText(c, 2027, "2026-06-08", false, gr(300_000));
  expect(t[0]).toContain("180");
  expect(t[1]).toContain("ryczałt 12%");
  expect(t.at(-1)).toContain("20 Feb");
});

test("contract from a file: the alerts of a snapshot and the forms command, or a hint without one", () => {
  const d = mkdtempSync(join(tmpdir(), "contract-")), file = join(d, "contract.json"), snap = join(d, "snap");
  try {
    expect(readContract(file)).toBeUndefined();
    expect(formsCmd([], "2026-06-08", false, "2026-12-08", file)).toBe(`no ${file}: see docs/contract.md`);
    expect(snapshotInvoiceAlerts(snap, "2026-12-08", "2026-11", file)).toEqual([]);
    writeFileSync(file, JSON.stringify(c));
    expect(readContract(file)).toEqual(c);
    expect(snapshotInvoiceAlerts(snap, "2026-12-08", "2026-11", file)).toEqual([]); // no invoices-full.json yet
    mkdirSync(snap), writeFileSync(join(snap, "invoices-full.json"), JSON.stringify([inv("1/10/2026", "2026-10-31", 10000)]));
    expect(snapshotInvoiceAlerts(snap, "2026-12-08", "2026-10", file)).toEqual([expect.stringContaining("INVOICE 2026-11: no invoice yet")]);
    expect(formsCmd([], "2026-06-08", false, "2026-12-08", file)).toStartWith("2027 at the contract's rates");
    expect(formsCmd(["2026", "1000"], "2026-06-08", true, "2026-12-08", file)).toContain("costs 1");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
