// The Flutter web build (apps/app/build/web) from the server itself, so a tunnel needs to reach one port only (8787).
// The page holds no data: it is the same JS for everyone, and each /api call still needs the passkey session.
// Unknown paths outside /api get index.html; /api never falls through to it.
import { existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import type { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";

// Flutter needs 'wasm-unsafe-eval' to compile CanvasKit (no plain eval) and inline styles (it adds <style> tags).
// Nothing leaves this origin: --no-web-resources-cdn puts CanvasKit and Roboto into the build, so no Google CDN
// (a glyph outside Roboto shows as a box rather than calling fonts.gstatic.com).
const TYPES: Record<string, string> = { ".wasm": "application/wasm", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8" };

export function serveWeb(app: Hono, dist: string) {
  const root = resolve(dist);
  app.use("*", secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:"],
      styleSrc: ["'self'", "'unsafe-inline'"], // the engine adds its own <style> tags; scripts stay strict
      frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], objectSrc: ["'none'"],
    },
    strictTransportSecurity: "max-age=31536000",
    referrerPolicy: "no-referrer",
  }));
  app.get("*", async (c, next) => {
    if (c.req.path === "/api" || c.req.path.startsWith("/api/")) return next();
    if (!existsSync(root)) return c.text("no built page: run ./run.sh (it runs flutter build web in apps/app)", 503);
    const want = resolve(root, `.${decodeURIComponent(c.req.path)}`);
    const inside = want === root || want.startsWith(root + sep);
    const file = inside && want !== root ? Bun.file(want) : undefined;
    // Flutter's file names carry no hash, so every file must be checked again on each load.
    if (file && (await file.exists())) {
      const type = TYPES[extname(want)];
      return new Response(file, { headers: { "cache-control": "no-cache", ...(type ? { "content-type": type } : {}) } });
    }
    if (!inside) return c.text("not found", 404);
    return new Response(Bun.file(resolve(root, "index.html")), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  });
}
