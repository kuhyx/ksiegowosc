// The link renewed from the phone, against the fake Enable Banking in a temp home.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { relinkFinish, relinkStart, relinkState } from "./relink";
import { ACC1, ACC2, APP, PEM, T0, bankFetch, fakeIo, tx } from "./fake-io";

const CONF = ".config/ksiegowosc/enablebanking.json", SESSION = ".config/ksiegowosc/enablebanking-session.json";
const PENDING = ".local/share/ksiegowosc/bank/eb-pending.json", NOTE = ".local/share/ksiegowosc/bank/note.txt";
const STORE = ".local/share/ksiegowosc/bank/ops.json";
const setup = (b: Parameters<typeof bankFetch>[0] = {}) => {
  const bank = bankFetch(b), x = fakeIo({ fetch: bank.f });
  x.put(".config/ksiegowosc/tax.json", { firmStart: "2026-02-02" });
  return { ...x, calls: bank.calls };
};
const linked = (x: ReturnType<typeof setup>, cfg: object = {}) => {
  x.put(CONF, { appId: APP, redirectUrl: "https://x/cb", psuType: "personal", iban: ACC1, ...cfg });
  x.put(".config/ksiegowosc/enablebanking.pem", PEM);
};
const day = 86_400_000, iso = (ms: number) => new Date(ms).toISOString();

test("state: nothing set up; set up but not ready; ready and linked; ended with a note", () => {
  const x = setup();
  expect(relinkState(x.io)).toEqual({ bank: null, linked: false, until: null, daysLeft: null, note: null, ready: false });
  // Set up, never linked, and the phone cannot link it (a bank can refuse): no bank line on the phone.
  x.put(CONF, { appId: APP, redirectUrl: "r", aspsp: "ExampleBank" });
  expect(relinkState(x.io)).toMatchObject({ bank: null, ready: false });
  // Linked in the panel but not yet once on the PC (no account, no user type): still not ready.
  linked(x, { aspsp: "ExampleBank", cpLinked: ["mBank", "ExampleBank"], psuType: undefined });
  expect(relinkState(x.io).ready).toBe(false);
  linked(x);
  x.put(SESSION, { sessionId: "s", validUntil: iso(T0 + 20 * day + 1000), aspsp: "mBank", psuType: "personal", accounts: [] });
  expect(relinkState(x.io)).toEqual({ bank: "mBank", linked: true, until: iso(T0 + 20 * day).slice(0, 10), daysLeft: 20, note: null, ready: true });
  x.put(SESSION, { sessionId: "s", validUntil: iso(T0 + 20 * day), ended: "2026-12-01T00:00:00Z", aspsp: "mBank", psuType: "personal", accounts: [] });
  x.put(NOTE, "bank: mBank ended the link early\n");
  expect(relinkState(x.io)).toMatchObject({ linked: false, until: "2026-12-01", note: "bank: mBank ended the link early" });
  x.put(SESSION, { sessionId: "s", validUntil: iso(T0 - 2 * day), aspsp: "mBank", psuType: "personal", accounts: [] });
  x.put(NOTE, "\n");
  expect(relinkState(x.io)).toMatchObject({ linked: false, daysLeft: -2, note: null });
  x.done();
});

test("start: refused when not ready; else the login address, a pending mark for the phone, the long history only without API lines", async () => {
  const x = setup();
  await expect(relinkStart(x.io)).rejects.toThrow("once on the PC first");
  expect(x.calls).toEqual([]);
  linked(x);
  expect(await relinkStart(x.io)).toEqual({ bank: "mBank", url: "https://bank.example/login" });
  const p = x.get(PENDING);
  expect(p).toMatchObject({ by: "phone", until: T0 + 15 * 60_000 });
  expect(p.state).toMatch(/^[0-9a-f]{32}$/);
  expect(x.calls).toEqual(["GET https://api.enablebanking.com/aspsps?country=PL", "POST https://api.enablebanking.com/auth"]);
  x.put(STORE, { account: ACC1, ops: [{ id: "eb-1", date: "2026-11-01" }] });
  const y = setup({ aspsps: [{ name: "mBank", maximum_consent_validity: 30 * day / 1000, psu_types: ["personal"] }] });
  linked(y);
  y.put(STORE, { account: ACC1, ops: [{ id: "eb-1", date: "2026-11-01" }] });
  let body: any;
  const f = y.io.fetch;
  y.io.fetch = (async (u: string, i: RequestInit = {}) => (u.endsWith("/auth") && (body = JSON.parse(String(i.body))), f(u, i))) as never;
  await relinkStart(y.io);
  expect(body.access).toEqual({ valid_until: iso(T0 + 30 * day), transactions_extended_history: false });
  x.done(), y.done();
});

test("finish: nothing set up says so", async () => {
  const x = setup();
  expect(await relinkFinish(x.io, "c1")).toEqual({ ok: false, msg: "bank: no link is set up; run: ksiegowosc bank link" });
  expect(x.calls).toEqual([]);
  x.done();
});

test("finish: the same account gets the new session, the note goes, the new lines come", async () => {
  const x = setup({ tx: [[tx("a", "2026-12-01", 100, 500)]] });
  linked(x);
  x.put(NOTE, "bank: the link to mBank ended\n");
  expect(await relinkFinish(x.io, "c1")).toEqual({ ok: true, msg: "mBank linked until 2027-06-01" });
  expect(x.get(SESSION)).toMatchObject({ sessionId: "sess-1" });
  expect(existsSync(join(x.home, NOTE))).toBe(false);
  expect(x.get(STORE).ops).toHaveLength(1);
  x.done();
});

test("finish: a failed first read still keeps the link", async () => {
  const x = setup({ tx: [{ status: 500 }, { status: 500 }] });
  linked(x);
  expect((await relinkFinish(x.io, "c1")).ok).toBe(true);
  expect(x.out.join("\n")).toContain("linked, but the first read failed");
  x.done();
});

test("finish: another account, or a refused code, leaves a note for the PC and no session", async () => {
  const x = setup({ accounts: [{ uid: "u2", account_id: { iban: ACC2 } }] });
  linked(x);
  expect(await relinkFinish(x.io, "c1")).toEqual({ ok: false, msg: "bank: the mBank login gave another account; run: ksiegowosc bank link" });
  expect(existsSync(join(x.home, SESSION))).toBe(false);
  expect(x.get(CONF).iban).toBe(ACC1);
  const y = setup();
  linked(y, { aspsp: "ExampleBank" });
  y.io.fetch = (async () => Response.json({ error: "WRONG_CODE" }, { status: 400 })) as never;
  const r = await relinkFinish(y.io, "c1");
  expect(r.ok).toBe(false);
  expect(r.msg).toMatch(/^bank: the ExampleBank link failed \(Enable Banking POST \/sessions: 400 .*WRONG_CODE.*\); run: ksiegowosc bank link$/);
  expect(existsSync(join(y.home, NOTE))).toBe(true);
  x.done(), y.done();
});
