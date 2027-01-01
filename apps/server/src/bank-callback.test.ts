import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { type SideDeps, bankCallback } from "./bank-callback";

test("GET /bank/callback hands the code to `bank link` only when it waits for that state", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono();
  bankCallback(app, dir, () => 1000);
  expect((await app.request("/bank/callback?state=s&code=c")).status).toBe(400);
  writeFileSync(join(dir, "eb-pending.json"), JSON.stringify({ state: "s", until: 2000 }));
  expect((await app.request("/bank/callback?state=x&code=c")).status).toBe(400);
  const r = await app.request("/bank/callback?state=s&code=c");
  expect(r.status).toBe(200);
  expect(await r.text()).toContain("linked");
  expect(JSON.parse(readFileSync(join(dir, "eb-callback.json"), "utf8"))).toEqual({ state: "s", code: "c" });
  expect(existsSync(join(dir, "eb-pending.json"))).toBe(false); // one use
});

test("on the real clock, a refusal is passed on with the bank's words, tags stripped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono();
  bankCallback(app, dir);
  writeFileSync(join(dir, "eb-pending.json"), JSON.stringify({ state: "s", until: Date.now() + 60_000 }));
  const r = await app.request("/bank/callback?state=s&error=access_denied&error_description=%3Cb%3Eno%3C%2Fb%3E");
  expect(r.status).toBe(200);
  expect(await r.text()).toContain("The bank said no: bno/b");
  expect(JSON.parse(readFileSync(join(dir, "eb-callback.json"), "utf8"))).toEqual({ state: "s", error: "<b>no</b>" });
  rmSync(dir, { recursive: true, force: true });
});

test("a link the phone started is finished here: the page says in Polish how it went; no file for the CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono(), codes: string[] = [];
  let ok = true;
  bankCallback(app, dir, () => 1000, async (code) => (codes.push(code), ok ? { ok, msg: "mBank linked" } : { ok, msg: "bank: <i>another</i> account" }));
  const pend = () => writeFileSync(join(dir, "eb-pending.json"), JSON.stringify({ state: "s", until: 2000, by: "phone" }));
  pend();
  const r = await app.request("/bank/callback?state=s&code=c1");
  expect(r.status).toBe(200);
  expect(await r.text()).toContain("Bank połączony. Wróć do aplikacji");
  expect(codes).toEqual(["c1"]);
  expect(existsSync(join(dir, "eb-callback.json"))).toBe(false);
  expect(existsSync(join(dir, "eb-pending.json"))).toBe(false);
  pend(), (ok = false);
  const bad = await app.request("/bank/callback?state=s&code=c2");
  expect(bad.status).toBe(502);
  expect(await bad.text()).toContain("Nie udało się: bank: ianother/i account");
  pend();
  const no = await app.request("/bank/callback?state=s&error=access_denied");
  expect(no.status).toBe(200);
  expect(await no.text()).toContain("Bank odmówił: access_denied");
  expect(codes).toEqual(["c1", "c2"]);
  rmSync(dir, { recursive: true, force: true });
});

test("a phone link with no finisher on this server goes the CLI way", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono();
  bankCallback(app, dir, () => 1000);
  writeFileSync(join(dir, "eb-pending.json"), JSON.stringify({ state: "s", until: 2000, by: "phone" }));
  expect(await (await app.request("/bank/callback?state=s&code=c")).text()).toContain("linked: go back to the terminal");
  rmSync(dir, { recursive: true, force: true });
});

const deps = (over: Partial<SideDeps> = {}): SideDeps => ({ key: "revolut", name: "Revolut", token: () => "tok123", start: async () => "https://tilisy.example/login", finish: async () => ({ ok: true, msg: "Revolut linked" }), ...over });

test("GET /bank/revolut/start: a wrong or missing key is 403; the right one sends the browser to Revolut; a failed start says why", async () => {
  const app = new Hono(), dir = mkdtempSync(join(tmpdir(), "bankcb-"));
  let fail = false;
  bankCallback(app, dir, () => 1000, undefined, [deps({ start: async () => (fail ? Promise.reject(new Error("<b>no</b> app")) : "https://tilisy.example/login") })]);
  for (const q of ["", "?k=", "?k=tok12", "?k=tok1234", "?k=xxxxxx"]) expect((await app.request(`/bank/revolut/start${q}`)).status).toBe(403);
  const r = await app.request("/bank/revolut/start?k=tok123");
  expect(r.status).toBe(302);
  expect(r.headers.get("location")).toBe("https://tilisy.example/login");
  fail = true;
  const bad = await app.request("/bank/revolut/start?k=tok123");
  expect(bad.status).toBe(502);
  expect(await bad.text()).toContain("Nie udało się zacząć: bno/b app");
  const none = new Hono();
  bankCallback(none, dir);
  expect((await none.request("/bank/revolut/start?k=tok123")).status).toBe(404); // no Revolut on this server: no route
  rmSync(dir, { recursive: true, force: true });
});

test("a Revolut login comes back to /bank/callback on its own waiting mark: the server finishes it, or leaves a file for the command", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono(), codes: string[] = [];
  let ok = true;
  bankCallback(app, dir, () => 1000, undefined, [deps({ finish: async (c) => (codes.push(c), ok ? { ok, msg: "x" } : { ok, msg: "<i>bad</i>" }) })]);
  const pend = (by: string) => writeFileSync(join(dir, "eb-revolut-pending.json"), JSON.stringify({ state: "s", until: 2000, by }));
  pend("server");
  const r = await app.request("/bank/callback?state=s&code=c1");
  expect([r.status, await r.text()]).toEqual([200, expect.stringContaining("Revolut: połączono")]);
  expect(existsSync(join(dir, "eb-revolut-pending.json"))).toBe(false);
  pend("server"), (ok = false);
  const bad = await app.request("/bank/callback?state=s&code=c2");
  expect(bad.status).toBe(502);
  expect(await bad.text()).toContain("Nie udało się: ibad/i");
  pend("server");
  const no = await app.request("/bank/callback?state=s&error=access_denied");
  expect(no.status).toBe(200);
  expect(await no.text()).toContain("Revolut: bank odmówił: access_denied");
  expect(codes).toEqual(["c1", "c2"]);
  expect(existsSync(join(dir, "eb-revolut-callback.json"))).toBe(false);
  // by "cli": the waiting command takes it from the file; a refusal is passed on
  pend("cli");
  expect(await (await app.request("/bank/callback?state=s&code=c3")).text()).toContain("Revolut linked: go back to the terminal");
  expect(JSON.parse(readFileSync(join(dir, "eb-revolut-callback.json"), "utf8"))).toEqual({ state: "s", code: "c3" });
  pend("cli");
  expect(await (await app.request("/bank/callback?state=s&error=nope")).text()).toContain("Revolut said no: nope");
  // another state is not Revolut's: mBank's own answer stays (400 when none waits)
  pend("cli");
  expect((await app.request("/bank/callback?state=other&code=c")).status).toBe(400);
  expect(codes).toEqual(["c1", "c2"]);
  rmSync(dir, { recursive: true, force: true });
});

test("each page names the language of its words", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bankcb-")), app = new Hono();
  bankCallback(app, dir, () => 1000);
  expect(await (await app.request("/bank/callback?state=x")).text()).toContain('<html lang="pl">');
});
