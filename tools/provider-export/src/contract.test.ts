import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formsCmd, formsText, invoiceAlerts, rateFor, readContract, snapshotInvoiceAlerts, type Contract } from "./contract";

const c: Contract = { client: "Example Client Ltd", rates: [{ from: "2026-09", net: "15000", source: "contract" }, { from: "2026-02", net: "10000", source: "contract" }] };
const inv = (number: string, sale_date: string, zl: number) => ({ number, sale_date, netSum: zl * 100 });

test("contract: the rate in force by month, from the newest entry that started", () => {
  expect(rateFor(c, "2026-01")).toBeUndefined();
  expect(rateFor(c, "2026-08")).toEqual({ net: gr(1_000_000), source: "contract" });
  expect(rateFor(c, "2027-03")).toEqual({ net: gr(1_500_000), source: "contract" });
});

test("contract: an invoice off the rate, a month with none, and this month's invoice near its end", () => {
  const xs = [inv("1/8/2026", "2026-08-31", 10000), inv("1/9/2026", "2026-09-30", 10000)];
  expect(invoiceAlerts(c, xs, "2026-09-08", "2026-08")).toEqual([]);
  const a = invoiceAlerts(c, xs, "2026-11-28", "2026-08");
  expect(a[0]).toContain("INVOICE 2026-09: 1/9/2026 make 10");
  expect(a[0]).toContain("contract");
  expect(a[1]).toContain("INVOICE 2026-10: no invoice yet");
  expect(a[2]).toContain("INVOICE 2026-11: make it on the last day");
  expect(a).toHaveLength(3);
});

test("contract: the year's forms list ryczałt first at 15,000 zł a month", () => {
  const t = formsText(c, 2027, "2026-02-02", false, gr(300_000));
  expect(t[0]).toContain("180");
  expect(t[1]).toContain("ryczałt 12%");
  expect(t.at(-1)).toContain("20 Feb");
});

test("contract from a file: the alerts of a snapshot and the forms command, or a hint without one", () => {
  const d = mkdtempSync(join(tmpdir(), "contract-")), file = join(d, "contract.json"), snap = join(d, "snap");
  try {
    expect(readContract(file)).toBeUndefined();
    expect(formsCmd([], "2026-02-02", false, "2026-12-08", file)).toBe(`no ${file}: see docs/contract.md`);
    expect(snapshotInvoiceAlerts(snap, "2026-05-08", "2026-03", file)).toEqual([]);
    writeFileSync(file, JSON.stringify(c));
    expect(readContract(file)).toEqual(c);
    expect(snapshotInvoiceAlerts(snap, "2026-05-08", "2026-03", file)).toEqual([]); // no invoices-full.json yet
    mkdirSync(snap), writeFileSync(join(snap, "invoices-full.json"), JSON.stringify([inv("1/3/2026", "2026-03-31", 10000)]));
    expect(snapshotInvoiceAlerts(snap, "2026-05-08", "2026-03", file)).toEqual([expect.stringContaining("INVOICE 2026-04: no invoice yet")]);
    expect(formsCmd([], "2026-02-02", false, "2026-12-08", file)).toStartWith("2027 at the contract's rates");
    expect(formsCmd(["2026", "1000"], "2026-02-02", true, "2026-12-08", file)).toContain("costs 1");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
