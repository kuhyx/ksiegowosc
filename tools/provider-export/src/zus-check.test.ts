import { expect, test } from "bun:test";
import { zusFormsCheck } from "./zus-check";

const s = { firmStart: "2026-06-08", sickness: false };
const relief = { accounting_settings: { zus: { value: "zus_launch_relief" } } };
const pref = { accounting_settings: { zus: { value: "preferential" } } };

test("before the ZUA deadline (2027-01-08) there is nothing to check", () => {
  expect(zusFormsCheck(relief, [], s, "2027-01-08")).toEqual([]);
});

test("after it: the provider's January social ZUS must be 433.47 zł and the scheme no longer Ulga na start", () => {
  const ok = zusFormsCheck(pref, [{ period: "2027-01-01", social_amount_price: 43347 }], s, "2027-01-09");
  expect(ok.map((c) => c.ok)).toEqual([true]);
  const stale = zusFormsCheck(relief, [{ period: "2027-01-01", social_amount_price: 0 }], s, "2027-01-09");
  expect(stale.map((c) => c.ok)).toEqual([false, false]);
  expect(stale[0]!.text).toContain("we count 433.47 zł");
  expect(stale[1]!.text).toContain("Ulga na start");
  expect(zusFormsCheck(pref, [], s, "2027-02-01")[0]!.text).toContain("no ZUS for 2027-01");
});
