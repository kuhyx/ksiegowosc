// The routes behind the app's screens: transfers, a month's checks, the cutover gate. Made-up data only (the MF sample NIP, the common IBAN sample).
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type Data, createApp } from "./app";
import { createAuth } from "./auth";

const settings: Settings = { taxOffice: "", firmStart: "2026-06-08", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const data: Data = {
  snapshot: "/fake", settings, books: { sales: [], buys: [] },
  account: [{ company_data: { tax_id: "1234563218" }, accounting_settings: { insurance_fee_account_number: "61109010140000071219812874" } }],
  inf: { saf: [], pit: [], zus: [{ period: "2026-11-01", correction: false, sum_amount_price: 43254, status: "unpaid" }] },
};
const dir = mkdtempSync(join(tmpdir(), "ks-screens-"));
const auth = createAuth({ file: join(dir, "passkeys.json"), localOrigins: ["http://localhost:8787"] });
const open = { ...auth, guard: async (_c: unknown, next: () => Promise<void>) => next() } as typeof auth;
const checklist = join(dir, "checklist.json");
const gate = async () => ({ months: [{ period: "2026-11" as const, state: "clean" as const, checks: [] }], points: [{ n: 1, what: "3 clean months", ok: false, detail: "1 of 3" }] });
const app = createApp({ load: async () => data, today: () => "2026-12-07" }, open, { checklist, gate });
const H = { host: "localhost:8787", origin: "http://localhost:8787" };
const get = async (p: string) => { const r = await app.request(p, { headers: H }); return { status: r.status, body: (await r.json()) as any }; };

test("the new routes need a session like the rest", async () => {
  const closed = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { checklist, gate });
  for (const p of ["/api/pay", "/api/check", "/api/gate"]) expect((await closed.request(p, { headers: H })).status).toBe(401);
});

test("pay: the open dues as transfers, with the tax fields", async () => {
  const r = await get("/api/pay");
  expect(r.status).toBe(200);
  expect(r.body.today).toBe("2026-12-07");
  expect(r.body.transfers[0]).toMatchObject({ to: "ZUS", amount: 43254, due: "2026-12-21", title: "Skladki ZUS 2026-11" });
  expect(typeof r.body.diff).toBe("boolean");
  expect((await get("/api/pay?days=x")).status).toBe(400);
});

test("check: last month's alerts and checklist; ok records the day; an open month is refused", async () => {
  const r = await get("/api/check");
  expect(r.body.period).toBe("2026-11");
  expect(r.body.checklist.length).toBe(6);
  expect(r.body.confirmed).toBeUndefined();
  const ok = await app.request("/api/check/2026-11/ok", { method: "POST", headers: H });
  expect(((await ok.json()) as any).confirmed).toBe("2026-12-07");
  expect(JSON.parse(readFileSync(checklist, "utf8"))).toEqual({ "2026-11": "2026-12-07" });
  expect((await get("/api/check/2026-11")).body.confirmed).toBe("2026-12-07");
  expect((await get("/api/check/2026-12")).status).toBe(400);
});

test("gate: the months and the points from gateData", async () => {
  const r = await get("/api/gate");
  expect(r.body.months[0].state).toBe("clean");
  expect(r.body.points[0]).toMatchObject({ n: 1, ok: false });
  const off = createApp({ load: async () => data, today: () => "2026-12-07" }, open);
  expect((await off.request("/api/gate", { headers: H })).status).toBe(503);
});

test("leave-provider: the gate's points as steps, with our PIT-36 when the books allow it; off without gate.json", async () => {
  const leave = createApp({ load: async () => data, today: () => "2026-12-07" }, open, { gate, leaveConfirms: join(dir, "gate.json") });
  const r = await leave.request("/api/leave-provider", { headers: H });
  const body = (await r.json()) as any;
  expect(r.status).toBe(200);
  expect(body.steps[0]).toMatchObject({ title: "3 czyste miesiące z rzędu obok biura", state: "todo" });
  expect((await app.request("/api/leave-provider", { headers: H })).status).toBe(404);
});

test("Wysłałem PIT-36 for the firm's first year is point 2 of the gate too; another year only in pit36-filed.json", async () => {
  const home = mkdtempSync(join(tmpdir(), "ks-screens-pit36-")), confirms = join(home, "gate.json");
  const a = createApp({ load: async () => data, today: () => "2027-03-02" }, open,
    { gate, leaveConfirms: confirms, yearEnd: { config: home, manual: home, documents: home, pdf: () => {} } });
  expect((await a.request("/api/pit36/filed/2026", { method: "POST", headers: H })).status).toBe(200);
  expect(JSON.parse(readFileSync(confirms, "utf8"))).toEqual({ pit36: "2027-03-02" });
  await a.request("/api/pit36/filed/2027", { method: "POST", headers: H });
  expect(JSON.parse(readFileSync(join(home, "pit36-filed.json"), "utf8"))).toEqual({ 2026: "2027-03-02", 2027: "2027-03-02" });
  expect(JSON.parse(readFileSync(confirms, "utf8"))).toEqual({ pit36: "2027-03-02" });
  expect((await a.request("/api/leave-provider", { headers: H })).status).toBe(200);
});

test("plan: the Kontrola tab in one list, from the app's own routes", async () => {
  const r = await get("/api/plan");
  expect(r.status).toBe(200);
  expect(r.body.title).toBe("Kontrola");
  expect(r.body.warnings).toEqual([]);
});
