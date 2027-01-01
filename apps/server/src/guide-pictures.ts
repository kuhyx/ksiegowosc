// GET /api/guides/<name>: the photos in the step-by-step guides (steps.ts Guide): public pages (CEIDG's, the
// bank's) as a phone shows them, taken by a headless Chromium (cdp.ts), with what you tap ringed in red. Taken the
// first time one is asked for, kept in a folder, taken again in the background when a week old, so a site's new
// look shows up by itself. With `warm`, the server takes every missing or week-old one by itself at start and then
// every `warm` ms, one after another, so the app is never kept waiting for a browser (8 to 20 s a photo) but gets
// the file at once. Never kept in git. Session only.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { MBANK_FORM } from "./bank-guide";
import { type PageOpts, type Send, evaluate, withPage } from "./cdp";
import { helpPage, PROVIDER } from "@ksiegowosc/provider-export/provider";

/** A page to photograph: first tap the element whose text matches `click` (to reach a page with no address of its
 * own), then ring the one matching `mark` and scroll it into view. Both are case-blind regular expressions. */
export interface Shot { url: string; click?: string; mark?: string }

/** Which help articles of the provider to show, and what to ring on them, is the PC's own setting: provider.json
 * "articles" (name to article id) and "marks" (name to text on the page). Without them, made-up examples. */
const own = PROVIDER as typeof PROVIDER & { articles?: Record<string, string>; marks?: Record<string, string> };
export const article = (name: string, example: string): string => helpPage(own.articles?.[name] ?? example);
const provider = (name: string, id: string, mark: string): Shot => ({ url: article(name, id), mark: own.marks?.[name] ?? mark });

export const SHOTS: Record<string, Shot> = {
  "ceidg-start": { url: "https://www.biznes.gov.pl/pl/e-uslugi/00_0737_00", mark: "^\\s*Rozpocznij\\s*$" },
  "ceidg-login": { url: "https://www.biznes.gov.pl/pl/e-uslugi/00_0737_00", click: "^\\s*Rozpocznij\\s*$", mark: "^\\s*Aplikacja mObywatel" },
  "mbank-start": { url: MBANK_FORM, click: "^\\s*Tak, jestem\\s*$", mark: "^\\s*zaloguj się\\s*$" },
  // Leaving the provider (leave-guides.ts) and the new account on invoices (bank-switch-guides.ts): the provider's own help
  // pages, with the path or the button you need ringed.
  "provider-cancel": provider("cancel", "1001", "rezygnacj"),
  "provider-opl1": provider("opl1", "1002", "Odwołaj"),
  "provider-bank-close": provider("bankClose", "1003", "zamknięcie konta"),
  "provider-bank-add": provider("bankAdd", "1004", "nowe konto"),
  "provider-bank-default": provider("bankDefault", "1005", "konto domyślne"),
  "provider-close": provider("close", "1006", "Zamykanie konta"),
  // The first invoice on ryczałt (rate-guide.ts).
  "provider-form": provider("form", "1007", "wprowadzi dla Ciebie"),
  "provider-rate": provider("rate", "1008", "W polu Stawka ryczałtu"),
  "provider-rate-fix": provider("rateFix", "1009", "Edytuj"),
  "eus-start": { url: "https://www.podatki.gov.pl/e-urzad-skarbowy/", click: "^\\s*Odrzuć", mark: "Zaloguj się do eUrzędu" },
  "ezus-start": { url: "https://www.zus.pl/portal/logowanie.npi", click: "^\\s*Odrzuć opcjonalne\\s*$", mark: "^\\s*Zaloguj się do eZUS\\s*$" },
  "ksef-start": { url: "https://ap.ksef.mf.gov.pl/", click: "^\\s*Rozumiem\\s*$", mark: "^\\s*Zaloguj przez login\\.gov\\.pl\\s*$" },
};

const WEEK = 7 * 24 * 3600 * 1000;

/** The script that finds the smallest visible element whose text matches `re`, then taps it or rings it. */
export const touchScript = (re: string, how: "click" | "mark") => `(() => {
  const re = new RegExp(${JSON.stringify(re)}, "i");
  const all = [...document.querySelectorAll("a, button, label, h1, h2, h3, li, p, span, div")]
    .filter((e) => re.test(e.textContent || "") && e.getClientRects().length);
  const el = all.find((e) => !all.some((o) => o !== e && e.contains(o)));
  if (!el) return "none";
  ${how === "click" ? "el.click();" : `el.style.outline = "4px solid #d00000"; el.style.outlineOffset = "3px";
  el.scrollIntoView({ block: "center" });`}
  return "ok";
})()`;

/** Photographs `s` as a 412-pixel-wide phone screen (JPEG). */
export async function takeShot(s: Shot, o: PageOpts = {}, settle = 8000): Promise<Uint8Array> {
  return withPage(s.url, async (send: Send) => {
    await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    if (s.click) {
      if (await evaluate(send, touchScript(s.click, "click")) === "none") throw new Error(`nie ma „${s.click}” na ${s.url}`);
      await Bun.sleep(settle);
    }
    if (s.mark) await evaluate(send, touchScript(s.mark, "mark"));
    await Bun.sleep(settle / 16);
    const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
    return new Uint8Array(Buffer.from(String(r.data), "base64"));
  }, o);
}

export interface GuidePicturesDeps { dir: string; shoot?: (s: Shot) => Promise<Uint8Array>; now?: () => number; warm?: number }

/** The route; with `x.warm`, the first round of taking the missing photos (its promise, for the tests). */
export function guidePicturesRoute(app: Hono, x: GuidePicturesDeps): Promise<void> | undefined {
  const shoot: (s: Shot) => Promise<Uint8Array> = x.shoot ?? takeShot, now = x.now ?? Date.now;
  const taking = new Map<string, Promise<Uint8Array>>();
  const take = (name: string) => {
    const was = taking.get(name);
    if (was) return was;
    const p = shoot(SHOTS[name]!).then((b) => {
      mkdirSync(x.dir, { recursive: true });
      writeFileSync(join(x.dir, `${name}.jpg`), b);
      return b;
    }).finally(() => taking.delete(name));
    taking.set(name, p);
    return p;
  };
  const stale = (file: string) => !existsSync(file) || now() - statSync(file).mtimeMs > WEEK;
  const warm = async () => {
    for (const name of Object.keys(SHOTS)) if (stale(join(x.dir, `${name}.jpg`))) await take(name).catch(() => undefined);
  };
  app.get("/api/guides/:name", async (c) => {
    const name = c.req.param("name"), file = join(x.dir, `${name}.jpg`);
    if (!Object.hasOwn(SHOTS, name)) return c.json({ error: "Nie ma takiego obrazka." }, 404);
    c.header("Cache-Control", "no-store");
    if (existsSync(file)) {
      if (stale(file)) take(name).catch(() => undefined);
      return c.body(readFileSync(file), 200, { "Content-Type": "image/jpeg" });
    }
    try {
      return c.body(Buffer.from(await take(name)), 200, { "Content-Type": "image/jpeg" });
    } catch (e) {
      return c.json({ error: `Nie udało się zrobić zdjęcia strony (${(e as Error).message}).` }, 502);
    }
  });
  if (!x.warm) return undefined;
  setInterval(warm, x.warm).unref();
  return warm();
}
