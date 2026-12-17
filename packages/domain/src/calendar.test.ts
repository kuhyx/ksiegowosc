import { expect, test } from "bun:test";
import { monthlyObligations, schemeChanges, yearObligations } from "./calendar";
import { gr } from "./money";
import { pit5Months } from "./pit";
import { vatMonth } from "./vat";
import { zusMonths } from "./zus";

test("ZUS forms: by 2027-01-08 for preferential, by 2029-01-08 for full", () => {
  const r = schemeChanges("2026-06-08", "2026-06", "2029-03");
  expect(r.map((o) => [o.date, o.period])).toEqual([["2027-01-08", "2027-01"], ["2029-01-08", "2029-01"]]);
  expect(r[0]!.what).toContain("05 70");
});

test("year 2026: PIT-11 by 2027-03-01 (28 Feb is a Sunday), PIT-36 by 2027-04-30, DRA by 2027-05-20", () => {
  expect(yearObligations(2026, "the zlecenie firm").map((o) => [o.kind, o.date])).toEqual([
    ["tax-form", "2027-02-22"], ["PIT-11", "2027-03-01"], ["PIT-36", "2027-04-30"], ["ZUS-health-year", "2027-05-20"],
  ]);
  expect(yearObligations(2027).map((o) => o.kind)).toEqual(["tax-form", "PIT-36", "ZUS-health-year"]);
});

test("monthly dues carry amounts and sort by date", () => {
  const k = [{ period: "2026-11", income: gr(1_000_000), costs: gr(25000) }, { period: "2026-12", income: gr(1_000_000), costs: gr(25000) }];
  const r = monthlyObligations({ pit: pit5Months(k, false), zus: zusMonths(k, { firmStart: "2026-06-08", sickness: false }) });
  expect(r.map((o) => [o.date, o.kind, o.amount])).toEqual([
    ["2026-12-21", "PIT-5", gr(117000)],
    ["2026-12-21", "ZUS", gr(43254)], // first month in this list: the floor
    ["2027-01-20", "PIT-5", gr(117000)],
    ["2027-01-20", "ZUS", gr(87750)],
  ]);
  expect(r[2]!.what).toContain("PIT-36");
});

test("a VAT month becomes a JPK_V7M due with the VAT to pay", () => {
  const m = vatMonth("2026-11", [], []);
  const r = monthlyObligations({ vat: [m] });
  expect(r).toEqual([{ date: m.due, kind: "JPK_V7M", period: "2026-11", what: "send JPK_V7M for 2026-11, pay VAT", amount: m.decl.P_51 }]);
});
