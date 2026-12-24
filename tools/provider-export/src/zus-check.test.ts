import { expect, test } from "bun:test";
import { zusFormsCheck } from "./zus-check";

const s = { firmStart: "2026-02-02", sickness: false };
const relief = { taxSetup: { zus: { value: "startRelief" } } };
const pref = { taxSetup: { zus: { value: "preferential" } } };

test("before the ZUA deadline (2026-09-08) there is nothing to check", () => {
  expect(zusFormsCheck(relief, [], s, "2026-09-08")).toEqual([]);
});

test("after it: the provider's September social ZUS must be 420.86 zł and the scheme no longer Ulga na start", () => {
  const ok = zusFormsCheck(pref, [{ period: "2026-09-01", socialSum: 42086 }], s, "2026-09-09");
  expect(ok.map((c) => c.ok)).toEqual([true]);
  const stale = zusFormsCheck(relief, [{ period: "2026-09-01", socialSum: 0 }], s, "2026-09-09");
  expect(stale.map((c) => c.ok)).toEqual([false, false]);
  expect(stale[0]!.text).toContain("we count 420.86 zł");
  expect(stale[1]!.text).toContain("Ulga na start");
  expect(zusFormsCheck(pref, [], s, "2026-10-01")[0]!.text).toContain("no ZUS for 2026-09");
});
