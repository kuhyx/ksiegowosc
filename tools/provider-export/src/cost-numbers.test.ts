import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { costNumbers, saveCostNumbers } from "./cost-numbers";

const token = `20261201-EC-0123456789-0123456789-01|nip-1111111111|${"a".repeat(64)}`;
const row = (nip: string, invoiceNumber: string, ksefNumber: string) => ({ seller: { nip }, invoiceNumber, ksefNumber }) as never;

test("the numbers of the costs come from KSeF, in spans it takes, and only the seller's own match", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cost-numbers-")), log: string[] = [], spans: string[] = [];
  await saveCostNumbers(dir, token, () => "2026-07-01", new Date("2026-12-01T00:00:00Z"), (m) => log.push(m), async (nip, _t, from, to) => {
    spans.push(`${nip} ${from.slice(0, 10)} ${to.slice(0, 10)}`);
    return spans.length === 1 ? [row("2222222222", "F/1", "2222222222-20260801-A"), row("3333333333", "F/2", "3333333333-20260801-B")] : [];
  });
  expect(spans).toEqual(["1111111111 2026-07-01 2026-09-28", "1111111111 2026-09-28 2026-12-01"]);
  expect(log).toEqual(["KSeF cost numbers: 2"]);
  expect(costNumbers(dir, [{ number: "F/1", vendorTaxNo: "PL 222-222-22-22" }, { number: "F/2", vendorTaxNo: "4444444444" }, { number: "F/3" }]))
    .toEqual({ "F/1": "2222222222-20260801-A" });
});

test("no key, or KSeF down: no file, a word in the log, no stop", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cost-numbers-")), log: string[] = [], now = new Date("2026-12-01T00:00:00Z");
  await saveCostNumbers(dir, null, () => "2026-07-01", now, (m) => log.push(m));
  await saveCostNumbers(dir, token, () => "2026-07-01", now, (m) => log.push(m), async () => { throw new Error("down"); });
  expect(log).toEqual(["KSeF cost numbers: skipped (no read key)", "KSeF cost numbers: skipped (down)"]);
  expect(costNumbers(dir, [{ number: "F/1" }])).toEqual({});
});
