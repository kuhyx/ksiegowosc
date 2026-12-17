import { expect, test } from "bun:test";
import { formOf, formsFromProvider, mergeForms } from "./snapshot";

const acc = (hist: unknown[]) => ({ accounting_settings: { pit_history: hist } });

test("the form comes from the provider's history and carries to the next years", () => {
  const r = formsFromProvider(acc([
    { value: "lump_sum", label: "ryczałt od przychodów ewidencjonowanych", start_on: "2027-01-01", finish_on: null },
    { value: "regular", label: "na zasadach ogólnych", start_on: "2026-06-01", finish_on: "2026-12-31" },
  ]));
  expect(r).toEqual({ form: { 2026: "skala", 2027: "ryczalt12" }, warnings: [] });
  expect([formOf(r, 2025), formOf(r, 2026), formOf(r, 2028)]).toEqual(["skala", "skala", "ryczalt12"]);
  expect(formsFromProvider(acc([{ value: "x", label: "y", start_on: "2027-01-01" }])).warnings[0]).toMatch(/do not know/);
});

test("tax.json sets the form on top of the provider, and a gap between the two warns", () => {
  expect(mergeForms({ 2026: "skala" }, {})).toEqual({ form: { 2026: "skala" }, warnings: [] });
  const m = mergeForms({ 2026: "skala" }, { 2027: "ryczalt12" });
  expect(formOf(m, 2027)).toBe("ryczalt12");
  expect(m.warnings).toEqual([expect.stringMatching(/^tax form 2027: the provider runs skala, tax.json says ryczalt12/)]);
});
