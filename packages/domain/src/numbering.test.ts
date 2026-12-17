import { expect, test } from "bun:test";
import { nextInvoiceNumber, numberingProblems } from "./numbering";

const PROVIDER = ["1/11/2026", "1/10/2026", "1/09/2026", "1/08/2026", "2/07/2026", "1/07/2026"];

test("the next number goes on from the provider's count for the month of issue", () => {
  expect(nextInvoiceNumber(PROVIDER, "2026-12-31")).toBe("1/12/2026");
  expect(nextInvoiceNumber(PROVIDER, "2026-07-31")).toBe("3/07/2026");
  expect(nextInvoiceNumber([...PROVIDER, "1/12/2026"], "2026-12-31")).toBe("2/12/2026");
  expect(nextInvoiceNumber([], "2027-01-31")).toBe("1/01/2027");
  expect(() => nextInvoiceNumber(["FV-1"], "2027-01-31")).toThrow(/form/);
});

test("finds gaps and repeats", () => {
  expect(numberingProblems(PROVIDER)).toEqual([]);
  expect(numberingProblems(["1/07/2026", "3/07/2026", "1/08/2026", "1/08/2026", "2/09/2026"]))
    .toEqual(["2026-07: gap before number 3", "2026-08: number 1 is used twice", "2026-09: gap before number 2"]);
});
