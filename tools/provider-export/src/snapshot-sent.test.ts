// A month's JPK you sent yourself counts as sent, though the provider never hears of it. Made-up rows only.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSentJpk } from "./snapshot";

test("withSentJpk: the months you answered the accountant for are sent; the others stay as the provider has them", () => {
  const file = join(mkdtempSync(join(tmpdir(), "sent-jpk-")), "jpk-mail.json");
  const saf = [{ period: "2026-12-01", sentState: null }, { period: "2026-11-01", sentState: null }, { period: "2026-10-01", sentState: "sent" }];
  expect(withSentJpk(saf, file)).toEqual(saf); // nothing found yet
  writeFileSync(file, JSON.stringify({ "2026-12": { id: "8" }, "2026-11": { id: "7", answered: "2026-12-04" } }));
  expect(withSentJpk(saf, file).map((r) => r.sentState)).toEqual([null, "sent", "sent"]);
});
