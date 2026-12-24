import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { SHOTS, type Shot, guidePicturesRoute, takeShot, touchScript } from "./guide-pictures";
import { fakeChromium } from "./fake-chromium";

const chromium = fakeChromium();

test("takeShot taps, rings and photographs the page as a phone; a missing button is an error", async () => {
  const b = await takeShot({ url: "https://example.test/", click: "Rozpocznij", mark: "Dalej" }, { chromium, wait: 0 }, 16);
  expect(new TextDecoder().decode(b)).toBe("JPEG");
  expect(new TextDecoder().decode(await takeShot({ url: "https://example.test/" }, { chromium, wait: 0 }, 0))).toBe("JPEG");
  await expect(takeShot({ url: "https://example.test/", click: "missing" }, { chromium, wait: 0 }, 0)).rejects.toThrow("nie ma „missing” na https://example.test/");
});

test("touchScript finds the smallest visible element with that text, then taps or rings it", () => {
  const els: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const el = (text: string, kids: any[] = [], shown = true) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const e = { textContent: text, style: {} as Record<string, string>, clicked: 0, scrolled: 0, click() { e.clicked++; },
      scrollIntoView() { e.scrolled++; }, getClientRects: () => (shown ? [1] : []), contains: (o: unknown) => kids.includes(o) };
    els.push(e);
    return e;
  };
  const inner = el("Rozpocznij"), outer = el("Rozpocznij", [inner]);
  el("Rozpocznij", [], false);
  (globalThis as any).document = { querySelectorAll: () => els }; // eslint-disable-line @typescript-eslint/no-explicit-any
  expect((0, eval)(touchScript("^rozpocznij$", "click"))).toBe("ok");
  expect([inner.clicked, outer.clicked]).toEqual([1, 0]);
  expect((0, eval)(touchScript("rozpocznij", "mark"))).toBe("ok");
  expect([inner.style.outline, inner.scrolled]).toEqual(["4px solid #d00000", 1]);
  expect((0, eval)(touchScript("Dalej", "mark"))).toBe("none");
  delete (globalThis as any).document; // eslint-disable-line @typescript-eslint/no-explicit-any
});

function app(shoot: (s: Shot) => Promise<Uint8Array>, now = () => Date.now()) {
  const dir = join(mkdtempSync(join(tmpdir(), "guides-")), "guides"), h = new Hono();
  guidePicturesRoute(h, { dir, shoot, now });
  return { h, dir };
}

test("GET /api/guides/<name>: taken once on the first ask (one shot for two asks at once), then from the folder", async () => {
  const shots: string[] = [];
  const a = app(async (s) => (shots.push(s.url), await Bun.sleep(5), new TextEncoder().encode("JPEG1")));
  const [r1, r2] = await Promise.all([a.h.request("/api/guides/ceidg-start"), a.h.request("/api/guides/ceidg-start")]);
  expect([r1.status, r1.headers.get("content-type"), r1.headers.get("cache-control"), await r1.text(), await r2.text()])
    .toEqual([200, "image/jpeg", "no-store", "JPEG1", "JPEG1"]);
  expect(shots).toEqual([SHOTS["ceidg-start"]!.url]);
  expect(readFileSync(join(a.dir, "ceidg-start.jpg"), "utf8")).toBe("JPEG1");
  expect(await (await a.h.request("/api/guides/ceidg-start")).text()).toBe("JPEG1");
  expect(shots).toHaveLength(1);
  const none = await a.h.request("/api/guides/nope");
  expect([none.status, await none.json()]).toEqual([404, { error: "Nie ma takiego obrazka." }]);
  expect((await a.h.request("/api/guides/toString")).status).toBe(404);
});

test("a week-old photo is given at once and taken again behind; a failed shot is a 502", async () => {
  let n = 0;
  const a = app(async () => new TextEncoder().encode(`JPEG${++n}`));
  await a.h.request("/api/guides/ceidg-login");
  const old = new Date(Date.now() - 8 * 24 * 3600 * 1000);
  utimesSync(join(a.dir, "ceidg-login.jpg"), old, old);
  expect(await (await a.h.request("/api/guides/ceidg-login")).text()).toBe("JPEG1");
  await Bun.sleep(5);
  expect(readFileSync(join(a.dir, "ceidg-login.jpg"), "utf8")).toBe("JPEG2");
  const bad = app(async () => { throw new Error("Chromium nie ruszył"); });
  const r = await bad.h.request("/api/guides/ceidg-start");
  expect([r.status, await r.json()]).toEqual([502, { error: "Nie udało się zrobić zdjęcia strony (Chromium nie ruszył)." }]);
  expect(existsSync(join(bad.dir, "ceidg-start.jpg"))).toBe(false);
  // A week-old photo whose new shot fails: the old one still shows.
  mkdirSync(bad.dir, { recursive: true });
  writeFileSync(join(bad.dir, "ceidg-start.jpg"), "OLD");
  utimesSync(join(bad.dir, "ceidg-start.jpg"), old, old);
  expect(await (await bad.h.request("/api/guides/ceidg-start")).text()).toBe("OLD");
});

test("warm: every missing or week-old photo is taken at start, one after another; one that fails is left for next time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guides-warm-")), h = new Hono(), shots: string[] = [];
  writeFileSync(join(dir, "ceidg-start.jpg"), "FRESH");
  writeFileSync(join(dir, "ceidg-login.jpg"), "OLD");
  utimesSync(join(dir, "ceidg-login.jpg"), new Date(0), new Date(0));
  await guidePicturesRoute(h, { dir, warm: 3600_000,
    shoot: async (s) => { if (s.url === SHOTS["mbank-start"]!.url) throw new Error("down"); return shots.push(s.url), new TextEncoder().encode("NEW"); } });
  expect(shots).toHaveLength(Object.keys(SHOTS).length - 2);
  expect(readFileSync(join(dir, "ceidg-start.jpg"), "utf8")).toBe("FRESH");
  expect(readFileSync(join(dir, "ceidg-login.jpg"), "utf8")).toBe("NEW");
  expect(existsSync(join(dir, "mbank-start.jpg"))).toBe(false);
  expect(guidePicturesRoute(new Hono(), { dir })).toBeUndefined();
});
