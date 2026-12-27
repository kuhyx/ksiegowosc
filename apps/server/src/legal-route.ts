// The phone's copy of the legal library, so "Zapytaj" can check its cites with no PC (docs/agent.md, tools/legal-rag/src/copy.ts).
// Behind the guard like every other /api route: app.ts registers it after auth.guard.
import { existsSync } from "node:fs";
import type { Hono } from "hono";
import { type CopyInfo, legalCopy } from "@ksiegowosc/legal-rag/copy";

/** lib: legal.db. dir: where the copy is kept (~/.cache/ksiegowosc/legal-copy). notes: docs/legal. */
export interface LegalFiles { lib: string; dir: string; notes?: string }

export function legalRoute(app: Hono, files?: LegalFiles) {
  const copy = () => (files ? legalCopy(files.lib, files.dir, files.notes) : undefined);
  app.get("/api/legal", (c) => {
    try {
      const m = copy();
      if (!m) return c.json({ error: "no legal library yet" }, 404);
      return c.json({ sha256: m.sha256, size: m.size } satisfies CopyInfo);
    } catch (e) {
      console.error(`legal copy: ${(e as Error).message}`);
      return c.json({ error: (e as Error).message }, 500);
    }
  });
  app.get("/api/legal/:sha", (c) => {
    const sha = c.req.param("sha");
    const file = files && /^[0-9a-f]{64}$/.test(sha) ? `${files.dir}/${sha}.db` : "";
    if (!file || !existsSync(file)) return c.json({ error: "no such copy" }, 404);
    return new Response(Bun.file(file), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
  });
}
