// Passkey login: a software key plays the phone. Made-up data only; the passkey file lives in a temp dir.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { createAuth } from "./auth";
import { softKey } from "./test-softkey";

const PUB = "books.example.test";
const LOCAL = { host: "localhost:8787", origin: "http://localhost:8787" };
const TUNNEL = { host: PUB, origin: `https://${PUB}`, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" };

function setup() {
  let t = Date.parse("2026-12-07T10:00:00Z");
  const file = join(mkdtempSync(join(tmpdir(), "ks-auth-")), "passkeys.json");
  const auth = createAuth({ file, publicHost: PUB, localOrigins: ["http://localhost:8787"], now: () => t });
  const app = new Hono();
  app.use("/api/*", auth.guard);
  auth.routes(app);
  app.get("/api/secret", (c) => c.json({ ok: true }));
  const call = async (path: string, h: Record<string, string>, body?: unknown, cookie?: string) => {
    const r = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...h, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = r.headers.get("set-cookie")?.split(";")[0];
    return { status: r.status, body: (await r.json()) as any, cookie: set };
  };
  const register = async (key: ReturnType<typeof softKey>, h: Record<string, string>, extra: object = {}, cookie?: string) => {
    const o = await call("/api/auth/register/options", h, extra, cookie);
    if (o.status !== 200) return o;
    return call("/api/auth/register/verify", h, { response: key.create(o.body, h.origin!) }, cookie);
  };
  const login = async (key: ReturnType<typeof softKey>, h: Record<string, string>, origin = h.origin!) => {
    const o = await call("/api/auth/login/options", h, {});
    return call("/api/auth/login/verify", h, { response: key.get(o.body, origin) });
  };
  return { file, call, register, login, tick: (ms: number) => { t += ms; } };
}

test("every /api route outside /api/auth needs a session; POSTs need our origin", async () => {
  const s = setup();
  expect((await s.call("/api/secret", LOCAL)).status).toBe(401);
  expect((await s.call("/api/auth/login/options", { host: "localhost:8787", origin: "http://evil.example" }, {})).status).toBe(403);
  expect((await s.call("/api/auth/login/options", { host: "localhost:8787" }, {})).status).toBe(403);
});

test("first passkey on this PC, then sign out and back in", async () => {
  const s = setup(), key = softKey();
  expect((await s.call("/api/auth/status", LOCAL)).body).toMatchObject({ signedIn: false, canAddFirst: true });
  const r = await s.register(key, LOCAL);
  expect(r.status).toBe(200);
  expect(r.cookie).toStartWith("ks_sid=");
  expect((await s.call("/api/secret", LOCAL, undefined, r.cookie)).status).toBe(200);
  expect(statSync(s.file).mode & 0o777).toBe(0o600);
  expect(readFileSync(s.file, "utf8")).toContain('"rpID": "localhost"');

  await s.call("/api/auth/logout", LOCAL, {}, r.cookie);
  expect((await s.call("/api/secret", LOCAL, undefined, r.cookie)).status).toBe(401);
  const l = await s.login(key, LOCAL);
  expect(l.status).toBe(200);
  expect((await s.call("/api/secret", LOCAL, undefined, l.cookie)).status).toBe(200);
  expect(JSON.parse(readFileSync(s.file, "utf8")).passkeys[0].counter).toBe(1);
});

test("nobody adds a first passkey through the tunnel, a proxy or an IP address", async () => {
  const s = setup(), key = softKey();
  expect((await s.register(key, TUNNEL)).status).toBe(403);
  expect((await s.register(key, { ...LOCAL, "x-forwarded-for": "203.0.113.9" })).status).toBe(403);
  expect((await s.register(key, { host: "127.0.0.1:8787", origin: "http://localhost:8787" })).status).toBe(400);
  expect((await s.call("/api/auth/status", TUNNEL)).body.canAddFirst).toBe(false);
});

test("a second passkey needs a session or a one-time code", async () => {
  const s = setup(), pc = softKey(), phone = softKey();
  const first = await s.register(pc, LOCAL);
  expect((await s.register(phone, LOCAL)).status).toBe(403); // once one exists, localhost alone is not enough
  expect((await s.call("/api/auth/code", TUNNEL, {})).status).toBe(401);

  const code = (await s.call("/api/auth/code", LOCAL, {}, first.cookie)).body.code as string;
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  expect((await s.register(phone, TUNNEL, { code: "AAAA-AAAA" })).status).toBe(403);
  const r = await s.register(phone, TUNNEL, { code: code.toLowerCase() });
  expect(r.status).toBe(200);
  expect((await s.register(softKey(), TUNNEL, { code })).status).toBe(403); // one use

  expect((await s.call("/api/secret", TUNNEL, undefined, r.cookie)).status).toBe(200);
  expect((await s.call("/api/secret", TUNNEL, undefined, first.cookie)).status).toBe(401); // a session stays on its own name
  expect((await s.login(phone, TUNNEL)).status).toBe(200);
  expect((await s.login(pc, TUNNEL)).status).toBe(401); // the PC's passkey belongs to "localhost"
});

test("codes die after 10 minutes or 5 wrong tries", async () => {
  const s = setup(), pc = softKey();
  const c = (await s.register(pc, LOCAL)).cookie;
  let code = (await s.call("/api/auth/code", LOCAL, {}, c)).body.code;
  s.tick(10 * 60_000 + 1);
  expect((await s.register(softKey(), TUNNEL, { code })).status).toBe(403);
  code = (await s.call("/api/auth/code", LOCAL, {}, c)).body.code;
  for (let i = 0; i < 5; i++) await s.register(softKey(), TUNNEL, { code: "WRONG" });
  expect((await s.register(softKey(), TUNNEL, { code })).status).toBe(403);
});

test("bad answers fail: wrong origin, no user check, old or reused challenge, unknown key", async () => {
  const s = setup(), key = softKey();
  await s.register(key, LOCAL);
  expect((await s.login(key, LOCAL, "http://evil.example")).status).toBe(401);
  expect((await s.login(softKey(), LOCAL)).status).toBe(401);

  const o = await s.call("/api/auth/login/options", LOCAL, {});
  const answer = key.get(o.body, LOCAL.origin);
  s.tick(5 * 60_000 + 1);
  expect((await s.call("/api/auth/login/verify", LOCAL, { response: answer })).status).toBe(400);

  const o2 = await s.call("/api/auth/login/options", LOCAL, {});
  const a2 = key.get(o2.body, LOCAL.origin);
  expect((await s.call("/api/auth/login/verify", LOCAL, { response: a2 })).status).toBe(200);
  expect((await s.call("/api/auth/login/verify", LOCAL, { response: a2 })).status).toBe(400);

  const nouv = softKey({ uv: false });
  const s2 = setup();
  expect((await s2.register(nouv, LOCAL)).status).toBe(400);
});

test("sessions end after 7 days", async () => {
  const s = setup();
  const c = (await s.register(softKey(), LOCAL)).cookie;
  s.tick(7 * 86_400_000 + 1);
  expect((await s.call("/api/secret", LOCAL, undefined, c)).status).toBe(401);
});

test("a body that is not JSON, or a garbled answer, is a plain 'no such request'", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "ks-auth-")), "passkeys.json");
  const auth = createAuth({ file, localOrigins: ["http://localhost:8787"] }); // the real clock
  const app = new Hono();
  app.use("/api/*", auth.guard);
  auth.routes(app);
  const raw = (path: string, body: string) => app.request(path, { method: "POST", headers: { ...LOCAL, "content-type": "application/json" }, body });
  expect((await raw("/api/auth/register/verify", "{not json")).status).toBe(400);
  expect((await raw("/api/auth/login/verify", "{not json")).status).toBe(400);
  expect((await raw("/api/auth/login/verify", JSON.stringify({ response: { response: { clientDataJSON: "%%%" } } }))).status).toBe(400);
  const o = await raw("/api/auth/register/options", "{not json");
  expect(o.status).toBe(200);
  expect(((await o.json()) as any).rp.id).toBe("localhost");
});

test("a signed-in device adding one more passkey on its own name is told which keys it already has", async () => {
  const s = setup(), key = softKey();
  const c = (await s.register(key, LOCAL)).cookie;
  const o = await s.call("/api/auth/register/options", LOCAL, {}, c);
  expect(o.status).toBe(200);
  expect(o.body.excludeCredentials).toHaveLength(1);
});
