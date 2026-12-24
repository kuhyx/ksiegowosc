import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAccountant } from "./accountant";
import type { Gmail } from "./ade-mail";
import { findSent, refreshSent } from "./sent-mail";

// gmail_mcp.py's search, newest first: the spis's own mail, then the reply.
const SENT = `2 Thu, 31 Dec 2026 10:00:00 +0100
  from Jan <jan@example.com>
  to Biuro <ksiegowa@example.com>
  Re: Koniec roku 2026: spis z natury (Jan, NIP 1)  (thread 1)
1000000000000000001  Tue, 15 Dec 2026 10:00:00 +0100
  from Jan <jan@example.com>
  to Biuro <ksiegowa@example.com>
  Re: Koniec roku 2026 (Jan, NIP 1)  (thread 2)
`.replace(/^2 /, "2  ");

test("the reply in Gmail's Sent: its day, not the spis's mail; none found", async () => {
  const asked: string[][] = [];
  const gmail: Gmail = async (a) => (asked.push(a), SENT);
  expect(await findSent(gmail, "ksiegowa@example.com", 2026)).toBe("2026-12-15");
  expect(asked).toEqual([["search", 'in:sent to:ksiegowa@example.com subject:"Koniec roku 2026"', "-n", "10"]]);
  expect(await findSent(async () => "", "ksiegowa@example.com", 2026)).toBeUndefined();
});

test("refreshSent keeps the day in accountant.json, once; not with no address, within the hour, while asking, or on an error", async () => {
  const config = mkdtempSync(join(tmpdir(), "sent-"));
  let calls = 0;
  const gmail: Gmail = async () => (calls++, SENT);
  await refreshSent(config, 2026, gmail, 1); // no address yet
  expect(calls).toBe(0);
  writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: "ksiegowa@example.com", mailed: {}, spis: {} }));
  const fails: Gmail = async () => (calls++, Promise.reject(new Error("no password")));
  await refreshSent(config, 2026, fails, 10 * 3_600_000);
  expect([calls, readAccountant(config).sent]).toEqual([1, undefined]);
  await refreshSent(config, 2026, gmail, 10 * 3_600_000 + 5); // within the hour
  expect(calls).toBe(1);
  const t = 20 * 3_600_000, first = refreshSent(config, 2026, gmail, t);
  await refreshSent(config, 2026, gmail, t + 2 * 3_600_000); // the first still asks
  await first;
  expect([calls, readAccountant(config).sent]).toEqual([2, { 2026: "2026-12-15" }]);
  await refreshSent(config, 2026, gmail, t + 9 * 3_600_000); // known: no more asks
  expect(calls).toBe(2);
});
