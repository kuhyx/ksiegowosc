// GET /bank/callback: the bank sends the browser back here after the PSD2 login (`ksiegowosc bank link`, docs/bank.md).
// Outside /api: the bank's redirect carries no passkey. It takes the code only for the link that was started
// (eb-pending.json holds its random state and a 15 minute end). The CLI picks it up from eb-callback.json; a link
// the phone started (by: "phone", bank-link-route.ts) is finished here, and the page says how it went, in Polish.
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { acceptCallback } from "@ksiegowosc/bank/enable";

const esc = (s: string) => s.replace(/[<>&]/g, "");
const page = (msg: string) => `<!doctype html><meta charset="utf-8"><title>ksiegowosc</title><p style="font:1.2em sans-serif">${msg}</p>`;

export function bankCallback(app: Hono, dir: string, now = () => Date.now(), finish?: (code: string) => Promise<{ ok: boolean; msg: string }>): void {
  app.get("/bank/callback", async (c) => {
    const pending = join(dir, "eb-pending.json");
    const p = existsSync(pending) ? JSON.parse(readFileSync(pending, "utf8")) : undefined;
    const q = c.req.query();
    const r = acceptCallback(p, q, now());
    if (!r) return c.html(page("No bank link is waiting here. Run <code>ksiegowosc bank link</code> on the PC."), 400);
    if (p.by === "phone" && finish) {
      rmSync(pending, { force: true });
      if (!r.code) return c.html(page(`Bank odmówił: ${esc(String(r.error))}. Spróbuj jeszcze raz w aplikacji.`));
      const f = await finish(r.code);
      return c.html(page(f.ok ? "Bank połączony. Wróć do aplikacji Księgowość." : `Nie udało się: ${esc(f.msg)}`), f.ok ? 200 : 502);
    }
    const out = join(dir, "eb-callback.json");
    writeFileSync(out, JSON.stringify({ state: q.state, ...r }), { mode: 0o600 });
    chmodSync(out, 0o600);
    rmSync(pending, { force: true });
    return c.html(page(r.code ? "linked: go back to the terminal." : `The bank said no: ${esc(String(r.error))}`));
  });
}
