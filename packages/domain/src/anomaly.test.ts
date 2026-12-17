import { expect, test } from "bun:test";
import type { Obligation } from "./calendar";
import { anomalies } from "./anomaly";
import { gr } from "./money";

const row = (kind: Obligation["kind"], period: string, zl: number): Obligation =>
  ({ date: `${period}-20`, kind, period, what: "", amount: gr(zl * 100) });

test("a steady month gives no alert; a jump over 30% and over 100 zł does", () => {
  const rows = [row("PIT-5", "2026-10", 1170), row("PIT-5", "2026-11", 1200), row("ZUS", "2026-12", 800), row("ZUS", "2027-01", 1900)];
  const a = anomalies(rows);
  expect(a.map((x) => [x.kind, x.period, x.pct])).toEqual([["ZUS", "2027-01", 138]]);
  expect(a[0]!.text).toBe("ZUS 2027-01: 800.00 → 1900.00 zł (+138%)");
});

test("a drop counts; a small move in zł does not; a start from 0 is new", () => {
  const rows = [row("JPK_V7M", "2026-07", 400), row("JPK_V7M", "2026-08", 0), row("JPK_V7M", "2026-09", 2000),
    row("PIT-5", "2026-07", 100), row("PIT-5", "2026-08", 190)];
  expect(anomalies(rows).map((x) => x.text)).toEqual([
    "JPK_V7M 2026-08: 400.00 → 0.00 zł (-100%)",
    "JPK_V7M 2026-09: 0.00 → 2000.00 zł (new)",
  ]);
});

test("no month before, no sum, or no period: skipped", () => {
  expect(anomalies([row("PIT-5", "2026-06", 5000), { date: "2026-12-20", kind: "PIT-5", what: "" }])).toEqual([]);
});
