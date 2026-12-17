import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CheckState, EDO, adbOpen, adeChecker, boxUrl, checkAdeBox, letterFile, parseLetter, runAdeCheck } from "./ade-box-check";
import type { Send } from "./cdp";
import { fakeChromium } from "./fake-chromium";

/* eslint-disable @typescript-eslint/no-explicit-any */

const ADE = "AE:PL-11111-22222-ABCDE-23", BOX = boxUrl(ADE);
const ID1 = "PPSA-E-11111111-2222-3333-4444-555555555555", ID2 = "PPSA-E-22222222-2222-3333-4444-555555555555";
const ID3 = "PPSA-E-33333333-2222-3333-4444-555555555555", ID4 = "PPSA-E-44444444-2222-3333-4444-555555555555";
const WINDOW = (from: string, got = "01.07.2026 10:55") => `JAN KOWALSKI\nTemat\nZamknij okno dialogowe\nNadawca :\n${from} AE:PL-60379-78510-ADETH-21\n`
  + `Odbiorca:\nJAN KOWALSKI ${ADE}\nData utworzenia:\n22.06.2026 09:59\nData otrzymania:\n${got}\nData wysłania:\n22.06.2026 09:59\nPOWRÓT\nPOBIERZ`;

test("parseLetter reads sender, sent and opened from the letter's window; letterFile names its zip", () => {
  const l = parseLetter(ID1, "Skrzynka aktywna", WINDOW("Kancelaria Prezesa Rady Ministrów"));
  expect(l).toEqual({ id: ID1, from: "Kancelaria Prezesa Rady Ministrów", subject: "Skrzynka aktywna", sent: "2026-06-22 09:59", received: "2026-07-01 10:55" });
  expect(parseLetter(ID1, "X", "Nadawca :\nUrząd\nData utworzenia:\n02.01.2027 08:00")).toEqual({ id: ID1, from: "Urząd", subject: "X", sent: "2027-01-02 08:00" });
  expect(letterFile({ ...l, subject: "A/B: \"c\"" })).toBe("2026-06-22 Kancelaria Prezesa Rady Ministrów A B c PPSA-E-11111111.zip");
});

/** A made-up gov site: `url` is where the page is; `on` answers the expressions a test cares about. */
function site(start: string, on: (e: string, s: { url: string; events: any[]; dl: string }) => string | undefined, o: { noBrowserDl?: boolean } = {}) {
  const s = { url: "", events: [] as any[], dl: "", log: [] as string[], first: true };
  const send: Send = async (method, p: any = {}) => {
    s.log.push(method);
    if (method === "Page.navigate") s.url = s.first ? start : p.url;
    if (method === "Page.navigate") s.first = false;
    if (method === "Browser.setDownloadBehavior" && o.noBrowserDl) throw new Error("not here");
    if (method.endsWith("setDownloadBehavior")) s.dl = p.downloadPath;
    if (method !== "Runtime.evaluate") return {};
    const e: string = p.expression;
    return { result: { value: e === "location.href" ? s.url : on(e, s) ?? (e.startsWith("!!") ? false : "") } };
  };
  return { s, send };
}
const opts = (dir: string, states: CheckState[], phone = true) => ({ ade: ADE, documents: join(dir, "docs"), file: join(dir, "ade-box.json"),
  phone: (l: string) => (states.push({ at: "", state: "waiting", link: l }), phone), status: (x: CheckState) => states.push(x),
  now: () => new Date("2026-12-12T20:00:00Z"), sleep: async () => {} });

test("checkAdeBox: login.gov.pl, mObywatel on the phone, the firm's box from edoreczenia.gov.pl, then each letter opened and saved", async () => {
  const dir = mkdtempSync(join(tmpdir(), "adebox-")), states: CheckState[] = [];
  mkdirSync(join(dir, "docs/e-doreczenia"), { recursive: true });
  writeFileSync(join(dir, "docs/e-doreczenia", `old ${ID2.slice(0, 15)}.zip`), "z");
  let waits = 0, open = "";
  const { s, send } = site("https://login.gov.pl/start", (e, s) => {
    if (e.startsWith("!!")) return s.url.includes("login.mobywatel") ? "true" as any : undefined;
    if (e.includes(".click(), 1")) return void s.events.push({ method: "x" }, { params: { url: "https://a" } }, { params: { url: "mobywatel://app/q=1" } });
    if (e.includes("/Aplikacja mObywatel/") && s.url.includes("login.gov.pl")) return (s.url = "https://login.mobywatel.gov.pl/", "1");
    if (e.includes("/Przejdź do skrzynki/")) return (s.url = "https://konto.biznes.gov.pl/pl/moje-konto", "1");
    if (e.includes("Przejdź do wiadomości")) {
      return JSON.stringify([["Przejdź do wiadomości o temacie Temat Skrzynka aktywna\nNadawca KPRM", `/x/odebrane(modal:wiadomosci/${ID1})`],
        ["Przejdź do wiadomości o temacie Zwrot", `/x(modal:wiadomosci/${ID2})`], ["Przejdź do wiadomości o temacie Bez", "/x"], ["Przejdź do wiadomości o temacie Zwrot", `/y(${ID2})`],
        ["Przejdź do wiadomości o temacie Trzeci", `(${ID3})`], ["Przejdź do wiadomości o temacie Czwarty", `(${ID4})`]]);
    }
    if (e.includes("role=dialog")) return (open = s.url, WINDOW(s.url.includes(ID1) ? "KPRM" : "Urząd", s.url.includes(ID3) ? "" : "01.07.2026 10:55"));
    if (e.includes("Pobierz")) {
      if (open.includes(ID1)) writeFileSync(join(s.dl, `${ID1}.zip`), "zip");
      return open.includes(ID4) ? "" : "1";
    }
  });
  const real = send;
  const counting: Send = async (m, p: any) => {
    const r = await real(m, p);
    if (p?.expression === "location.href" && s.url.includes("login.mobywatel") && s.events.length && ++waits > 1) s.url = "https://edoreczenia.gov.pl/aplikacja";
    return r;
  };
  const box = await checkAdeBox(counting, s.events, opts(dir, states));
  expect(states.map((x) => x.state)).toEqual(["waiting", "waiting", "reading"]);
  expect(states[1]).toMatchObject({ link: "mobywatel://app/q=1", sent: true });
  expect(box.letters.map((l) => [l.id, l.from, l.subject, l.received, l.file])).toEqual([
    [ID1, "KPRM", "Skrzynka aktywna", "2026-07-01 10:55", "e-doreczenia/2026-06-22 KPRM Skrzynka aktywna PPSA-E-11111111.zip"],
    [ID2, "Urząd", "Zwrot", "2026-07-01 10:55", `e-doreczenia/old ${ID2.slice(0, 15)}.zip`],
    [ID3, "Urząd", "Trzeci", "2026-12-12 20:00", undefined], [ID4, "Urząd", "Czwarty", "2026-07-01 10:55", undefined]]);
  expect(JSON.parse(readFileSync(join(dir, "ade-box.json"), "utf8"))).toEqual(box);
  expect(box.at).toBe("2026-12-12");
  expect(readdirSync(join(dir, "docs/e-doreczenia")).length).toBe(2);
  expect(existsSync(s.dl)).toBe(false);
});

test("checkAdeBox: Zaloguj on biznes.gov.pl, the Page way to downloads, and where it gives up", async () => {
  const dir = mkdtempSync(join(tmpdir(), "adebox-")), states: CheckState[] = [];
  const a = site("https://www.biznes.gov.pl/pl", (e, s) => {
    if (e.includes("Zaloguj")) return (s.url = BOX + "?x", "1");
    if (e.includes("Przejdź do wiadomości")) return "[]";
  }, { noBrowserDl: true });
  expect((await checkAdeBox(a.send, a.s.events, opts(dir, states))).letters).toEqual([]);
  expect(a.s.log).toContain("Page.setDownloadBehavior");
  const shut = site(BOX, (e, s) => {
    if (e === "document.body.innerText") return "Nie posiadasz dostępu do tego folderu wiadomości!";
    if (e.includes("/Przejdź do skrzynki/") && s.url === EDO) return (s.url = BOX, "1");
  });
  await expect(checkAdeBox(shut.send, [], opts(dir, states))).rejects.toThrow("Skrzynka nie wpuszcza");
  expect(shut.s.log.filter((m) => m === "Page.navigate")).toHaveLength(2);
  const lost = site("https://example.test/", () => undefined);
  await expect(checkAdeBox(lost.send, [], opts(dir, states))).rejects.toThrow("Nie wiem, co dalej na https://example.test/");
  const loop = site("https://www.biznes.gov.pl/pl", (e) => (e.includes("Zaloguj") ? "1" : undefined));
  await expect(checkAdeBox(loop.send, [], opts(dir, states))).rejects.toThrow("Nie doszedłem do skrzynki");
  const app = (ev: any[]) => site("https://login.mobywatel.gov.pl/", (e, s) => (e.startsWith("!!") ? "true" as any : e.includes(".click(), 1") ? void s.events.push(...ev) : undefined));
  const nolink = app([]);
  await expect(checkAdeBox(nolink.send, nolink.s.events, opts(dir, states))).rejects.toThrow("nie dała linku");
  const slow = app([{ params: { url: "mobywatel://x" } }]);
  await expect(checkAdeBox(slow.send, slow.s.events, opts(dir, states, false))).rejects.toThrow("w 5 minut");
  expect(states.at(-1)).toMatchObject({ state: "waiting", sent: false });
});

test("adbOpen: true when adb took the link, false when it failed or is missing", () => {
  expect(adbOpen("mobywatel://x", "/bin/true")).toBe(true);
  expect(adbOpen("mobywatel://x", "/bin/false")).toBe(false);
  expect(adbOpen("mobywatel://x", "/nonexistent/adb")).toBe(false);
});

test("runAdeCheck drives a Chromium from a blank page (a fake one: each click seems to work, so it never gets there)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "adebox-"));
  await expect(runAdeCheck({ ...opts(dir, []), page: { chromium: fakeChromium(), wait: 0 } })).rejects.toThrow("Nie doszedłem do skrzynki");
});

test("adeChecker runs one check at a time in the background and keeps where it is", async () => {
  const now = () => new Date("2026-12-12T20:00:00Z");
  let finish: (v: any) => void = () => {}, fail: (e: Error) => void = () => {};
  const c = adeChecker((ade, status) => new Promise((res, rej) => {
    status({ at: "t", state: "waiting", link: `mobywatel://${ade}` });
    finish = res; fail = rej;
  }), now);
  expect(c.state()).toBeNull();
  c.start(ADE);
  expect(c.state()).toEqual({ at: "t", state: "waiting", link: `mobywatel://${ADE}` });
  expect(c.start("other").link).toBe(`mobywatel://${ADE}`);
  finish({ at: "2026-12-12", ade: ADE, letters: [{}, {}] });
  await Bun.sleep(1);
  expect(c.state()).toEqual({ at: "2026-12-12T20:00:00.000Z", state: "done", letters: 2 });
  expect(c.start(ADE).state).toBe("waiting");
  fail(new Error("nope"));
  await Bun.sleep(1);
  expect(c.state()).toMatchObject({ state: "error", error: "nope" });
});
