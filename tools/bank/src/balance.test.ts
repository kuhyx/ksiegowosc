// The balances `bank fetch` reads beside the lines: a fake Enable Banking, a temp home, made-up sums.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fetchCmd, unlinkCmd } from "./eb-fetch";
import { ACC1, ACC2, T0 } from "./fake-io";
import { B, C, STORE, app, iso, line, linked, setup } from "./fake-side";
import { REVOLUT, sideFetch } from "./side";

const RB = `${B}revolut-balance.json`, MB = `${B}main-balance.json`;
const bal = (type: string, amount: string, currency?: string) => ({ balance_type: type, balance_amount: { amount, currency } });

test("a side link: every pocket's balance in its own currency, the booked one of now first", async () => {
  const x = setup({ balances: { u1: [bal("ITAV", "7.00", "PLN"), bal("CLBD", "5.00", "PLN"), bal("ITBD", "12.34", "PLN")], u2: [bal("OTHR", "-3.5")] } });
  linked(x);
  expect(await sideFetch(x.io, REVOLUT, true)).toBe(true);
  expect(x.get(RB)).toEqual({ bank: "Revolut", accounts: [
    { iban: `PL${ACC1}`, currency: "PLN", amount: 1234, at: iso(T0) }, { iban: ACC2, currency: "EUR", amount: -350, at: iso(T0) }] });
  x.done();
});

test("no answer for one account: its last balance stays with its day, the lines are read all the same", async () => {
  const x = setup({ tx: [[line("a", "2026-12-01", 10)]], balances: { u1: { status: 429 }, u2: [] } });
  linked(x);
  const old = { iban: `PL${ACC1}`, currency: "PLN", amount: 900, at: "2026-11-01T00:00:00.000Z" };
  x.put(RB, { bank: "Revolut", accounts: [old, { ...old, iban: "gone" }] });
  expect(await sideFetch(x.io, REVOLUT, true)).toBe(true);
  expect(x.get(RB).accounts).toEqual([old]);
  expect(x.get(STORE).ops).toHaveLength(1);
  expect(x.out.join("\n")).toContain(`Revolut: no balance now for ••${ACC1.slice(-4)} PLN: `);
  expect(x.out.join("\n")).toContain("no balance in the answer");
  x.done();
});

test("the main link: all its accounts, not only the one whose lines are kept; unlinked, they are gone", async () => {
  const x = setup({ balances: { m2: [bal("CLBD", "20.00")] } });
  app(x);
  x.put(`${C}enablebanking-session.json`, { sessionId: "s", validUntil: iso(T0 + 100 * 86_400_000), aspsp: "mBank", psuType: "personal",
    accounts: [{ uid: "m1", iban: ACC1, currency: "PLN" }, { uid: "m2", iban: ACC2 }] });
  x.put(`${B}ops.json`, { account: ACC1, ops: [{ id: "eb-1", date: "2026-12-01", amount: 1 }] });
  expect(await fetchCmd(x.io, true)).toBe(true);
  expect(x.get(MB)).toEqual({ bank: "mBank", accounts: [
    { iban: ACC1, currency: "PLN", amount: 10_000, at: iso(T0) }, { iban: ACC2, currency: "PLN", amount: 2000, at: iso(T0) }] });
  expect(x.calls.filter((c) => /POST|DELETE/.test(c))).toEqual([]);
  await unlinkCmd(x.io);
  expect(existsSync(join(x.home, MB))).toBe(false);
  x.done();
});
