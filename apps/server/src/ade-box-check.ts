// "Sprawdź skrzynkę": the server opens the firm's e-Doręczenia box itself, in a headless Chromium (cdp.ts), from
// edoreczenia.gov.pl and its "Przejdź do skrzynki" by "Działalność gospodarcza". It signs in through login.gov.pl
// with the mObywatel app: it presses "Aplikacja mObywatel", then the page's "go to app" button, and catches the app link (mobywatel://…, good 5 minutes) the page tries to open.
// That link goes to the phone over adb (else the step shows it to tap); you tap "Udostępnij dane" in mObywatel.
// Then it opens each letter in Odebrane (opening one is receiving it, as in the browser), reads sender, subject and
// days, saves its zip (the letter, its PDF and the proofs) in Dokumenty firmy > e-doreczenia, and writes ade-box.json.
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdeBox, BoxLetter } from "./ade-box";
import { type PageOpts, type Send, evaluate, withPage } from "./cdp";

/** Where a check is: waiting for your tap in mObywatel (`link`; `sent`: it went to the phone), reading the box,
 *  done (`letters`: how many) or stopped (`error`). */
export interface CheckState { at: string; state: "waiting" | "reading" | "done" | "error"; link?: string; sent?: boolean; letters?: number; error?: string }

export interface CheckOpts {
  ade: string; documents: string; file: string;
  /** Opens the app link on the phone; false when it cannot (no phone on adb). */
  phone: (link: string) => boolean;
  status: (s: CheckState) => void;
  now: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export const boxUrl = (ade: string) => `https://konto.biznes.gov.pl/pl/moje-konto/e-doreczenia/${ade}/odebrane`;
/** The box lets you in only from here ("Przejdź do skrzynki"); opened by its address it shows no letters. */
export const EDO = "https://edoreczenia.gov.pl/";
const ID = /PPSA-E-[0-9a-f-]{36}/;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

/** In the page: clicks the first link or button whose text matches `re` (inside an element matching `within`); "1" if it did. */
const click = (re: string, within = "") => `(() => { const els = [...document.querySelectorAll('*')].filter((e) => ${within ? `${within}.test(e.innerText || '') && ${re}.test(e.innerText || '') && ` : ""}e.querySelector('a,button'));
  const root = ${within ? "els.sort((a, b) => a.innerText.length - b.innerText.length)[0] || document" : "document"};
  const x = [...root.querySelectorAll('a,button')].find((b) => ${re}.test(b.innerText || '')); if (!x) return ''; x.click(); return '1'; })()`;
const ROWS = `JSON.stringify([...document.querySelectorAll('a')].filter((a) => /Przejdź do wiadomości o temacie/.test(a.innerText)).map((a) => [a.innerText, a.getAttribute('href') || '']))`;
const DIALOG = `(document.querySelector('[role=dialog]') || document.body).innerText`;

/** "02.01.2026 10:00" as "2026-01-02 10:00"; "" when not a day. */
const day = (s: string) => {
  const m = /^(\d\d)\.(\d\d)\.(\d{4}) (\d\d:\d\d)/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : "";
};

/** A letter as its window in Odebrane shows it ("Nadawca :", "Data wysłania:", "Data otrzymania:" each above its value). */
export function parseLetter(id: string, subject: string, text: string): BoxLetter {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const after = (label: RegExp) => lines[lines.findIndex((l) => label.test(l)) + 1] ?? "";
  const received = day(after(/^Data otrzymania\s*:$/));
  return { id, from: after(/^Nadawca\s*:$/).replace(/\s*AE:\S+$/, ""), subject, sent: day(after(/^Data wysłania\s*:$/)) || day(after(/^Data utworzenia\s*:$/)),
    ...(received ? { received } : {}) };
}

/** The file name a letter's zip gets in Dokumenty firmy > e-doreczenia. */
export const letterFile = (l: BoxLetter) => `${l.sent.slice(0, 10)} ${l.from} ${l.subject}`.replace(/[/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").slice(0, 120).trim()
  + ` ${l.id.slice(0, 15)}.zip`;

/** Drives the page `send` (its events land in `events`) from wherever it is to the box; reads and saves the box. */
export async function checkAdeBox(send: Send, events: { params?: { url?: unknown } }[], o: CheckOpts): Promise<AdeBox> {
  const sleep = o.sleep ?? Bun.sleep, ev = (e: string) => evaluate(send, e), box = boxUrl(o.ade);
  const go = (url: string) => send("Page.navigate", { url });
  await send("Page.enable");
  await go(EDO);
  let refused = false;
  for (let i = 0; i < 12; i++) {
    await sleep(6000);
    const url = await ev("location.href");
    if (url.startsWith(box)) {
      if (!/Nie posiadasz dostępu/.test(await ev("document.body.innerText"))) return read();
      if (refused) throw new Error("Skrzynka nie wpuszcza: „Nie posiadasz dostępu do tego folderu wiadomości”");
      refused = true;
      await go(EDO);
      continue;
    }
    if (await ev("!!document.getElementById('js-go-to-app-button')") === "true") {
      await signIn();
      continue;
    }
    if (await ev(click("/Aplikacja mObywatel/"))) continue;
    if (/edoreczenia\.gov\.pl/.test(url) && await ev(click("/Przejdź do skrzynki/", "/Działalność gospodarcza/"))) continue;
    if (/biznes\.gov\.pl\/pl\/moje-konto/.test(url)) await go(box);
    else if (!await ev(click("/^\\s*Zaloguj/"))) throw new Error(`Nie wiem, co dalej na ${url}`);
  }
  throw new Error("Nie doszedłem do skrzynki");

  async function signIn() {
    events.length = 0;
    await ev("document.getElementById('js-go-to-app-button').click(), 1");
    await sleep(1500);
    const link = events.map((e) => e.params?.url).find((u): u is string => typeof u === "string" && u.startsWith("mobywatel://"));
    if (!link) throw new Error("Strona logowania nie dała linku do mObywatela");
    o.status({ at: o.now().toISOString(), state: "waiting", link, sent: o.phone(link) });
    for (let t = 0; t < 150 && /login\.mobywatel\.gov\.pl/.test(await ev("location.href")); t++) await sleep(2000);
    if (/login\.mobywatel\.gov\.pl/.test(await ev("location.href"))) {
      const page = (await ev("document.body.innerText")).replace(/\s+/g, " ").trim().slice(0, 300);
      throw new Error(`Nie potwierdzono logowania w mObywatelu w 5 minut (strona: ${page})`);
    }
    o.status({ at: o.now().toISOString(), state: "reading" });
  }

  async function read(): Promise<AdeBox> {
    const dir = join(o.documents, "e-doreczenia"), tmp = mkdtempSync(join(tmpdir(), "ade-dl-"));
    mkdirSync(dir, { recursive: true });
    await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: tmp })
      .catch(() => send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: tmp }));
    const letters: BoxLetter[] = [];
    try {
      let rows: [string, string][] = [];
      for (let t = 0; t < 20 && !rows.length; t++) {
        if (t) await sleep(1000); // the list comes a moment after the page
        rows = JSON.parse(await ev(ROWS)) as [string, string][];
      }
      for (const [text, href] of rows) {
        const id = ID.exec(href)?.[0];
        if (!id || letters.some((l) => l.id === id)) continue; // the page lists each letter twice
        const subject = /o temacie (?:Temat )?(.+)/.exec(text)![1]!.trim();
        await go(`${box}(modal:wiadomosci/${id})`);
        await sleep(5000);
        // Opening the letter receives it; the window may still show no day for it.
        const l = { received: stamp(o.now()), ...parseLetter(id, subject, await ev(DIALOG)) };
        let file = readdirSync(dir).find((f) => f.includes(id.slice(0, 15)));
        if (!file && await ev(click("/^\\s*Pobierz\\s*$/i"))) {
          for (let t = 0; t < 30 && !readdirSync(tmp).some((f) => f.endsWith(".zip")); t++) await sleep(1000);
          const got = readdirSync(tmp).find((f) => f.endsWith(".zip"));
          if (got) renameSync(join(tmp, got), join(dir, file = letterFile(l)));
        }
        letters.push({ ...l, ...(file ? { file: `e-doreczenia/${file}` } : {}) });
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    const out: AdeBox = { at: o.now().toISOString().slice(0, 10), ade: o.ade, letters };
    writeFileSync(o.file, JSON.stringify(out));
    return out;
  }
}

/** Opens `link` in mObywatel on the phone on adb (wakes it first); false when no phone took it. */
export function adbOpen(link: string, adb = "adb"): boolean {
  try {
    Bun.spawnSync([adb, "shell", "input keyevent KEYCODE_WAKEUP"]);
    return Bun.spawnSync([adb, "shell", `am start -a android.intent.action.VIEW -d '${link}' pl.nask.mobywatel`]).exitCode === 0;
  } catch {
    return false;
  }
}

/** Runs a check in a headless Chromium. */
export function runAdeCheck(o: CheckOpts & { page?: PageOpts }): Promise<AdeBox> {
  const events: { params?: { url?: unknown } }[] = [];
  return withPage("about:blank", (send) => checkAdeBox(send, events, o), { wait: 1000, flags: ["--disable-extensions"], ...o.page, onEvent: (e) => events.push(e) });
}

/** One check at a time, in the background; `state()` is where the last one is. */
export interface AdeChecker { state: () => CheckState | null; start: (ade: string) => CheckState }
export function adeChecker(run: (ade: string, status: (s: CheckState) => void) => Promise<AdeBox>, now: () => Date): AdeChecker {
  let s: CheckState | null = null;
  const busy = () => s?.state === "waiting" || s?.state === "reading";
  return {
    state: () => s,
    start(ade) {
      if (busy()) return s!;
      s = { at: now().toISOString(), state: "reading" };
      run(ade, (x) => (s = x)).then((b) => (s = { at: now().toISOString(), state: "done", letters: b.letters.length }),
        (e: Error) => (s = { at: now().toISOString(), state: "error", error: e.message }));
      return s;
    },
  };
}
