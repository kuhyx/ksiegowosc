import { expect, test } from "bun:test";
import { nextInvoiceNumber, numberingProblems } from "./numbering";

const EXISTING = ["1/09/2027", "1/08/2027", "2/07/2027", "1/07/2027"];

test("the next number goes on from the count for the month of issue", () => {
  expect(nextInvoiceNumber(EXISTING, "2027-12-31")).toBe("1/12/2027");
  expect(nextInvoiceNumber(EXISTING, "2027-07-28")).toBe("3/07/2027");
  expect(nextInvoiceNumber([...EXISTING, "1/12/2027"], "2027-12-31")).toBe("2/12/2027");
  expect(nextInvoiceNumber([], "2027-01-31")).toBe("1/01/2027");
  expect(() => nextInvoiceNumber(["FV-1"], "2027-01-31")).toThrow(/form/);
});

test("finds gaps and repeats", () => {
  expect(numberingProblems(EXISTING)).toEqual([]);
  expect(numberingProblems(["1/01/2026", "3/01/2026", "1/02/2026", "1/02/2026", "2/03/2026"]))
    .toEqual(["2026-01: gap before number 3", "2026-02: number 1 is used twice", "2026-03: gap before number 2"]);
});
