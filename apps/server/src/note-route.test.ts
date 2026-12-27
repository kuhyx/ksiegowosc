// /api/note, /api/note/calendar and /api/note/phone in a temp folder (app.test.ts checks the session guard and the order).
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { saveNote } from "@ksiegowosc/provider-export/phone-note";
import { type Ask, noteRoute, phoneRoute } from "./note-route";

const none: Ask = () => { throw new Error("not asked"); };

test("a phone gets a key, then reads the kept note with it; a wrong or no key is 401, no files is 503", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-note-")), f = { note: join(dir, "note.json"), phones: join(dir, "phones.json") };
  try {
    const app = new Hono();
    noteRoute(app, f, none), phoneRoute(app, f, () => new Date("2026-12-10T10:00:00Z"));
    const r = await (await app.request("/api/note/phone", { method: "POST" })).json() as { key: string; phones: number };
    expect(r.phones).toBe(1);
    const get = (auth?: string) => app.request("/api/note", { headers: auth ? { authorization: auth } : {} });
    expect(await (await get(`Bearer ${r.key}`)).json()).toEqual({ note: null });
    saveNote(f.note, { title: "T", body: "B", urgent: true }, "2026-12-10");
    expect(await (await get(`Bearer ${r.key}`)).json()).toEqual({ note: { title: "T", body: "B", urgent: true, day: "2026-12-10", id: expect.any(String) } });
    expect((await get("Bearer nope")).status).toBe(401);
    expect((await get(r.key)).status).toBe(401);
    expect((await get()).status).toBe(401);
    const off = new Hono();
    noteRoute(off, undefined, none), phoneRoute(off, undefined);
    expect((await off.request("/api/note")).status).toBe(503);
    expect((await off.request("/api/note/phone", { method: "POST" })).status).toBe(503);
    const real = new Hono();
    phoneRoute(real, f);
    expect((await real.request("/api/note/phone", { method: "POST" })).status).toBe(200);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the phone's key also reads what is due and the plan; with one of them missing it gets neither", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-note-")), f = { note: join(dir, "note.json"), phones: join(dir, "phones.json") };
  try {
    const app = new Hono(), asked: string[] = [], log: string[] = [];
    let plan = 200;
    noteRoute(app, f, (path) => { asked.push(path); return path === "/api/plan" ? Response.json({ steps: [] }, { status: plan }) : Response.json({ rows: [1] }); }, (line) => log.push(line));
    phoneRoute(app, f);
    const { key } = await (await app.request("/api/note/phone", { method: "POST" })).json() as { key: string };
    const get = (k: string) => app.request("/api/note/calendar", { headers: { authorization: `Bearer ${k}` } });
    expect((await get("nope")).status).toBe(401);
    expect(asked).toEqual([]);
    const ok = await get(key);
    expect([ok.status, ok.headers.get("cache-control"), await ok.json()]).toEqual([200, "no-store", { due: { rows: [1] }, plan: { steps: [] } }]);
    expect(asked).toEqual(["/api/due?days=90", "/api/plan"]);
    plan = 500;
    expect((await get(key)).status).toBe(503);
    expect(log).toEqual(["phone calendar: 401", "phone calendar: 200", "phone calendar: 503"]);
    const sent = (q: string, k: string) => app.request(`/api/note/calendar/sent?${q}`, { headers: { authorization: `Bearer ${k}` } });
    expect((await sent("ran=1", "nope")).status).toBe(401);
    expect((await sent("ran=1&signedIn=1&waiting=0&left=2&notices=x%0Ay", key)).status).toBe(200);
    expect(log.slice(3)).toEqual(["phone calendar to Google: ran 1, signedIn 1, waiting 0, left 2, notices ?"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
