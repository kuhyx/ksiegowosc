// The server's own copy of the page: files, the index.html fallback, no way out of dist, /api untouched.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { serveWeb } from "./static";

const base = mkdtempSync(join(tmpdir(), "ks-web-"));
const dist = join(base, "dist");
mkdirSync(join(dist, "assets"), { recursive: true });
writeFileSync(join(dist, "index.html"), "<html>INDEX</html>");
writeFileSync(join(dist, "assets/app-1.js"), "console.log(1)");
writeFileSync(join(dist, "canvaskit.wasm"), "\0asm");
writeFileSync(join(base, "secret.txt"), "SECRET");

const app = new Hono();
serveWeb(app, dist);
app.get("/api/x", (c) => c.json({ api: true }));
const get = async (p: string) => { const r = await app.request(p); return { status: r.status, text: await r.text(), h: r.headers }; };

test("files, then index.html for app paths", async () => {
  expect((await get("/")).text).toBe("<html>INDEX</html>");
  const js = await get("/assets/app-1.js");
  expect(js.text).toBe("console.log(1)");
  expect(js.h.get("cache-control")).toBe("no-cache"); // Flutter's names carry no hash
  expect((await get("/canvaskit.wasm")).h.get("content-type")).toBe("application/wasm");
  expect((await get("/due/2026-11")).text).toBe("<html>INDEX</html>");
});

test("nothing outside dist", async () => {
  for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/%2e%2e/%2e%2e/secret.txt"]) {
    expect((await get(p)).text).not.toContain("SECRET");
  }
});

test("/api is not the page, and headers lock the page down", async () => {
  expect((await get("/api/x")).text).toBe('{"api":true}');
  expect((await get("/api/nope")).status).toBe(404);
  const h = (await get("/")).h;
  expect(h.get("content-security-policy")).toContain("default-src 'self'");
  expect(h.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(h.get("content-security-policy")).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(h.get("content-security-policy")).not.toContain("'unsafe-eval'");
  expect(h.get("content-security-policy")).not.toContain("https:"); // no CDN: all files come from this server
  expect(h.get("x-frame-options")).toBe("SAMEORIGIN");
});
