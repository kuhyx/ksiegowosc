// A page in a headless Chromium, driven over the DevTools protocol (CDP): for the public sites whose gate (Akamai on
// biznes.gov.pl) turns away plain HTTP clients and a browser that calls itself headless. So: Chromium's own binary
// (/usr/lib/chromium/chromium: /usr/bin/chromium is a launcher that starts it as a child and adds extensions, so
// killing the launcher would leave the browser running) with an ordinary user agent. Used to ask CEIDG's search (ceidg-public.ts) and to take the pictures of
// the step-by-step guides (guide-pictures.ts); and kept open, to print the invoice preview at once (keptPrinter).
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The browser itself (see above); the launcher only where there is no such file. */
export const CHROMIUM = existsSync("/usr/lib/chromium/chromium") ? "/usr/lib/chromium/chromium" : "/usr/bin/chromium";

const UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

/** `profile`: a lasting profile (kept, so a login stays), else a fresh one dropped at the end; `flags`: more switches;
 *  `onEvent`: each event the page sends (DevTools messages with no id). */
export interface PageOpts {
  chromium?: string; wait?: number; port?: number; tries?: number; size?: [number, number]; profile?: string; flags?: string[];
  onEvent?: (e: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
}
/** Sends one DevTools command to the page; gives its result (throws on the protocol's error). */
export type Send = (method: string, params?: Record<string, unknown>) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The page's socket and a `send` over it; `onEvent`: each message with no id. A closed socket fails what waits. */
async function connect(ws: string, onEvent?: (e: any) => void): Promise<{ send: Send; sock: WebSocket }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const sock = new WebSocket(ws), waiting = new Map<number, (j: any) => void>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  await new Promise((r) => (sock.onopen = r));
  sock.onmessage = (m) => {
    const j = JSON.parse(String(m.data));
    if (j.id === undefined) onEvent?.(j);
    else waiting.get(j.id)?.(j);
  };
  sock.onclose = () => {
    for (const w of waiting.values()) w({ error: { message: "Chromium zamknięty" } });
    waiting.clear();
  };
  let id = 0;
  const send: Send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    waiting.set(n, (j) => {
      waiting.delete(n);
      if (j.error) reject(new Error(`${method}: ${j.error.message}`));
      else resolve(j.result);
    });
    sock.send(JSON.stringify({ id: n, method, params }));
  });
  return { send, sock };
}

/** Where a Chromium started with port 0 says which free port it took; a port we picked could be another program's. */
const PORT_FILE = "DevToolsActivePort";
/** Its list of open pages; empty while it has not started yet. */
async function targets(profile: string, port?: number): Promise<any[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const file = join(profile, PORT_FILE), at = port ?? (existsSync(file) ? Number(readFileSync(file, "utf8").split("\n")[0]) : 0);
  return at ? fetch(`http://127.0.0.1:${at}/json`).then((r) => r.json() as Promise<any[]>, () => []) : []; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Opens `page` (a phone-sized window by default), waits for it to settle, then lets `run` drive it. */
export async function withPage<T>(page: string, run: (send: Send) => Promise<T>, o: PageOpts = {}): Promise<T> {
  const profile = o.profile ?? (o.port ? join(tmpdir(), `ksiegowosc-cdp-${o.port}`) : mkdtempSync(join(tmpdir(), "ksiegowosc-cdp-")));
  rmSync(join(profile, PORT_FILE), { force: true }); // a lasting profile still has the last run's
  const [w, h] = o.size ?? [412, 915];
  const p = Bun.spawn([o.chromium ?? CHROMIUM, "--headless=new", "--disable-gpu", "--no-sandbox", `--user-agent=${UA}`,
    `--window-size=${w},${h}`, `--remote-debugging-port=${o.port ?? 0}`, `--user-data-dir=${profile}`, ...(o.flags ?? []), page], { stdout: "ignore", stderr: "ignore" });
  try {
    let ws: string | undefined;
    for (let i = 0; i < (o.tries ?? 100) && !ws; i++) {
      await Bun.sleep(200);
      ws = (await targets(profile, o.port)).find((t) => t.type === "page" && t.url.startsWith(page.slice(0, 20)))?.webSocketDebuggerUrl;
    }
    if (!ws) throw new Error("Chromium nie ruszył");
    await Bun.sleep(o.wait ?? 6000); // the page sets its cookies first
    const { send, sock } = await connect(ws, o.onEvent);
    try {
      return await run(send);
    } finally {
      sock.close();
    }
  } finally {
    p.kill();
    await p.exited;
    if (!o.profile) rmSync(profile, { recursive: true, force: true });
  }
}

/** Runs `expression` (a value or a promise of one) in the page; gives it as a string. */
export async function evaluate(send: Send, expression: string): Promise<string> {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? "błąd strony").slice(0, 200));
  return String(r.result?.value ?? "");
}

/** Runs `expression` in `page` opened in a headless Chromium; gives what it resolves to. */
export const inPage = (page: string, expression: string, o: PageOpts = {}) => withPage(page, (send) => evaluate(send, expression), o);

/** Prints HTML to PDF bytes in a Chromium kept open: 25 to 60 ms a page, where starting one takes 1.7 s. */
export interface Printer {
  print: (html: string) => Promise<Buffer>;
  /** Starts the Chromium now (when a print is likely soon), so the first print is quick too. */
  warm: () => void;
  close: () => Promise<void>;
}

/** A Printer: Chromium starts at the first warm() or print(), takes one print at a time (A4 or the page's CSS size,
 *  backgrounds on: the same as `chromium --print-to-pdf`) and stops after `idle` ms with none (15 min); a Chromium
 *  that died is started again at the next print. */
export function keptPrinter(o: { chromium?: string; idle?: number; port?: number; tries?: number } = {}): Printer {
  type Open = { p: ReturnType<typeof Bun.spawn>; send: Send; sock: WebSocket; profile: string };
  let open: Promise<Open> | undefined, now: Open | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<unknown> = Promise.resolve(), jobs = 0;
  const stop = async (c: Pick<Open, "p" | "profile">) => {
    c.p.kill();
    await c.p.exited;
    rmSync(c.profile, { recursive: true, force: true });
  };
  const start = async (): Promise<Open> => {
    const profile = o.port ? join(tmpdir(), `ksiegowosc-print-${o.port}`) : mkdtempSync(join(tmpdir(), "ksiegowosc-print-"));
    const p = Bun.spawn([o.chromium ?? CHROMIUM, "--headless=new", "--disable-gpu", "--no-sandbox",
      `--remote-debugging-port=${o.port ?? 0}`, `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
    let ws: string | undefined;
    for (let i = 0; i < (o.tries ?? 100) && !ws; i++) {
      await Bun.sleep(50);
      ws = (await targets(profile, o.port)).find((t) => t.type === "page")?.webSocketDebuggerUrl;
    }
    if (!ws) {
      await stop({ p, profile });
      throw new Error("Chromium nie ruszył");
    }
    const c: Open = { p, profile, ...(await connect(ws)) };
    // Chromium gone (crashed, killed): the next print starts a new one.
    const gone = () => { if (now === c) { now = undefined; open = undefined; } };
    c.sock.addEventListener("close", gone);
    void p.exited.then(gone);
    return (now = c);
  };
  const close = async () => {
    clearTimeout(timer);
    const was = open;
    open = now = undefined;
    const c = await was?.catch(() => undefined);
    if (c) {
      c.sock.close();
      await stop(c);
    }
  };
  // The idle time counts from the last print done, never while one waits or runs.
  const later = () => {
    clearTimeout(timer);
    if (jobs) return;
    timer = setTimeout(() => void close(), o.idle ?? 15 * 60_000);
    timer.unref();
  };
  const get = () => {
    clearTimeout(timer);
    return (open ??= start().catch((e) => { open = undefined; throw e; }));
  };
  const print = (html: string) => {
    jobs++;
    const job = queue.then(async () => {
      const { send } = await get();
      const { frameTree } = await send("Page.getFrameTree");
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
      const r = await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
      return Buffer.from(r.data, "base64");
    }).finally(() => {
      jobs--;
      later();
    });
    queue = job.catch(() => undefined);
    return job;
  };
  return { print, warm: () => void get().then(later, () => undefined), close };
}
