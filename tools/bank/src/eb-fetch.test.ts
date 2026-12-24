// `bank fetch` and `bank unlink` against a fake Enable Banking in a temp home: no network, no real key, no real home.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchCmd, psuHeaders, unlinkCmd } from "./eb-fetch";
import { ACC1, ACC2, APP, PEM, T0, bankFetch, fakeIo, tx } from "./fake-io";

const CONF = ".config/ksiegowosc/enablebanking.json", SESSION = ".config/ksiegowosc/enablebanking-session.json";
const STORE = ".local/share/ksiegowosc/bank/ops.json", NOTE = ".local/share/ksiegowosc/bank/note.txt";
const session = (o: object = {}) => ({ sessionId: "s1", validUntil: "2027-06-01T00:00:00Z", aspsp: "mBank", psuType: "personal",
  accounts: [{ uid: "u0", iban: ACC2 }, { uid: "u1", iban: ACC1 }], ...o });
const setup = (b: Parameters<typeof bankFetch>[0] = {}, s: object = {}, tty = false) => {
  const bank = bankFetch(b), x = fakeIo({ fetch: bank.f, stdinTTY: tty });
  x.put(".config/ksiegowosc/tax.json", { firmStart: "2026-02-02" });
  x.put(CONF, { appId: APP, redirectUrl: "https://x/cb", iban: ACC1 });
  x.put(".config/ksiegowosc/enablebanking.pem", PEM);
  x.put(SESSION, session(s));
  return { ...x, calls: bank.calls, note: () => readFileSync(join(x.home, NOTE), "utf8") };
};

test("psu headers: your IP when ipify answers with one; none when it fails or sends junk", async () => {
  const x = fakeIo();
  expect(await psuHeaders(x.io)).toEqual({ "Psu-User-Agent": "Mozilla/5.0 (X11; Linux x86_64) ksiegowosc", "Psu-Accept": "application/json" });
  x.io.fetch = bankFetch({ ip: "<html>" }).f;
  expect(Object.keys(await psuHeaders(x.io))).not.toContain("Psu-Ip-Address");
  x.io.fetch = bankFetch().f;
  expect((await psuHeaders(x.io))["Psu-Ip-Address"]).toBe("10.0.0.1");
  x.done();
});

test("no link: false, and a hint unless quiet", async () => {
  const x = fakeIo();
  expect(await fetchCmd(x.io, true)).toBe(false);
  expect(x.out).toEqual([]);
  expect(await fetchCmd(x.io)).toBe(false);
  expect(x.out[0]).toContain("no bank link yet");
  x.done();
});

test("new lines: from a week before the last API line, the CSV twin skipped, PSU headers at the terminal", async () => {
  const x = setup({ tx: [[tx("a", "2026-12-01", -50, 950), tx("b", "2026-12-05", 200, 1150), { ...tx("p", "2026-12-06", 1), status: "PDNG" }]] }, {}, true);
  x.put(NOTE, "old");
  x.put(STORE, { account: ACC1, ops: [{ id: "csv1", date: "2026-11-30", amount: -5000, balance: 95000 }, { id: "eb-x", date: "2026-11-20", amount: 1 }] });
  expect(await fetchCmd(x.io)).toBe(true);
  expect(x.calls[0]).toBe("GET https://api.ipify.org");
  expect(x.calls[1]).toContain("/accounts/u1/transactions?date_from=2026-11-13");
  expect(x.get(STORE).ops.map((o: { id: string }) => o.id.slice(0, 3))).toEqual(["eb-", "csv", "eb-"]);
  expect(x.out.at(-1)).toMatch(/mBank \*+5387: 2 booked lines from 2026-11-13, 1 new; 3 in /);
  expect(existsSync(join(x.home, NOTE))).toBe(false);
  x.done();
});

test("the bank refuses the long history: the last 89 days; a link near its end leaves a note", async () => {
  const x = setup({ tx: [{ status: 400 }, []] }, { validUntil: "2026-12-19T00:00:00Z" });
  expect(await fetchCmd(x.io, true)).toBe(true);
  expect(x.calls[0]).toContain("date_from=2026-02-02");
  expect(x.calls[1]).toContain("date_from=2026-09-11");
  expect(x.out[0]).toContain("refused history from 2026-02-02");
  expect(x.note()).toBe("bank: the link to mBank ends in 9 days; run: ksiegowosc bank link\n");
  x.done();
});

test("the link ended (by date, by the bank, early) or the reads ran out: a note or a message, false", async () => {
  const a = setup({}, { validUntil: "2026-12-01T00:00:00Z" });
  expect(await fetchCmd(a.io, true)).toBe(false);
  expect(a.note()).toContain("the link to mBank ended on 2026-12-01; run: ksiegowosc bank link (a 2 minute login at mBank)");
  a.done();
  const b = setup({ tx: [{ status: 401, error: "REVOKED_SESSION" }] });
  expect(await fetchCmd(b.io, true)).toBe(false);
  expect(b.note()).toContain("mBank ended the link early (REVOKED_SESSION)");
  expect(b.get(SESSION).ended).toBe(new Date(T0).toISOString());
  expect(await fetchCmd(b.io, true)).toBe(false);
  expect(b.note()).toContain(`ended on ${new Date(T0).toISOString().slice(0, 10)}`);
  b.done();
  const c = setup({ tx: [{ status: 429 }] });
  expect(await fetchCmd(c.io, true)).toBe(false);
  expect(c.out[0]).toContain("allows only a few reads a day");
  c.done();
});

test("other errors stop it: a failure after the last line, lines of another account", async () => {
  const x = setup({ tx: [{ status: 500 }] });
  x.put(STORE, { account: ACC1, ops: [{ id: "eb-x", date: "2026-11-20", amount: 1 }] });
  await expect(fetchCmd(x.io, true)).rejects.toThrow(/500/);
  x.put(STORE, { account: ACC2, ops: [] });
  await expect(fetchCmd(x.io, true)).rejects.toThrow(/the link is for \*+5387, the stored lines for \*+0000/);
  x.done();
});

test("unlink: ends the session, moves the lines aside, forgets the bank, keeps the key; nothing linked says so", async () => {
  const x = setup();
  x.put(CONF, { appId: APP, redirectUrl: "https://x/cb", aspsp: "ExampleBank", iban: ACC1, cpLinked: ["mBank"] });
  x.put(STORE, { account: ACC1, ops: [] });
  x.put(NOTE, "n");
  await unlinkCmd(x.io, "mBank");
  expect(x.calls).toEqual(["DELETE https://api.enablebanking.com/sessions/s1"]);
  expect(x.get(CONF)).toEqual({ appId: APP, redirectUrl: "https://x/cb", cpLinked: ["mBank"], aspsp: "mBank" });
  expect(existsSync(join(x.home, SESSION)) || existsSync(join(x.home, STORE)) || existsSync(join(x.home, NOTE))).toBe(false);
  expect(existsSync(join(x.home, ".local/share/ksiegowosc/bank/ops-5387-2026-12-09.json"))).toBe(true);
  expect(x.out.at(-1)).toBe("ExampleBank unlinked; the key and the app stay; next: ksiegowosc bank link (mBank)");
  await unlinkCmd(x.io);
  expect(x.out.at(-1)).toBe("mBank unlinked; the key and the app stay");
  x.done();
  const y = fakeIo();
  await unlinkCmd(y.io);
  expect(y.out).toEqual(["no bank link"]);
  y.put(CONF, { appId: APP, redirectUrl: "https://x/cb" });
  y.put(".config/ksiegowosc/enablebanking.pem", PEM);
  y.put(SESSION, session());
  await unlinkCmd(y.io);
  expect(y.out[1]).toBe("the bank had ended it already (no network in tests)");
  y.io.fetch = (async () => Response.json({ error: "CLOSED_SESSION" }, { status: 400 })) as never;
  y.put(SESSION, session());
  await unlinkCmd(y.io);
  expect(y.out).toContain("the bank had ended it already (CLOSED_SESSION)");
  y.done();
});
