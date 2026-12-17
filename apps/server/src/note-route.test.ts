// /api/note and /api/note/phone in a temp folder (app.test.ts checks the session guard and the order).
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { saveNote } from "@ksiegowosc/provider-export/phone-note";
import { noteRoute, phoneRoute } from "./note-route";

test("a phone gets a key, then reads the kept note with it; a wrong or no key is 401, no files is 503", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-note-")), f = { note: join(dir, "note.json"), phones: join(dir, "phones.json") };
  try {
    const app = new Hono();
    noteRoute(app, f), phoneRoute(app, f, () => new Date("2026-12-10T10:00:00Z"));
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
    noteRoute(off, undefined), phoneRoute(off, undefined);
    expect((await off.request("/api/note")).status).toBe(503);
    expect((await off.request("/api/note/phone", { method: "POST" })).status).toBe(503);
    const real = new Hono();
    phoneRoute(real, f);
    expect((await real.request("/api/note/phone", { method: "POST" })).status).toBe(200);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
