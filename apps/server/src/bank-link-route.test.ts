import { expect, test } from "bun:test";
import { Hono } from "hono";
import { bankLinkRoute, type Relink } from "./bank-link-route";

const READY = { bank: "UniCredit", linked: false, until: "2026-12-01", daysLeft: -9, note: "bank: ended", ready: true };

test("GET /api/bank: the tool's state, or not ready when the server has no bank link", async () => {
  const app = new Hono(), none = new Hono();
  bankLinkRoute(app, { state: () => READY, start: async () => ({ bank: "UniCredit", url: "u" }), finish: async () => ({ ok: true, msg: "" }) });
  bankLinkRoute(none, undefined);
  expect(await (await app.request("/api/bank")).json()).toEqual(READY);
  expect(await (await none.request("/api/bank")).json()).toEqual({ bank: null, linked: false, until: null, daysLeft: null, note: null, ready: false });
});

test("POST /api/bank/link: the login address; 409 with the reason when the tool refuses; 503 when off", async () => {
  let fail = false;
  const r: Relink = { state: () => READY, finish: async () => ({ ok: true, msg: "" }),
    start: async () => { if (fail) throw new Error("link this bank once on the PC first"); return { bank: "UniCredit", url: "https://bank/login" }; } };
  const app = new Hono(), none = new Hono();
  bankLinkRoute(app, r), bankLinkRoute(none, undefined);
  expect(await (await app.request("/api/bank/link", { method: "POST" })).json()).toEqual({ bank: "UniCredit", url: "https://bank/login" });
  fail = true;
  const no = await app.request("/api/bank/link", { method: "POST" });
  expect(no.status).toBe(409);
  expect(await no.json()).toEqual({ error: "link this bank once on the PC first" });
  expect((await none.request("/api/bank/link", { method: "POST" })).status).toBe(503);
});
