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
// WCAG 3.1.1, 3.1.2 and 1.4.10: the page names its language (the terminal's words are English) and fits a phone.
const page = (msg: string, lang = "pl") =>
  `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Księgowość</title><p style="font:1.2em sans-serif;overflow-wrap:anywhere">${msg}</p></html>`;

/** A side link, Revolut or PKO (tools/bank/src/side.ts): its own waiting mark, its own login start behind a secret in the address. */
export interface SideDeps {
  key: string;
  name: string;
  token(): string;
  start(): Promise<string>;
  finish(code: string): Promise<{ ok: boolean; msg: string }>;
}

export function bankCallback(app: Hono, dir: string, now = () => Date.now(), finish?: (code: string) => Promise<{ ok: boolean; msg: string }>, sides: SideDeps[] = []): void {
  // GET /bank/KEY/start?k=TOKEN: the one link you open (phone or PC); it starts the login at that bank and sends you there.
  for (const side of sides) app.get(`/bank/${side.key}/start`, async (c) => {
    const k = c.req.query("k") ?? "", t = side.token();
    if (!k || k.length !== t.length || !timingSafeEqual(Buffer.from(k), Buffer.from(t))) return c.html(page("Zły link."), 403);
    try {
      return c.redirect(await side.start(), 302);
    } catch (e) {
      return c.html(page(`Nie udało się zacząć: ${esc((e as Error).message.slice(0, 200))}`), 502);
    }
  });
  app.get("/bank/callback", async (c) => {
    const pending = join(dir, "eb-pending.json"), q = c.req.query();
    const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined);
    for (const side of sides) { // a side link's own waiting mark matched: the server finishes it ("server") or the waiting command does ("cli")
      const mark = join(dir, `eb-${side.key}-pending.json`), m = read(mark), r = m && acceptCallback(m, q, now());
      if (!r) continue;
      rmSync(mark, { force: true });
      if (m.by === "server") {
        if (!r.code) return c.html(page(`${side.name}: bank odmówił: ${esc(String(r.error))}. Spróbuj jeszcze raz.`));
        const f = await side.finish(r.code);
        return c.html(page(f.ok ? `${side.name}: połączono. Wróć do aplikacji.` : `Nie udało się: ${esc(f.msg)}`), f.ok ? 200 : 502);
      }
      const out = join(dir, `eb-${side.key}-callback.json`);
      writeFileSync(out, JSON.stringify({ state: q.state, ...r }), { mode: 0o600 });
      chmodSync(out, 0o600);
      return c.html(page(r.code ? `${side.name} linked: go back to the terminal.` : `${side.name} said no: ${esc(String(r.error))}`, "en"));
    }
    const p = read(pending);
    const r = acceptCallback(p, q, now());
    if (!r) return c.html(page("Nieaktualne: <code>ksiegowosc bank link</code>"), 400);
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
    return c.html(page(r.code ? "linked: go back to the terminal." : `The bank said no: ${esc(String(r.error))}`, "en"));
  });
}
