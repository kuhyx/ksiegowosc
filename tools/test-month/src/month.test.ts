/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, test } from "bun:test";
import { latestSnapshot, readJson } from "@ksiegowosc/provider-export/snapshot";
import { purchaseFromProvider, saleFromProvider } from "@ksiegowosc/provider-export/to-domain";
import { buildFa3 } from "@ksiegowosc/xml";
import { buildJpkV7m } from "@ksiegowosc/xml/jpk";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Faker, leakCount, realValues } from "./fake";
import { formatChecks, providerChecks, monthsFrom, sameShape, salesOf, vatOf } from "./month";

test("monthsFrom lists each month, both ends included", () => {
  expect(monthsFrom("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
});

test("formatChecks: ok or DIFF, against the provider unless the check names another side", () => {
  expect(formatChecks([{ what: "a", ours: "1", theirs: "1", ok: true }, { what: "b", ours: "1", theirs: "2", ok: false, vs: "KSeF" }]))
    .toBe("ok   a: ours 1, provider 1\nDIFF b: ours 1, KSeF 2");
});
