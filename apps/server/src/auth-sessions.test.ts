// Sessions kept on disk (a restart keeps you signed in), and the demo server's door. Temp files, a software key.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { type AuthConfig, createAuth, readSessions } from "./auth";
import { softKey } from "./test-softkey";

const LOCAL = { host: "localhost:8787", origin: "http://localhost:8787" };
let t = Date.parse("2026-12-07T10:00:00Z");

function server(dir: string, extra: Partial<AuthConfig> = {}) {
  const auth = createAuth({
    file: join(dir, "passkeys.json"), sessions: join(dir, "sessions.json"), localOrigins: [LOCAL.origin], now: () => t, ...extra,
  });
  const app = new Hono();
  app.use("/api/*", auth.guard);
  auth.routes(app);
  app.get("/api/secret", (c) => c.json({ ok: true }));
  return async (path: string, h: Record<string, string>, body?: unknown, cookie?: string) => {
    const r = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...h, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json().catch(() => null)) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] };
  };
}

test("a session outlives a restart; the file holds hashes only; sign-out and the end of a session drop it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-sess-")), file = join(dir, "sessions.json"), key = softKey();
  const first = server(dir);
  const o = await first("/api/auth/register/options", LOCAL, {});
  const r = await first("/api/auth/register/verify", LOCAL, { response: key.create(o.body, LOCAL.origin) });
  const cookie = r.cookie!;
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).not.toContain(cookie.split("=")[1]!); // no token, just its hash

  const again = server(dir); // the restart
  expect((await again("/api/secret", LOCAL, undefined, cookie)).status).toBe(200);
  await again("/api/auth/logout", LOCAL, {}, cookie);
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toHaveLength(0);
  expect((await server(dir)("/api/secret", LOCAL, undefined, cookie)).status).toBe(401);
  await again("/api/auth/logout", LOCAL, {}, cookie); // twice: nothing left to drop

  const o2 = await again("/api/auth/login/options", LOCAL, {});
  const c2 = (await again("/api/auth/login/verify", LOCAL, { response: key.get(o2.body, LOCAL.origin) })).cookie!;
  t += 8 * 86_400_000; // past its 7 days
  expect((await again("/api/secret", LOCAL, undefined, c2)).status).toBe(401);
  expect(readFileSync(file, "utf8").trim()).toBe("{}");
});

test("readSessions: no file, a broken one, bad and ended entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-sess-")), file = join(dir, "s.json");
  expect(readSessions(undefined, t)).toEqual([]);
  expect(readSessions(file, t)).toEqual([]);
  writeFileSync(file, "{not json");
  expect(readSessions(file, t)).toEqual([]);
  writeFileSync(file, JSON.stringify({ a: { exp: t + 1, rpID: "localhost" }, b: { exp: t - 1, rpID: "localhost" }, c: null, d: { exp: t + 1 } }));
  expect(readSessions(file, t)).toEqual([["a", { exp: t + 1, rpID: "localhost" }]]);
});

test("no sessions file: memory only, as before", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-sess-"));
  const call = server(dir, { sessions: undefined, demo: true });
  expect((await call("/api/auth/demo", LOCAL, {})).status).toBe(200);
  expect(existsSync(join(dir, "sessions.json"))).toBe(false);
});

test("the demo door: a session with no passkey, only when the server is the demo one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ks-sess-"));
  const demo = server(dir, { demo: true });
  const r = await demo("/api/auth/demo", LOCAL, {});
  expect(r.status).toBe(200);
  expect((await demo("/api/secret", LOCAL, undefined, r.cookie)).status).toBe(200);
  expect((await demo("/api/auth/demo", { host: "10.0.0.5:8787", origin: LOCAL.origin }, {})).status).toBe(400);
  expect((await server(dir)("/api/auth/demo", LOCAL, {})).status).toBe(404); // the real server has no such door
});
