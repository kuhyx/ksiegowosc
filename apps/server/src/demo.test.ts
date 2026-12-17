// The demo server: its made-up HOME, every screen's route answering on it after the demo sign-in, and its entry
// (the re-run in a temp HOME, fetch switched off) with a fake spawn and serve. No port is opened, nothing is fetched.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { DEMO_PORT, demo, demoParts, spawnBun } from "./demo";
import { DEMO_NIP, DEMO_PESEL, demoMonths, demoPdf } from "./demo-data";

const tmp = mkdtempSync(join(tmpdir(), "ks-demo-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const TODAY = "2026-12-10";
const ORIGIN = `http://localhost:${DEMO_PORT}`;

test("the months: from the firm's start to the last whole month", () => {
  expect(demoMonths("2025-11-01", "2026-02-03")).toEqual([[2025, 11], [2025, 12], [2026, 1]]);
  expect(demoMonths("2026-02-01", "2026-02-28")).toEqual([]);
});

test("a demo PDF is a real one: poppler reads its lines", () => {
  const f = join(tmp, "x.pdf");
  writeFileSync(f, demoPdf(["Hello (DEMO)", "a\\b"]));
  const r = spawnSync("pdftotext", [f, "-"], { encoding: "utf8" });
  expect(r.stdout).toContain("Hello DEMO");
  expect(r.stdout).toContain("ab");
});

test("the demo HOME must hold no books: it never writes over a real one", () => {
  const full = join(tmp, "full");
  mkdirSync(join(full, ".local/share/ksiegowosc"), { recursive: true });
  expect(() => demoParts(full, TODAY)).toThrow("must hold no .local/share/ksiegowosc");
  mkdirSync(join(full, ".config/ksiegowosc"), { recursive: true });
  expect(() => demoParts(full, TODAY)).toThrow("must hold no .config/ksiegowosc");
});

test("demo sign-in, then every screen's route answers on the made-up books", async () => {
  const home = join(tmp, "home");
  const { src, auth, opts } = demoParts(home, TODAY);
  expect(auth).toMatchObject({ demo: true, publicHost: "", localOrigins: [ORIGIN], android: undefined });
  expect(opts.web).toEndWith("apps/app/build/web-demo");
  expect(opts.guides!.warm).toBeUndefined(); // the demo opens no site by itself
  expect(await opts.ask!("Ile ZUS?", [])).toMatchObject({ model: "demo", answer: expect.stringContaining("„Ile ZUS?”") });
  const app = createApp({ ...src, today: () => TODAY }, createAuth(auth), opts);
  const call = async (path: string, init: RequestInit = {}, cookie = "") => {
    const r = await app.request(`${ORIGIN}${path}`, {
      ...init, headers: { host: `localhost:${DEMO_PORT}`, origin: ORIGIN, "content-type": "application/json", cookie },
    });
    return { status: r.status, text: await r.text(), cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" };
  };
  expect((await call("/api/books")).status).toBe(401);
  const s = await call("/api/auth/demo", { method: "POST", body: "{}" });
  expect(s.status).toBe(200);
  expect(s.cookie).toStartWith("ks_sid=");
  expect(existsSync(join(home, ".config/ksiegowosc/sessions.json"))).toBe(true); // kept in the demo HOME
  for (const path of ["/api/books", "/api/due", "/api/pay", "/api/check", "/api/gate", "/api/forms", "/api/balance", "/api/files", "/api/dra", "/api/taxes"]) {
    const r = await call(path, {}, s.cookie);
    expect([path, r.status, r.status === 200 ? "" : r.text]).toEqual([path, 200, ""]);
    expect(r.text).not.toContain(DEMO_PESEL);
  }
  const books = JSON.parse((await call("/api/books", {}, s.cookie)).text);
  expect(JSON.stringify(books)).toContain("Example Client Ltd");
  const files = JSON.parse((await call("/api/files", {}, s.cookie)).text);
  expect(JSON.stringify(files)).toContain("umowa-demo.pdf");
  expect(JSON.parse(readFileSync(join(home, ".config/ksiegowosc/company.json"), "utf8")).nip).toBe(DEMO_NIP);
});

test("the entry runs itself again in a fresh temp HOME, then removes it", async () => {
  let seen: { cmd: string[]; home: string; there: boolean } | undefined;
  const sigints = process.listeners("SIGINT").length;
  const code = await demo({
    env: { HOME: "/home/someone", PATH: "/bin" },
    spawn: async (cmd, env) => {
      (process.listeners("SIGINT").at(-1) as () => void)(); // Ctrl-C while the child runs: this one just waits
      seen = { cmd, home: env.HOME!, there: existsSync(env.HOME!) && env.KSIEGOWOSC_DEMO_HOME === env.HOME };
      return 3;
    },
  });
  expect(code).toBe(3);
  expect(seen!.cmd[1]).toEndWith("apps/server/src/demo.ts");
  expect(seen!.home).toStartWith(join(tmpdir(), "ksiegowosc-demo-"));
  expect(seen!.there).toBe(true);
  expect(existsSync(seen!.home)).toBe(false);
  expect(process.listeners("SIGINT")).toHaveLength(sigints);
});

test("inside its HOME: fetch is off, the demo books are made, it listens on 127.0.0.1:8788", async () => {
  const home = join(tmp, "inside"), g = { fetch: undefined as unknown }, lines: string[] = [];
  let at: { hostname: string; port: number } | undefined;
  const code = await demo({
    env: { HOME: home, KSIEGOWOSC_DEMO_HOME: home }, global: g, log: (l) => lines.push(l),
    serve: (o) => { at = { hostname: o.hostname, port: o.port }; return {}; },
  });
  expect(code).toBe(0);
  expect(at).toEqual({ hostname: "127.0.0.1", port: DEMO_PORT });
  await expect((g.fetch as () => Promise<unknown>)()).rejects.toThrow("reaches no network");
  expect(readdirSync(join(home, ".local/share/ksiegowosc/provider"))).toHaveLength(1);
  expect(lines[0]).toContain("http://localhost:8788");
});

test("the real spawn gives the child's exit code and hands it the env", async () => {
  expect(await spawnBun(["/bin/sh", "-c", 'exit "$CODE"'], { CODE: "4" })).toBe(4);
});
