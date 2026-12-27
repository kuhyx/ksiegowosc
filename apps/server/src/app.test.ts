// Server step 1: made-up account and books only (NIP 1111111111, the ZUS test-set PESEL).
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type Data, createApp } from "./app";
import { AskError } from "./ask";
import { createAuth } from "./auth";
import { fakeTools } from "./fake-druk";
import { softKey } from "./test-softkey";

const settings: Settings = { taxOffice: "", firmStart: "2026-09-14", sickness: false, cut: {}, pit11From: {}, jobs: {}, pesel: "18111193241" };
const data: Data = {
  snapshot: "/fake", settings, books: { sales: [], buys: [] },
  account: [{ firm: { tax_id: "1111111111", pesel: "181111*****", ownerFirst: "Jan", ownerLast: "Testowy" } }],
  inf: { saf: [], pit: [], zus: [{ period: "2026-11-01", correction: false, totalSum: 43254, status: "unpaid" }] },
};
const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), "ks-app-")), "passkeys.json"), localOrigins: ["http://localhost:8787"] });
const app = createApp({ load: async () => data, today: () => "2026-12-07" }, auth);
const LOCAL = { host: "localhost:8787", origin: "http://localhost:8787", "content-type": "application/json" };
const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: LOCAL, body: JSON.stringify(body) });
let cookie = "";
const get = async (path: string) => {
  const r = await app.request(path, { headers: { ...LOCAL, cookie } });
  return { status: r.status, body: (await r.json()) as any };
};

test("no session, no data: every route but /api/auth answers 401", async () => {
  for (const p of ["/api/health", "/api/due", "/api/dra", "/api/dra/2026-11", "/api/nope"]) expect((await get(p)).status).toBe(401);
  const key = softKey();
  const opts = await (await post("/api/auth/register/options", {})).json();
  const r = await post("/api/auth/register/verify", { response: key.create(opts as any, LOCAL.origin) });
  expect(r.status).toBe(200);
  cookie = r.headers.get("set-cookie")!.split(";")[0]!;
});

test("invoices: the route reads the snapshot the app loads (made-up dirs, no provider invoice to copy)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-app-inv-"));
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { invoices: { config: dir, share: dir } });
  const body = { from: "1/11/2026", issued: "2026-12-07", sold: "2026-12-07", name: "x", quantity: 1, unitNet: 100, vat: "np" };
  const r = await a.request("/api/invoices/preview", { method: "POST", headers: { ...LOCAL, cookie }, body: JSON.stringify(body) });
  expect([r.status, ((await r.json()) as any).error]).toEqual([400, "W biurze nie ma faktury 1/11/2026."]);
});

test("official: the route reads the snapshot the app loads and today (no UPO, no account: nothing asked)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-app-off-"));
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { official: { manual: dir, config: dir, fetch: async () => { throw new Error("no net"); } } });
  const r = await a.request("/api/official", { headers: { ...LOCAL, cookie } });
  expect(await r.json()).toMatchObject({ today: "2026-12-07", jpk: [], ksef: { on: false } });
  const f = await a.request("/api/firm", { headers: { ...LOCAL, cookie } });
  expect([f.status, f.headers.get("cache-control")]).toEqual([200, "no-store"]);
  expect(((await f.json()) as any).warnings).toContain("Brak company.json: faktury do KSeF nie mają jeszcze sprzedawcy.");
  expect((await a.request("/api/firm", { headers: LOCAL })).status).toBe(401);
  // Koniec roku and Zmiana konta firmowego: only when configured, a session only.
  expect((await a.request("/api/year-end", { headers: { ...LOCAL, cookie } })).status).toBe(404);
  const home = mkdtempSync(join(tmpdir(), "ks-app-ye-"));
  const y = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, {
    yearEnd: { config: home, manual: home, documents: home, pdf: () => {} }, pit11: () => {},
    pit36Pdf: { documents: home, druki: join(home, "druki"), tools: fakeTools(), pages: () => 1,
      get: async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("%PDF-").buffer as ArrayBuffer }) },
    bankSwitch: { io: () => { throw new Error("no company.json"); } } });
  const ye = await y.request("/api/year-end", { headers: { ...LOCAL, cookie } });
  expect([ye.status, ((await ye.json()) as any).title]).toEqual([200, "Koniec roku 2026"]);
  expect((await y.request("/api/year-end", { headers: LOCAL })).status).toBe(401);
  expect((await y.request("/api/year-end/remanent/signed", { method: "POST", headers: { ...LOCAL, cookie }, body: "{}" })).status).toBe(400);
  expect((await y.request("/api/year-end/accountant", { method: "POST", headers: { ...LOCAL, cookie }, body: "{}" })).status).toBe(400);
  expect((await y.request("/api/bank-switch", { headers: LOCAL })).status).toBe(401);
  // The PIT-36 on the MF's forms: a session only.
  expect((await y.request("/api/pit36/pdf", { method: "POST", headers: LOCAL })).status).toBe(401);
  const pdf = await y.request("/api/pit36/pdf", { method: "POST", headers: { ...LOCAL, cookie } });
  expect([pdf.status, ((await pdf.json()) as any).file.name]).toEqual([200, "PIT-36-2026-podglad.pdf"]);
  expect((await a.request("/api/pit36/pdf", { method: "POST", headers: { ...LOCAL, cookie } })).status).toBe(404);
  // With a session it reads the books first (the firm's start day), then fails on the missing company.json.
  expect((await y.request("/api/bank-switch", { headers: { ...LOCAL, cookie } })).status).toBe(500);
  // The PIT-36 preview: a session only, never cached.
  const p = await a.request("/api/pit36", { headers: { ...LOCAL, cookie } });
  expect([p.status, p.headers.get("cache-control")]).toEqual([200, "no-store"]);
  expect(((await p.json()) as any).source).toContain("to podgląd");
  expect((await a.request("/api/pit36", { headers: LOCAL })).status).toBe(401);
  const k = await a.request("/api/ksef/key", { headers: { ...LOCAL, cookie } });
  expect([k.headers.get("cache-control"), await k.json()]).toEqual(["no-store", { has: false, warning: null }]);
});

test("phone notes: the key comes only with a session; the note takes the key, not a session", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-app-note-"));
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { notes: { note: join(dir, "note.json"), phones: join(dir, "phones.json") } });
  const phone = (c: string) => a.request("/api/note/phone", { method: "POST", headers: { ...LOCAL, cookie: c } });
  expect((await phone("")).status).toBe(401);
  const { key } = (await (await phone(cookie)).json()) as { key: string };
  expect((await a.request("/api/note", { headers: { authorization: `Bearer ${key}` } })).status).toBe(200);
  expect((await a.request("/api/note", { headers: { ...LOCAL, cookie } })).status).toBe(401);
  // The calendar's list: the app's own answers, by the same key; the key opens nothing else, and no guessed header does.
  const list = await a.request("/api/note/calendar", { headers: { authorization: `Bearer ${key}` } });
  const app = async (path: string) => (await a.request(path, { headers: { ...LOCAL, cookie } })).json();
  expect([list.status, await list.json()]).toEqual([200, { due: await app("/api/due?days=90"), plan: await app("/api/plan") }]);
  expect((await a.request("/api/note/calendar", { headers: { ...LOCAL, cookie } })).status).toBe(401);
  expect((await a.request("/api/due", { headers: { authorization: `Bearer ${key}`, "x-inside": "" } })).status).toBe(401);
});

test("health and due rows come back as JSON", async () => {
  expect((await get("/api/health")).body).toEqual({ ok: true, today: "2026-12-07" });
  const due = await get("/api/due?days=30");
  expect(due.status).toBe(200);
  const zus = due.body.rows.find((r: any) => r.kind === "ZUS" && r.period === "2026-11");
  expect(zus).toMatchObject({ amount: 43254, check: "same" });
  expect((await get("/api/due?days=-1")).status).toBe(400);
});

test("DRA sums, never the XML (it holds the PESEL)", async () => {
  const r = await get("/api/dra");
  expect(r.body).toMatchObject({ period: "2026-11", sums: { toPay: 43254 }, provider: { sum: 43254, same: true } });
  expect(JSON.stringify(r.body)).not.toContain("18111193241");
  expect((await get("/api/dra/2027-05")).status).toBe(400);
});

test("the server listens on 127.0.0.1 only", async () => {
  const src = await Bun.file(join(import.meta.dir, "main.ts")).text();
  expect(src).toContain('HOST = "127.0.0.1"');
  expect(src).toContain("hostname: HOST");
  expect(src).not.toMatch(/0\.0\.0\.0|hostname: "(?!127)/);
});

test("with the built page on, API answers get the security headers too", async () => {
  const web = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { web: "/nonexistent-dist" });
  const r = await web.request("/api/due", { headers: LOCAL });
  expect(r.status).toBe(401);
  expect(r.headers.get("content-security-policy")).toContain("default-src 'self'");
  expect((await web.request("/")).status).toBe(503);
});

test("the phone's backup copy: the newest pack and the key copy, only with a session, only those names", async () => {
  const d = mkdtempSync(join(tmpdir(), "ks-bk-"));
  const bk = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { backups: d });
  const call = (p: string, withCookie = true) => bk.request(p, { headers: { ...LOCAL, ...(withCookie ? { cookie } : {}) } });
  expect((await call("/api/backup")).status).toBe(404);
  writeFileSync(join(d, "20260101T000000Z.tar.zst.age"), "old");
  writeFileSync(join(d, "20260102T000000Z.tar.zst.age"), "age-encryption.org/v1 new");
  writeFileSync(join(d, "secret.txt"), "no");
  expect((await call("/api/backup", false)).status).toBe(401);
  expect((await call("/api/backup/20260102T000000Z.tar.zst.age", false)).status).toBe(401);
  expect(await (await call("/api/backup")).json()).toEqual({ name: "20260102T000000Z.tar.zst.age", size: 25, keyCopy: false });
  expect((await call("/api/backup/restore-line.age")).status).toBe(404);
  writeFileSync(join(d, "restore-line.age"), "-----BEGIN AGE ENCRYPTED FILE-----");
  expect((await (await call("/api/backup")).json()).keyCopy).toBe(true);
  expect(await (await call("/api/backup/restore-line.age")).text()).toBe("-----BEGIN AGE ENCRYPTED FILE-----");
  expect((await call("/api/backup/restore-line.age", false)).status).toBe(401);
  const r = await call("/api/backup/20260102T000000Z.tar.zst.age");
  expect(r.status).toBe(200);
  expect(await r.text()).toBe("age-encryption.org/v1 new");
  for (const bad of ["secret.txt", "..%2Fsecret.txt", "20251201T000000Z.tar.zst.age"]) expect((await call(`/api/backup/${bad}`)).status).toBe(404);
});

test("pay: a bad ZUS account is a 409, not a transfer", async () => {
  const bad = { ...data, settings: { ...settings, zusAccount: "12345" } };
  const p = createApp({ load: async () => bad, today: () => "2026-12-07" }, auth);
  const r = await p.request("/api/pay", { headers: { ...LOCAL, cookie } });
  expect(r.status).toBe(409);
  expect(((await r.json()) as any).error).toContain("IBAN");
});

test("taxes: last month's ZUS with its deadline and the earlier day to pay by; a bad ZUS account just leaves out the transfer", async () => {
  const r = await app.request("/api/taxes", { headers: { ...LOCAL, cookie } });
  expect(r.status).toBe(200);
  const j = (await r.json()) as any;
  expect(j).toMatchObject({ today: "2026-12-07", period: "2026-11", booked: true });
  const zus = j.items.find((i: any) => i.kind === "ZUS");
  expect(zus).toMatchObject({ due: "2026-12-21", payBy: "2026-12-18", paid: false });
  const bad = { ...data, settings: { ...settings, zusAccount: "12345" } };
  const p = createApp({ load: async () => bad, today: () => "2026-12-07" }, auth);
  const b = (await (await p.request("/api/taxes", { headers: { ...LOCAL, cookie } })).json()) as any;
  expect(b.items.every((i: any) => !i.transfer)).toBe(true);
});

test("ask: the agent's own status on errors, 500 for anything else, and a body that is not JSON is an empty question", async () => {
  const seen: string[] = [];
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, {
    ask: async (q) => {
      seen.push(q);
      if (!q) throw new AskError(400, "question is empty");
      throw new Error("boom");
    },
  });
  const ask = (body: string) => a.request("/api/ask", { method: "POST", headers: { ...LOCAL, cookie }, body });
  const r1 = await ask("{not json");
  expect(r1.status).toBe(400);
  expect(await r1.json()).toEqual({ error: "question is empty" });
  const r2 = await ask(JSON.stringify({ question: "x", history: "nope" }));
  expect(r2.status).toBe(500);
  expect(await r2.json()).toEqual({ error: "boom" });
  expect(seen).toEqual(["", "x"]);
});
