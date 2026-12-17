import { expect, test } from "bun:test";
import { gr, type Obligation } from "@ksiegowosc/domain";
import { monthCheck } from "./check";

const row = (kind: Obligation["kind"], period: string, zl: number): Obligation =>
  ({ date: `${period}-20`, kind, period, what: "", amount: gr(zl * 100) });
const ROWS = [row("ZUS", "2026-10", 800), row("ZUS", "2026-11", 1900), row("PIT-5", "2026-10", 1170), row("PIT-5", "2026-11", 1170)];

test("last month by default: its alerts and the checklist, not yet confirmed", () => {
  const r = monthCheck(ROWS, "2026-12-08", {});
  expect(r.text).toContain("month 2026-11");
  expect(r.text).toContain("ZUS 2026-11: 800.00 → 1900.00 zł (+138%)");
  expect(r.text).not.toContain("PIT-5 2026-11");
  expect(r.text).toContain("run `cli.ts check 2026-11 ok`");
});

test("ok records the day; a running month is refused", () => {
  expect(monthCheck(ROWS, "2026-12-08", {}, "2026-11", true).confirmed).toEqual({ "2026-11": "2026-12-08" });
  expect(monthCheck(ROWS, "2026-12-08", { "2026-10": "2026-11-10" }, "2026-10").text).toContain("alerts: none");
  expect(() => monthCheck(ROWS, "2026-12-08", {}, "2026-12")).toThrow(/not ended/);
});
