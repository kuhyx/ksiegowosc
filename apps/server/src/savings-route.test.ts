import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { Savings } from "@ksiegowosc/bank/savings";
import { savingsRoute } from "./savings-route";

const EMPTY: Savings = { today: "2026-12-18", bank: null, caps: [], wait: { items: [], dropped: 0, saved: 0 }, allegro: null, notes: [] };
const post = (app: Hono, body: string) => app.request("/api/savings/allegro", { method: "POST", headers: { "content-type": "application/json" }, body });

test("GET /api/savings: the tab from the bank tool; off without it", async () => {
  const app = new Hono();
  savingsRoute(app, { get: () => EMPTY, importAllegro: () => ({ found: 0, added: 0, orders: 0 }) });
  expect(await (await app.request("/api/savings")).json()).toEqual(EMPTY);
  const off = new Hono();
  savingsRoute(off, undefined);
  expect((await off.request("/api/savings")).status).toBe(503);
  expect((await post(off, JSON.stringify({ text: "x" }))).status).toBe(503);
});

test("POST /api/savings/allegro: the page added; no text or no orders is a 400", async () => {
  const seen: string[] = [];
  const app = new Hono();
  savingsRoute(app, {
    get: () => EMPTY,
    importAllegro: (t) => {
      if (t === "nic") throw new Error("no Allegro orders in the text");
      seen.push(t);
      return { found: 2, added: 1, orders: 7 };
    },
  });
  const ok = await post(app, JSON.stringify({ text: "strona" }));
  expect(await ok.json()).toEqual({ found: 2, added: 1, orders: 7 });
  expect(seen).toEqual(["strona"]);
  expect((await post(app, "{oops")).status).toBe(400);
  expect((await post(app, JSON.stringify({ text: 5 }))).status).toBe(400);
  const bad = await post(app, JSON.stringify({ text: "nic" }));
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: "no Allegro orders in the text" });
});
