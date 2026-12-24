// The Android app: its passkeys name the app's signing key as origin, which counts on the public name only.
// Made-up host, key and fingerprint; a software key plays the phone.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { createAuth } from "./auth";
import { softKey } from "./test-softkey";

const PUB = "books.example.test";
const FP = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(":");
const APK = `android:apk-key-hash:${Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString("base64url")}`;
// The app sends our public origin itself (the CSRF check) and keeps the cookie; the reverse proxy adds forwarding headers.
const PHONE = { host: PUB, origin: `https://${PUB}`, "x-forwarded-for": "203.0.113.9" };
const LOCAL = { host: "localhost:8787", origin: "http://localhost:8787" };

function setup() {
  const file = join(mkdtempSync(join(tmpdir(), "ks-android-")), "passkeys.json");
  const auth = createAuth({ file, publicHost: PUB, localOrigins: [LOCAL.origin], android: { packages: ["com.example.books", "com.example.both"], certSha256: [FP] } });
  const app = new Hono();
  auth.assetLinks(app);
  app.use("/api/*", auth.guard);
  auth.routes(app);
  app.get("/api/secret", (c) => c.json({ ok: true }));
  const call = async (path: string, h: Record<string, string>, body?: unknown, cookie?: string) => {
    const r = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...h, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json().catch(() => null)) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] };
  };
  const register = async (key: ReturnType<typeof softKey>, h: Record<string, string>, origin: string, extra: object = {}, cookie?: string) => {
    const o = await call("/api/auth/register/options", h, extra, cookie);
    if (o.status !== 200) return o;
    return call("/api/auth/register/verify", h, { response: key.create(o.body, origin) }, cookie);
  };
  const login = async (key: ReturnType<typeof softKey>, h: Record<string, string>, origin: string) => {
    const o = await call("/api/auth/login/options", h, {});
    return call("/api/auth/login/verify", h, { response: key.get(o.body, origin) });
  };
  return { call, register, login };
}

test("assetlinks.json names the apps and their key, on the public name only", async () => {
  const s = setup();
  const r = await s.call("/.well-known/assetlinks.json", { host: PUB });
  expect(r.status).toBe(200);
  expect(r.body[0].relation).toContain("delegate_permission/common.get_login_creds");
  expect(r.body[0].target).toEqual({ namespace: "android_app", package_name: "com.example.books", sha256_cert_fingerprints: [FP] });
  expect(r.body[1]).toEqual({ ...r.body[0], target: { ...r.body[0].target, package_name: "com.example.both" } });
  expect((await s.call("/.well-known/assetlinks.json", { host: "localhost:8787" })).status).toBe(404);
});

test("the app adds its passkey with a code, then signs in with it", async () => {
  const s = setup(), pc = softKey(), phone = softKey();
  const first = await s.register(pc, LOCAL, LOCAL.origin);
  expect(first.status).toBe(200);
  const code = (await s.call("/api/auth/code", LOCAL, {}, first.cookie)).body.code;

  const added = await s.register(phone, PHONE, APK, { code });
  expect(added.status).toBe(200);
  expect((await s.call("/api/secret", PHONE, undefined, added.cookie)).body).toEqual({ ok: true });

  const back = await s.login(phone, PHONE, APK);
  expect(back.status).toBe(200);
  expect((await s.call("/api/auth/status", PHONE, undefined, back.cookie)).body.signedIn).toBe(true);
});

test("the app's key does not count on this PC's name, and a stranger's key never does", async () => {
  const s = setup(), pc = softKey();
  const first = await s.register(pc, LOCAL, APK); // origin android:... on localhost
  expect(first.status).toBe(400);
  const ok = await s.register(pc, LOCAL, LOCAL.origin);
  const code = (await s.call("/api/auth/code", LOCAL, {}, ok.cookie)).body.code;
  const other = `android:apk-key-hash:${Buffer.alloc(32, 7).toString("base64url")}`;
  expect((await s.register(softKey(), PHONE, other, { code })).status).toBe(400);
});

test("the public name never adds the first passkey, and POSTs still need our origin", async () => {
  const s = setup();
  expect((await s.register(softKey(), PHONE, APK)).status).toBe(403);
  expect((await s.call("/api/auth/login/options", { host: PUB }, {})).status).toBe(403);
});

test("with no passkey yet, this PC can make a code, so the phone can be the first device", async () => {
  const s = setup(), phone = softKey();
  expect((await s.call("/api/auth/code", PHONE, {})).status).toBe(401); // never from outside
  expect((await s.call("/api/auth/code", { ...LOCAL, "x-forwarded-for": "203.0.113.9" }, {})).status).toBe(401);
  const code = (await s.call("/api/auth/code", LOCAL, {})).body.code;
  const added = await s.register(phone, PHONE, APK, { code });
  expect(added.status).toBe(200);
  expect((await s.call("/api/auth/code", LOCAL, {})).status).toBe(401); // a passkey exists now: sign in first
  expect((await s.call("/api/auth/code", PHONE, {}, added.cookie)).status).toBe(200);
});
