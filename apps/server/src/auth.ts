// Passkey login (WebAuthn). Every /api route outside /api/auth needs a session; createApp mounts this guard first.
// Who may add a passkey:
//   - the first one: only from this PC (Host "localhost", no proxy or tunnel headers) and only while none exist;
//   - more (the phone): with a one-time code that a signed-in session makes (10 min, one use, 5 tries);
//     while none exist, this PC may make that code too, so the phone can be the first device.
// The RP ID is "localhost" on this PC, or the public name (KSIEGOWOSC_PUBLIC_HOST) that the Android app uses.
// The Android app proves who it is by its signing key: its passkeys carry origin android:apk-key-hash:<sha256>,
// accepted only on the public name, and /.well-known/assetlinks.json there tells Android the app may use that name.
// A passkey made on one name does not work on the other, so each device adds its own.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  type AuthenticationResponseJSON, type RegistrationResponseJSON, generateAuthenticationOptions,
  generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

export interface AuthConfig {
  file: string;              // passkeys.json (public keys only), mode 600
  publicHost?: string;       // the public HTTPS name (a reverse proxy); unset = this PC only
  localOrigins: string[];    // e.g. http://localhost:8787 (the server serves the page itself)
  android?: { packages: string[]; certSha256: string[] }; // signing cert SHA-256 fingerprints, "AB:CD:..." form
  /** sessions.json, mode 600: each session's hash and end, so a restart keeps you signed in. Unset = memory only. */
  sessions?: string;
  /** The made-up demo server only (demo.ts): POST /api/auth/demo signs in with no passkey. Never on the real one. */
  demo?: boolean;
  now?: () => number;
}
interface Passkey { id: string; publicKey: string; counter: number; transports?: string[]; rpID: string; name: string; created: string }
interface Store { userId: string; passkeys: Passkey[] }
interface Pending { kind: "register" | "login"; rpID: string; exp: number; code?: string }

const COOKIE = "ks_sid";
const SESSION_MS = 7 * 86_400_000, CHALLENGE_MS = 5 * 60_000, CODE_MS = 10 * 60_000, CODE_TRIES = 5;
const PROXY_HEADERS = ["cf-connecting-ip", "cf-ray", "x-forwarded-for", "x-forwarded-host", "x-real-ip", "forwarded"];
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

const rand = (n: number) => isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(n)));
const sha = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

export function createAuth(cfg: AuthConfig) {
  const now = cfg.now ?? Date.now;
  const origins = [...cfg.localOrigins, ...(cfg.publicHost ? [`https://${cfg.publicHost}`] : [])];
  const apkOrigins = (cfg.android?.certSha256 ?? []).map((f) =>
    `android:apk-key-hash:${isoBase64URL.fromBuffer(Uint8Array.from(f.split(":"), (h) => parseInt(h, 16)))}`);
  // What a passkey's clientDataJSON may name as its origin: the app's key only counts on the public name.
  const passkeyOrigins = (rpID: string) => (rpID !== "localhost" ? [...origins, ...apkOrigins] : origins);
  const pending = new Map<string, Pending>();
  let code: { value: string; exp: number; tries: number } | undefined;

  const load = (): Store => existsSync(cfg.file) ? JSON.parse(readFileSync(cfg.file, "utf8")) : { userId: rand(16), passkeys: [] };
  const save = (s: Store) => writePrivate(cfg.file, s);

  // key: sha256(token), so the file holds no token that would sign anyone in. A broken file signs everyone out.
  const sessions = new Map<string, { exp: number; rpID: string }>(readSessions(cfg.sessions, now()));
  const keepSessions = () => {
    if (!cfg.sessions) return;
    for (const [k, v] of sessions) if (v.exp <= now()) sessions.delete(k);
    writePrivate(cfg.sessions, Object.fromEntries(sessions));
  };

  const hostName = (c: Context) => (c.req.header("host") ?? "").replace(/:\d+$/, "").toLowerCase();
  const rpIDOf = (c: Context) => {
    const h = hostName(c);
    return h === "localhost" || (cfg.publicHost && h === cfg.publicHost.toLowerCase()) ? h : undefined;
  };
  const isLocal = (c: Context) => hostName(c) === "localhost" && !PROXY_HEADERS.some((h) => c.req.header(h) !== undefined);
  const session = (c: Context) => {
    const t = getCookie(c, COOKIE);
    const s = t ? sessions.get(sha(t)) : undefined;
    if (s && s.exp > now() && s.rpID === rpIDOf(c)) return s;
    if (t && sessions.delete(sha(t))) keepSessions();
    return undefined;
  };
  const startSession = (c: Context, rpID: string) => {
    const t = rand(32);
    sessions.set(sha(t), { exp: now() + SESSION_MS, rpID });
    keepSessions();
    setCookie(c, COOKIE, t, { httpOnly: true, sameSite: "Strict", path: "/", secure: rpID !== "localhost", maxAge: SESSION_MS / 1000 });
  };
  const take = (challenge: string, kind: Pending["kind"], rpID: string) => {
    const p = pending.get(challenge);
    pending.delete(challenge);
    for (const [k, v] of pending) if (v.exp <= now()) pending.delete(k);
    return p && p.kind === kind && p.rpID === rpID && p.exp > now() ? p : undefined;
  };
  const challengeOf = (r: { response?: { clientDataJSON?: string } }) => {
    try { return JSON.parse(isoBase64URL.toUTF8String(r.response?.clientDataJSON ?? "")).challenge as string; } catch { return ""; }
  };
  const checkCode = (given: unknown) => {
    if (!code || code.exp <= now() || typeof given !== "string") return false;
    if (given.toUpperCase().replace(/[\s-]/g, "") === code.value) return true;
    if (++code.tries >= CODE_TRIES) code = undefined;
    return false;
  };

  // Every /api route but /api/auth/* needs a session. POSTs must come from one of our own origins (CSRF).
  const guard: MiddlewareHandler = async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && !origins.includes(c.req.header("origin") ?? "")) {
      return c.json({ error: "bad origin" }, 403);
    }
    if (c.req.path.startsWith("/api/auth/") || session(c)) return next();
    return c.json({ error: "sign in first" }, 401);
  };

  // Public, no data: the package names and the signing key's fingerprint. Only on the public name.
  function assetLinks(app: Hono) {
    app.get("/.well-known/assetlinks.json", (c) => {
      if (!cfg.android || !cfg.publicHost || hostName(c) !== cfg.publicHost.toLowerCase()) return c.text("not found", 404);
      const certs = cfg.android.certSha256;
      return c.json(cfg.android.packages.map((name) => ({
        relation: ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
        target: { namespace: "android_app", package_name: name, sha256_cert_fingerprints: certs },
      })));
    });
  }

  function routes(app: Hono) {
    app.get("/api/auth/status", (c) => {
      const rpID = rpIDOf(c), n = load().passkeys.filter((p) => p.rpID === rpID).length;
      return c.json({ signedIn: !!session(c), passkeys: n, canAddFirst: isLocal(c) && load().passkeys.length === 0, host: rpID ?? null });
    });

    app.post("/api/auth/register/options", async (c) => {
      const rpID = rpIDOf(c);
      if (!rpID) return c.json({ error: "open the app at http://localhost (passkeys do not work on an IP address)" }, 400);
      const body = await c.req.json().catch(() => ({}));
      const store = load();
      const first = isLocal(c) && store.passkeys.length === 0;
      const viaCode = !first && !session(c) && checkCode(body.code);
      if (!first && !session(c) && !viaCode) return c.json({ error: "you need a code from a signed-in device" }, 403);
      if (viaCode) code = undefined; // one use
      const opts = await generateRegistrationOptions({
        rpName: "Księgowość", rpID, userName: "owner", userID: isoBase64URL.toBuffer(store.userId), attestationType: "none",
        excludeCredentials: store.passkeys.filter((p) => p.rpID === rpID).map((p) => ({ id: p.id, transports: p.transports })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      pending.set(opts.challenge, { kind: "register", rpID, exp: now() + CHALLENGE_MS });
      if (!existsSync(cfg.file)) save(store); // keep the userId we sent
      return c.json(opts);
    });

    app.post("/api/auth/register/verify", async (c) => {
      const rpID = rpIDOf(c);
      const body = (await c.req.json().catch(() => ({}))) as { response?: RegistrationResponseJSON; name?: string };
      const challenge = body.response ? challengeOf(body.response) : "";
      if (!rpID || !body.response || !take(challenge, "register", rpID)) return c.json({ error: "no such request (or too old)" }, 400);
      try {
        const v = await verifyRegistrationResponse({
          response: body.response, expectedChallenge: challenge, expectedOrigin: passkeyOrigins(rpID), expectedRPID: rpID, requireUserVerification: true,
        });
        if (!v.verified) return c.json({ error: "passkey not accepted" }, 400);
        const store = load(), k = v.registrationInfo.credential;
        store.passkeys.push({
          id: k.id, publicKey: isoBase64URL.fromBuffer(k.publicKey), counter: k.counter, transports: k.transports, rpID,
          name: String(body.name ?? "").slice(0, 60) || (c.req.header("user-agent") ?? "").slice(0, 60), created: new Date(now()).toISOString(),
        });
        save(store);
        startSession(c, rpID);
        return c.json({ ok: true });
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400);
      }
    });

    app.post("/api/auth/login/options", async (c) => {
      const rpID = rpIDOf(c);
      if (!rpID) return c.json({ error: "open the app at http://localhost (passkeys do not work on an IP address)" }, 400);
      const opts = await generateAuthenticationOptions({ rpID, userVerification: "required" });
      pending.set(opts.challenge, { kind: "login", rpID, exp: now() + CHALLENGE_MS });
      return c.json(opts);
    });

    app.post("/api/auth/login/verify", async (c) => {
      const rpID = rpIDOf(c);
      const body = (await c.req.json().catch(() => ({}))) as { response?: AuthenticationResponseJSON };
      const challenge = body.response ? challengeOf(body.response) : "";
      if (!rpID || !body.response || !take(challenge, "login", rpID)) return c.json({ error: "no such request (or too old)" }, 400);
      const store = load();
      const key = store.passkeys.find((p) => p.id === body.response!.id && p.rpID === rpID);
      if (!key) return c.json({ error: "unknown passkey" }, 401);
      try {
        const v = await verifyAuthenticationResponse({
          response: body.response, expectedChallenge: challenge, expectedOrigin: passkeyOrigins(rpID), expectedRPID: rpID, requireUserVerification: true,
          credential: { id: key.id, publicKey: isoBase64URL.toBuffer(key.publicKey), counter: key.counter, transports: key.transports },
        });
        if (!v.verified) return c.json({ error: "passkey not accepted" }, 401);
        key.counter = v.authenticationInfo.newCounter;
        save(store);
        startSession(c, rpID);
        return c.json({ ok: true });
      } catch (e) {
        return c.json({ error: (e as Error).message }, 401);
      }
    });

    app.post("/api/auth/logout", (c) => {
      const t = getCookie(c, COOKIE);
      if (t && sessions.delete(sha(t))) keepSessions();
      deleteCookie(c, COOKIE, { path: "/" });
      return c.json({ ok: true });
    });

    // A signed-in device makes a code; the new device types it in to add its own passkey.
    // A code needs a session, or (like the first passkey) a call from this PC while no passkey exists:
    // so the phone can be the first device when the PC's browser cannot keep passkeys (phone.sh prints it).
    app.post("/api/auth/code", (c) => {
      if (!session(c) && !(isLocal(c) && load().passkeys.length === 0)) return c.json({ error: "sign in first" }, 401);
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const value = Array.from(bytes, (b) => CODE_ABC[b % CODE_ABC.length]).join("");
      code = { value, exp: now() + CODE_MS, tries: 0 };
      return c.json({ code: `${value.slice(0, 4)}-${value.slice(4)}`, expires: new Date(code.exp).toISOString() });
    });
  }

  // The demo server's door (demo.ts): made-up books, so no passkey; the real server never sets cfg.demo.
  function demoRoute(app: Hono) {
    if (!cfg.demo) return;
    app.post("/api/auth/demo", (c) => {
      const rpID = rpIDOf(c);
      if (!rpID) return c.json({ error: "open the demo at http://localhost" }, 400);
      startSession(c, rpID);
      return c.json({ ok: true });
    });
  }

  return { guard, routes: (app: Hono) => (routes(app), demoRoute(app)), assetLinks };
}

/** Writes JSON readable by you alone (600, its folder 700), all at once: a crash leaves the old file. */
function writePrivate(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

/** The sessions kept in `file` that have not ended; none for no file or a broken one. */
export function readSessions(file: string | undefined, now: number): [string, { exp: number; rpID: string }][] {
  if (!file || !existsSync(file)) return [];
  try {
    const all = JSON.parse(readFileSync(file, "utf8")) as Record<string, { exp: number; rpID: string }>;
    return Object.entries(all).filter(([, v]) => typeof v?.exp === "number" && typeof v.rpID === "string" && v.exp > now);
  } catch {
    return [];
  }
}
export type Auth = ReturnType<typeof createAuth>;
