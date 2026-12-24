// GET /bank/callback: the bank sends the browser back here after the PSD2 login (`ksiegowosc bank link`, docs/bank.md).
// Outside /api: the bank's redirect carries no passkey. It takes the code only for the link that was started
// (eb-pending.json holds its random state and a 15 minute end). The CLI picks it up from eb-callback.json; a link
// the phone started (by: "phone", bank-link-route.ts) is finished here, and the page says how it went, in Polish.
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import type { Hono } from "hono";
import { acceptCallback } from "@ksiegowosc/bank/enable";

const esc = (s: string) => s.replace(/[<>&]/g, "");
const page = (msg: string) => `<!doctype html><meta charset="utf-8"><title>ksiegowosc</title><p style="font:1.2em sans-serif">${msg}</p>`;

/** The second link, Revolut (tools/bank/src/revolut.ts): its own waiting mark, its own login start behind a secret in the address. */
export interface RevolutDeps {
  token(): string;
  start(): Promise<string>;
  finish(code: string): Promise<{ ok: boolean; msg: string }>;
}

export function bankCallback(app: Hono, dir: string, now = () => Date.now(), finish?: (code: string) => Promise<{ ok: boolean; msg: string }>, revolut?: RevolutDeps): void {
  // GET /bank/revolut/start?k=TOKEN: the one link you open (phone or PC); it starts the login at Revolut and sends you there.
  if (revolut) app.get("/bank/revolut/start", async (c) => {
    const k = c.req.query("k") ?? "", t = revolut.token();
    if (!k || k.length !== t.length || !timingSafeEqual(Buffer.from(k), Buffer.from(t))) return c.html(page("Zły link."), 403);
    try {
      return c.redirect(await revolut.start(), 302);
    } catch (e) {
      return c.html(page(`Nie udało się zacząć: ${esc((e as Error).message.slice(0, 200))}`), 502);
    }
  });
  app.get("/bank/callback", async (c) => {
    const rvPending = join(dir, "eb-revolut-pending.json");
    const pending = join(dir, "eb-pending.json"), q = c.req.query();
    const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined);
    const rv = read(rvPending), rvR = rv && acceptCallback(rv, q, now());
    if (rvR) { // Revolut's own waiting mark matched: the server finishes it ("revolut") or the waiting command does ("cli")
      rmSync(rvPending, { force: true });
      if (rv.by === "revolut" && revolut) {
        if (!rvR.code) return c.html(page(`Revolut odmówił: ${esc(String(rvR.error))}. Spróbuj jeszcze raz.`));
        const f = await revolut.finish(rvR.code);
        return c.html(page(f.ok ? "Revolut połączony. Wróć do aplikacji." : `Nie udało się: ${esc(f.msg)}`), f.ok ? 200 : 502);
      }
      const out = join(dir, "eb-revolut-callback.json");
      writeFileSync(out, JSON.stringify({ state: q.state, ...rvR }), { mode: 0o600 });
      chmodSync(out, 0o600);
      return c.html(page(rvR.code ? "Revolut linked: go back to the terminal." : `Revolut said no: ${esc(String(rvR.error))}`));
    }
    const p = read(pending);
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
