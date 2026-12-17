import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { gr } from "@ksiegowosc/domain";
import type { BankOp } from "@ksiegowosc/bank/mbank";
import { balanceOf, balanceRoute, readOps } from "./balance-route";

const op = (id: string, date: string, balance?: number): BankOp =>
  ({ id, date, kind: "PRZELEW", title: id, party: "", account: "", amount: gr(100), currency: "PLN", ...(balance === undefined ? {} : { balance: gr(balance) }) });

test("balanceOf: the newest operation with a balance; on a tie the later one; none gives null", () => {
  const ops = [op("a", "2026-11-03", 500_000), op("b", "2026-11-20", 700_000), op("c", "2026-11-20", 650_000), op("d", "2026-11-28")];
  expect(balanceOf(ops)).toEqual({ balance: gr(650_000), date: "2026-11-20", currency: "PLN", ops: 4 });
  expect(balanceOf([op("x", "2026-12-01")])).toEqual({ balance: null, date: null, currency: null, ops: 1 });
  expect(balanceOf([])).toEqual({ balance: null, date: null, currency: null, ops: 0 });
});

test("readOps: ops.json as saved by `ksiegowosc bank`; missing, broken or not a list gives none", () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-bal-"));
  expect(readOps(dir)).toEqual([]);
  writeFileSync(join(dir, "ops.json"), "{oops");
  expect(readOps(dir)).toEqual([]);
  writeFileSync(join(dir, "ops.json"), "{}");
  expect(readOps(dir)).toEqual([]);
  writeFileSync(join(dir, "ops.json"), "null");
  expect(readOps(dir)).toEqual([]);
  writeFileSync(join(dir, "ops.json"), JSON.stringify({ account: "x", ops: "no" }));
  expect(readOps(dir)).toEqual([]);
  writeFileSync(join(dir, "ops.json"), JSON.stringify([op("a", "2026-11-03", 123_456)]));
  expect(readOps(dir).length).toBe(1);
  // The shape the bank tool writes (io.ts save(STORE, { account, ops })): the app showed no balance before this.
  writeFileSync(join(dir, "ops.json"), JSON.stringify({ account: "PL00", ops: [op("a", "2026-11-03", 1), op("b", "2026-11-04", 2)] }));
  expect(readOps(dir).length).toBe(2);
});

test("GET /api/balance: from the bank folder, or nothing when the server has none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-bal-"));
  writeFileSync(join(dir, "ops.json"), JSON.stringify([op("a", "2026-11-03", 123_456)]));
  const app = new Hono();
  balanceRoute(app, dir);
  expect(await (await app.request("/api/balance")).json()).toEqual({ balance: 123_456, date: "2026-11-03", currency: "PLN", ops: 1 });
  const none = new Hono();
  balanceRoute(none, undefined);
  expect(await (await none.request("/api/balance")).json()).toEqual({ balance: null, date: null, currency: null, ops: 0 });
});
