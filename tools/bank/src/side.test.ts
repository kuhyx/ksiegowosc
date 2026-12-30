// The Revolut link's reads and status (side.ts) against the fake Enable Banking in a temp home: no network, no real key, no real home.
import { expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { EnableBanking, readOnly } from "./enable";
import { CP, linkToken, pocketOf, sideFetch, startLink, writeStatus, REVOLUT as RV, command } from "./side";

const COMMAND = command(RV);
import { ACC1, ACC2, APP, PEM, T0, bankFetch } from "./fake-io";
import { B, C, CONF, MBANK_NOTE, NOTE, PLN, RCONF, REVOLUT, SESSION, STATUS, STORE, app, day, iso, line, linked, session, setup } from "./fake-side";

const NO_AUTH = new Response("no");

test("pocketOf: the currency and the last four of the IBAN; a pocket with neither says ?", () => {
  expect(pocketOf(RV, PLN)).toBe("Revolut PLN ••5387");
  expect(pocketOf(RV, { iban: "", currency: undefined })).toBe("Revolut ?");
});

test("the link token is made once and kept (mode 600); the start link needs the app and the key, and has the server's origin", () => {
  const x = setup();
  expect(startLink(x.io, RV)).toBeNull();
  x.put(CONF, { appId: APP, redirectUrl: "https://x.example/bank/callback" });
  expect(startLink(x.io, RV)).toBeNull(); // no key yet
  x.put(`${C}enablebanking.pem`, PEM);
  const t = linkToken(x.io, RV);
  expect(t).toMatch(/^[0-9a-f]{48}$/);
  expect(linkToken(x.io, RV)).toBe(t);
  expect(statSync(join(x.home, `${C}revolut-link-token`)).mode & 0o777).toBe(0o600);
  expect(startLink(x.io, RV)).toBe(`https://x.example/bank/revolut/start?k=${t}`);
  x.done();
});

test("status: nothing without the app; new, ok, expiring, ended (marked or past), failed; the control panel step as done", () => {
  const x = setup();
  expect(writeStatus(x.io, RV)).toBeUndefined();
  expect(existsSync(join(x.home, STATUS))).toBe(false);
  app(x);
  const link = startLink(x.io, RV);
  expect(writeStatus(x.io, RV)).toEqual({ needed: true, reason: "new", link, command: COMMAND, cpUrl: CP, cpDone: false, until: null, daysLeft: null, updated: iso(T0) });
  expect(x.get(STATUS).reason).toBe("new");
  x.put(SESSION, session());
  expect(writeStatus(x.io, RV)).toMatchObject({ needed: false, reason: "ok", daysLeft: 100, until: iso(T0 + 100 * day).slice(0, 10) });
  expect(writeStatus(x.io, RV, true)).toMatchObject({ needed: true, reason: "failed" });
  x.put(SESSION, session({ validUntil: iso(T0 + 5 * day + 1000) }));
  expect(writeStatus(x.io, RV, true)).toMatchObject({ needed: true, reason: "expiring", daysLeft: 5 });
  x.put(SESSION, session({ ended: "2026-12-01T10:00:00Z" }));
  expect(writeStatus(x.io, RV)).toMatchObject({ reason: "ended", until: "2026-12-01" });
  x.put(SESSION, session({ validUntil: iso(T0 - 2 * day) }));
  expect(writeStatus(x.io, RV)).toMatchObject({ reason: "ended", daysLeft: -2 });
  x.put(RCONF, { cpLinked: true });
  expect(writeStatus(x.io, RV)?.cpDone).toBe(true);
  x.done();
});

test("fetch with no link: says so (not when quiet), writes the status 'new' once the app is there, no network", async () => {
  const x = setup();
  expect(await sideFetch(x.io, RV)).toBe(false);
  expect(x.out).toEqual([`no Revolut link yet: run \`${COMMAND}\` once`]);
  expect(existsSync(join(x.home, STATUS))).toBe(false); // no app, no key: nothing to show yet
  app(x);
  expect(await sideFetch(x.io, RV, true)).toBe(false);
  expect(x.out).toHaveLength(1);
  expect(x.get(STATUS)).toMatchObject({ needed: true, reason: "new" });
  expect(x.calls).toEqual([]);
  x.done();
});

test("fetch: every pocket, its currency kept, the pocket named; a second read adds only what is new; the mBank note stays", async () => {
  const x = setup({ tx: [[line("a", "2026-12-01", -10), line("b", "2026-12-02", 20, "PLN"), { ...line("p", "2026-12-03", -5), status: "PDNG" }], [line("a", "2026-12-01", -3, "EUR")]] });
  linked(x);
  x.put(MBANK_NOTE, "bank: mBank needs you\n");
  expect(await sideFetch(x.io, RV, true)).toBe(true);
  const s = x.get(STORE);
  expect(s.accounts).toEqual([{ uid: "u1", iban: PLN.iban, currency: "PLN", pocket: "Revolut PLN ••5387" }, { uid: "u2", iban: ACC2, currency: "EUR", pocket: "Revolut EUR ••0000" }]);
  expect(s.ops).toHaveLength(3); // the same reference in two pockets is two lines; the pending one waits
  expect(s.ops.map((o: any) => o.pocket).sort()).toEqual(["Revolut EUR ••0000", "Revolut PLN ••5387", "Revolut PLN ••5387"]);
  expect(new Set(s.ops.map((o: any) => o.id)).size).toBe(3);
  expect(s.ops.every((o: any) => /^rv-[0-9a-f]{16}$/.test(o.id))).toBe(true);
  const eur = s.ops.find((o: any) => o.pocket.includes("EUR"));
  expect(eur).toMatchObject({ amount: -300, currency: "EUR", date: "2026-12-01" });
  expect(s.ops.find((o: any) => o.title === "t b")).toMatchObject({ amount: 2000, currency: "PLN" });
  expect(s.ops.map((o: any) => o.date)).toEqual(["2026-12-01", "2026-12-01", "2026-12-02"]);
  expect(x.out).toEqual(["Revolut PLN ••5387, EUR ••0000: 3 booked lines, 3 new; 3 in " + join(x.home, STORE)]);
  expect(x.get(STATUS)).toMatchObject({ needed: false, reason: "ok" });
  expect(existsSync(join(x.home, NOTE))).toBe(false);
  expect(existsSync(join(x.home, MBANK_NOTE))).toBe(true);
  // Again: the same lines are not added twice; the week before the last line is read again.
  const again = bankFetch({ aspsps: [REVOLUT], aspsp: "Revolut", tx: [[line("a", "2026-12-01", -10), line("n", "2026-12-04", 1)], []] });
  x.io.fetch = again.f;
  expect(await sideFetch(x.io, RV, true)).toBe(true);
  expect(x.get(STORE).ops).toHaveLength(4);
  expect(again.calls[0]).toContain("date_from=2026-11-25"); // a week before the PLN pocket's last line (2026-12-02)
  expect(again.calls[1]).toContain("date_from=2026-11-24"); // and the EUR pocket's (2026-12-01)
  expect(x.out.at(-1)).toContain("2 booked lines, 1 new; 4 in");
  x.done();
});

test("fetch reads only: every call is a GET of an account's transactions or balance, and the first read goes back two years", async () => {
  const x = setup({ tx: [[], []] });
  linked(x);
  await sideFetch(x.io, RV, true);
  expect(x.calls.slice(2)).toEqual(["u1", "u2"].map((u) => `GET https://api.enablebanking.com/accounts/${u}/balances`));
  expect(x.calls).toHaveLength(4);
  for (const c of x.calls.slice(0, 2)) {
    const [m, u] = c.split(" ");
    expect(readOnly(m!, u!.replace("https://api.enablebanking.com", ""))).toBe(true);
    expect(c).toMatch(/GET .*\/accounts\/u\d\/transactions\?date_from=2024-12-09/);
  }
  x.done();
});

test("the read-only list refuses everything but the login, the sessions and an account's reads", async () => {
  for (const [m, p] of [["POST", "/payments"], ["POST", "/accounts/u1/transactions"], ["GET", "/accounts/u1/payments"], ["PUT", "/sessions/x"], ["DELETE", "/accounts/u1"], ["GET", "/payments/1"]] as const)
    expect(readOnly(m, p)).toBe(false);
  for (const [m, p] of [["POST", "/auth"], ["POST", "/sessions"], ["GET", "/sessions/s"], ["DELETE", "/sessions/s"], ["GET", "/accounts/u1/balances"], ["GET", "/accounts/u1/details"]] as const)
    expect(readOnly(m, p)).toBe(true);
  const eb = new EnableBanking({ appId: APP, redirectUrl: "r" }, PEM, (async () => NO_AUTH) as never);
  await expect((eb as any).call("POST", "/payments", {})).rejects.toThrow("not a read-only call");
});

test("a bank that refuses the long history: the last 89 days; a later refusal fails that pocket only", async () => {
  const x = setup({ tx: [{ status: 422 }, [line("a", "2026-12-01", -10)], []] });
  linked(x);
  expect(await sideFetch(x.io, RV, true)).toBe(true);
  expect(x.out.join("\n")).toContain("refused history from 2024-12-09 for Revolut PLN ••5387; taking the last 89 days");
  expect(x.calls[1]).toContain("date_from=2026-09-11");
  expect(x.get(STORE).ops).toHaveLength(1);
  // Now there are lines: a failing read is not retried with a shorter history; the pocket is named in the note and the status.
  const y = setup({ tx: [{ status: 500 }, [line("b", "2026-12-05", 5)]] });
  linked(y);
  y.put(STORE, { accounts: [], ops: [{ id: "rv-old", date: "2026-12-01", pocket: "Revolut PLN ••5387", amount: 1 }] });
  expect(await sideFetch(y.io, RV, true)).toBe(false);
  expect(y.calls.filter((c) => c.includes("/transactions"))).toHaveLength(2);
  expect(y.get(STORE).ops.map((o: any) => o.id)).toContain("rv-old");
  expect(y.get(STORE).ops).toHaveLength(2); // the EUR pocket was read
  const note = await Bun.file(join(y.home, NOTE)).text();
  expect(note).toContain("revolut: could not read Revolut PLN ••5387: Enable Banking GET /accounts/u1/transactions: 500");
  expect(note).toContain(CP);
  expect(y.get(STATUS)).toMatchObject({ needed: true, reason: "failed" });
  x.done(), y.done();
});

test("429: the bank holds reads back; nothing is saved and the day after is tried again", async () => {
  const x = setup({ tx: [{ status: 429 }] });
  linked(x);
  expect(await sideFetch(x.io, RV, true)).toBe(false);
  expect(x.out).toEqual(["Revolut allows only a few reads a day without you (PSD2); it tries again tomorrow"]);
  expect(existsSync(join(x.home, STORE))).toBe(false);
  x.done();
});

test("the bank ended the link early: the session is marked, a note and the status say so", async () => {
  const x = setup({ tx: [{ status: 401, error: "EXPIRED_SESSION" }] });
  linked(x);
  expect(await sideFetch(x.io, RV, true)).toBe(false);
  expect(x.get(SESSION).ended).toBe(iso(T0));
  expect(x.out[0]).toBe(`revolut: Revolut ended the link early (EXPIRED_SESSION); run: ${COMMAND} (a 2 minute login in the Revolut app)`);
  expect(await Bun.file(join(x.home, NOTE)).text()).toContain("ended the link early");
  expect(x.get(STATUS)).toMatchObject({ needed: true, reason: "ended" });
  // And the next day: no call at all.
  const calls = x.calls.length;
  expect(await sideFetch(x.io, RV, true)).toBe(false);
  expect(x.calls).toHaveLength(calls);
  expect(x.out.at(-1)).toContain("the link to Revolut ended on 2026-12-09");
  x.done();
  const y = setup();
  linked(y, { validUntil: iso(T0 - day) });
  expect(await sideFetch(y.io, RV, true)).toBe(false);
  expect(y.out[0]).toContain("ended on 2026-12-08");
  y.done();
});

test("the link ending within 14 days is a note; a good read with more time clears it", async () => {
  const x = setup({ tx: [[], [], [], []] });
  linked(x, { validUntil: iso(T0 + 9 * day + 1000) });
  expect(await sideFetch(x.io, RV, true)).toBe(true);
  expect(await Bun.file(join(x.home, NOTE)).text()).toBe(`revolut: the link ends in 9 days; run: ${COMMAND}\n`);
  expect(x.get(STATUS)).toMatchObject({ needed: true, reason: "expiring" });
  x.put(SESSION, session());
  expect(await sideFetch(x.io, RV, true)).toBe(true);
  expect(existsSync(join(x.home, NOTE))).toBe(false);
  x.done();
});

test("at the PC the bank gets your address and browser (PSD2); in the background it does not", async () => {
  const x = setup({ tx: [[], []] }, { stdinTTY: true });
  linked(x);
  await sideFetch(x.io, RV);
  expect(x.calls[0]).toContain("ipify");
  x.done();
  const y = setup({ tx: [[], []] }, { stdinTTY: true });
  linked(y);
  await sideFetch(y.io, RV, false, { "Psu-Ip-Address": "1.2.3.4" });
  expect(y.calls.some((c) => c.includes("ipify"))).toBe(false);
  y.done();
});
