// The Revolut login (side.ts): start, finish and `bank revolut`, against the fake Enable Banking in a temp home.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CP, REVOLUT as RV, command } from "./side";
import { sideFinish, sideLinkCmd, sideStart } from "./side-link";

const COMMAND = command(RV);
import { ACC1, ACC2, T0 } from "./fake-io";
import { CALLBACK, NOTE, PENDING, RCONF, REVOLUT, SESSION, STATUS, STORE, app, day, iso, line, setup } from "./fake-side";

test("start: needs the app and key; a user type Revolut lacks is refused; the login address and the waiting mark; long history only the first time", async () => {
  const x = setup();
  await expect(sideStart(x.io, RV, "cli")).rejects.toThrow("run `ksiegowosc bank link` once");
  expect(x.calls).toEqual([]);
  app(x);
  let body: any;
  const f = x.io.fetch;
  x.io.fetch = (async (u: string, i: RequestInit = {}) => (u.endsWith("/auth") && (body = JSON.parse(String(i.body))), f(u, i))) as never;
  expect(await sideStart(x.io, RV, "server")).toBe("https://bank.example/login");
  expect(x.get(PENDING)).toMatchObject({ by: "server", until: T0 + 15 * 60_000 });
  expect(x.get(PENDING).state).toMatch(/^[0-9a-f]{32}$/);
  expect(body).toMatchObject({ aspsp: { name: "Revolut", country: "PL" }, psu_type: "personal", access: { transactions_extended_history: true } });
  expect(body.access.valid_until).toBe(iso(T0 + 180 * day));
  expect(existsSync(join(x.home, RCONF))).toBe(false);
  x.put(STORE, { accounts: [], ops: [] });
  await sideStart(x.io, RV, "cli", "business");
  expect(body).toMatchObject({ psu_type: "business", access: { transactions_extended_history: false } });
  expect(x.get(PENDING).by).toBe("cli");
  expect(x.get(RCONF)).toEqual({ psuType: "business" });
  await sideStart(x.io, RV, "cli"); // the user type kept from the last time
  expect(body.psu_type).toBe("business");
  x.done();
  const y = setup({ aspsps: [{ ...REVOLUT, psu_types: ["personal"] }] });
  app(y);
  await expect(sideStart(y.io, RV, "cli", "business")).rejects.toThrow("Revolut has no business login in Enable Banking (it has: personal)");
  y.done();
});

test("finish: the new session with every pocket, then the lines; the status is ok", async () => {
  const x = setup({ accounts: [{ uid: "u1", account_id: { iban: `PL${ACC1}` }, currency: "PLN" }, { uid: "u2", account_id: { iban: ACC2 }, currency: "EUR" }], tx: [[line("a", "2026-12-01", -10)], []] });
  expect(await sideFinish(x.io, RV, "c")).toEqual({ ok: false, msg: "revolut: no Enable Banking app yet; run: ksiegowosc bank link" });
  app(x);
  x.put(NOTE, "old\n");
  const r = await sideFinish(x.io, RV, "c");
  expect(r).toEqual({ ok: true, msg: "Revolut linked until 2027-06-01: PLN ••5387, EUR ••0000" });
  expect(x.get(SESSION).accounts).toHaveLength(2);
  expect(existsSync(join(x.home, NOTE))).toBe(false);
  expect(x.get(STORE).ops).toHaveLength(1);
  expect(x.get(STATUS)).toMatchObject({ reason: "ok" });
  x.done();
});

test("finish: a login that gave no account, a failed session and a failed first read are each told, never thrown", async () => {
  const x = setup({ accounts: [] });
  app(x);
  const r = await sideFinish(x.io, RV, "c");
  expect(r.ok).toBe(false);
  expect(r.msg).toContain(`link the pockets in ${CP} first, then run: ${COMMAND}`);
  expect(await Bun.file(join(x.home, NOTE)).text()).toContain("the login gave no account");
  expect(x.get(STATUS)).toMatchObject({ reason: "new", needed: true });
  expect(existsSync(join(x.home, SESSION))).toBe(false);
  x.done();
  const y = setup();
  app(y);
  y.io.fetch = (async () => Response.json({ error: "WRONG_CODE" }, { status: 400 })) as never;
  const bad = await sideFinish(y.io, RV, "c");
  expect(bad).toMatchObject({ ok: false });
  expect(bad.msg).toStartWith("revolut: the link failed (Enable Banking POST /sessions: 400");
  expect(bad.msg).toEndWith(`run: ${COMMAND}`);
  y.done();
  const z = setup();
  app(z);
  z.put(STORE, "{broken");
  const ok = await sideFinish(z.io, RV, "c");
  expect(ok.ok).toBe(true);
  expect(z.out.join("\n")).toContain("revolut: linked, but the first read failed:");
  z.done();
});

test("`bank revolut`: the control panel step once, the login, the server's callback file, then linked; the second time no step 1", async () => {
  const x = setup({ accounts: [{ uid: "u1", account_id: { iban: `PL${ACC1}` }, currency: "PLN" }], tx: [[line("a", "2026-12-01", -10)]] });
  await expect(sideLinkCmd(x.io, RV)).rejects.toThrow("run `ksiegowosc bank link` once (mBank)");
  app(x);
  x.answers.push("");
  x.onSleep.push(() => void x.put(CALLBACK, { state: "other", code: "x" }), () => void x.put(CALLBACK, { state: x.get(PENDING).state, code: "c1" }));
  await sideLinkCmd(x.io, RV);
  const text = x.out.join("\n");
  expect(text).toContain(`Step 1 of 2, once: in ${CP}`);
  expect(text).toContain("Poland, Revolut, personal;");
  expect(text).toContain("Step 2 of 2: Revolut opens now (personal login)");
  expect(text).toContain("that address is from another try; waiting");
  expect(text).toContain("Revolut linked until 2027-06-01: PLN ••5387");
  expect(text).toMatch(/linked \*+5387 until 2027-06-01/);
  expect(text).not.toContain(ACC1);
  expect(x.spawned).toContainEqual(["xdg-open", CP]);
  expect(x.spawned).toContainEqual(["xdg-open", "https://bank.example/login"]);
  expect(x.get(RCONF)).toEqual({ cpLinked: true });
  expect(existsSync(join(x.home, PENDING))).toBe(false);
  expect(existsSync(join(x.home, CALLBACK))).toBe(false);
  expect(x.get(STATUS)).toMatchObject({ cpDone: true, reason: "ok" });
  x.done();
});

test("`bank revolut business`: the pasted address works too; a refusal and a failed finish are errors; no answer in 15 minutes too", async () => {
  const x = setup({ accounts: [{ uid: "u1", account_id: { iban: `PL${ACC1}` }, currency: "PLN" }], tx: [[]] });
  app(x);
  x.put(RCONF, { cpLinked: true });
  x.answers.push(() => ` see https://x.example/bank/callback?state=${x.get(PENDING).state}&code=c1`);
  await sideLinkCmd(x.io, RV, ["business"]);
  expect(x.out.join("\n")).not.toContain("Step 1 of 2");
  expect(x.out.join("\n")).toContain("(business login)");
  expect(x.get(RCONF)).toEqual({ cpLinked: true, psuType: "business" });
  x.answers.push(() => `https://x.example/bank/callback?state=${x.get(PENDING).state}&error=access_denied&error_description=no`);
  await expect(sideLinkCmd(x.io, RV)).rejects.toThrow("Revolut said no: no");
  expect(existsSync(join(x.home, PENDING))).toBe(false);
  x.answers.push(() => `https://x.example/bank/callback?state=${x.get(PENDING).state}&error=access_denied`);
  await expect(sideLinkCmd(x.io, RV)).rejects.toThrow("Revolut said no: access_denied");
  await expect(sideLinkCmd(x.io, RV)).rejects.toThrow(`no answer from Revolut in 15 min; run \`${COMMAND}\` again`);
  x.done();
  const y = setup({ accounts: [] });
  app(y);
  y.put(RCONF, { cpLinked: true });
  y.answers.push(() => `https://x.example/bank/callback?state=${y.get(PENDING).state}&code=c`);
  await expect(sideLinkCmd(y.io, RV)).rejects.toThrow("the login gave no account");
  y.done();
});
