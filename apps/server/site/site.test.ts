// The browser build (scripts/build_site_app.sh) on a fake browser: IndexedDB, a bare DOM, and node:fs served from
// memfs for the visitor's folder only, so the other test files of this run keep the real disk.
import { afterAll, expect, mock, setDefaultTimeout, test } from "bun:test";
import * as realFs from "node:fs";
import { mkdtemp, readdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as mem from "./memfs";

const real = { ...realFs };
const mine = (p: unknown) => String(p).startsWith("/visitor");
const both = Object.fromEntries(Object.entries(real).map(([name, fn]) => {
  const ours = (mem as any)[name];
  return [name, typeof ours === "function" ? (...a: any[]) => (mine(a[0]) ? ours(...a) : (fn as any)(...a)) : fn];
}));
mock.module("node:fs", () => ({ ...both, default: both }));
afterAll(() => { mock.module("node:fs", () => ({ ...real, default: real })); });

setDefaultTimeout(30_000);

// IndexedDB: one store; `broken` makes the next open or transaction fail.
let record: unknown, broken: "open" | "write" | undefined;
(globalThis as any).indexedDB = {
  open: () => {
    const r: any = {};
    const db = {
      createObjectStore: () => {}, close: () => {},
      transaction: () => {
        const t: any = {};
        t.objectStore = () => ({
          get: () => ({ result: record }),
          put: (v: unknown) => { if (broken !== "write") record = v; return {}; },
        });
        queueMicrotask(() => (broken === "write" ? ((t.error = new Error("full")), t.onerror()) : t.oncomplete()));
        return t;
      },
    };
    queueMicrotask(() => {
      if (broken === "open") { r.error = new Error("blocked"); return r.onerror(); }
      r.result = db;
      r.onupgradeneeded?.();
      r.onsuccess();
    });
    return r;
  },
};

// The DOM the panel uses, and no more.
class El {
  children: any[] = [];
  [key: string]: any;
  constructor(public tag: string) {}
  append(...k: any[]) { this.children.push(...k); }
  replaceChildren(...k: any[]) { this.children = k; }
  all(): El[] { return this.children.flatMap((c) => (c instanceof El ? [c, ...c.all()] : [])); }
  querySelectorAll(tag: string) { return this.all().filter((e) => e.tag === tag); }
  querySelector(tag: string) { return this.querySelectorAll(tag)[0]; }
  get elements() { return { namedItem: (n: string) => this.all().find((e) => e.name === n) }; }
  showModal() {}
  close() { this.onclose?.(); }
  click() { clicked.push(this); this.onclick?.(); }
}
const clicked: El[] = [];
const bar = new El("div"), body = new El("body");
(globalThis as any).document = { createElement: (t: string) => new El(t), getElementById: () => bar, body };
let reloads = 0, sure = true;
(globalThis as any).location = { reload: () => { reloads++; } };
(globalThis as any).confirm = () => sure;
(globalThis as any).FormData = class {
  constructor(form: El) { return form.all().filter((e) => e.name).map((e) => [e.name, e.value]) as never; }
};

const server = await import("./server");
const books = await import("./books");
const { cutSteps } = await import("./steps-cut");
const disk = await import("./disk");
await server.ready;
await Bun.sleep(0);
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
const call = async (method: string, path: string, body?: unknown) => {
  const r = await (globalThis as any).ksiegowoscFetch(method, path,
    body ? new TextEncoder().encode(JSON.stringify(body)) : new Uint8Array(), body ? "application/json" : "");
  return { status: r.status, type: r.type, body: new TextDecoder().decode(r.body) };
};

test("the page's server answers the app's routes over the invented firm, signed in", async () => {
  expect(JSON.parse((await call("GET", "/api/auth/status")).body).signedIn).toBe(true);
  expect((await call("POST", "/api/auth/logout", {})).status).toBe(200);
  for (const p of ["/api/due", "/api/pay", "/api/files", "/api/taxes", "/api/books"]) expect([p, (await call("GET", p)).status]).toEqual([p, 200]);
  expect(record).toBeDefined();
});

test("what a browser cannot do is refused or empty", async () => {
  const y = server.opts.yearEnd!;
  expect(y.pdf(undefined as never, undefined as never)).toBeUndefined();
  expect(y.publicAde!(undefined as never, today as never)).toBeNull();
  expect(y.mailAde!(today as never, "")).toBeNull();
  expect(y.sentMail(undefined as never)).toBeUndefined();
  expect(y.adeBox()).toBeUndefined();
  expect(server.noBun.which()).toBeNull();
  server.auth.assetLinks(undefined as never);
  expect(() => server.opts.contract!()).not.toThrow();
  expect((await server.src.load()).books).toBeDefined();
  expect(server.src.today()).toBe(today as never);
});

test("Kontrola, the year end and Moja firma load, with no key that needs more than a browser", async () => {
  const get = async (path: string) => {
    const r = await (globalThis as any).ksiegowoscFetch("GET", path, null, "");
    expect([path, r.status]).toEqual([path, 200]);
    return JSON.parse(new TextDecoder().decode(r.body));
  };
  expect((await get("/api/firm")).sections.length).toBeGreaterThan(0);
  for (const path of ["/api/plan", "/api/year-end"]) {
    const { steps } = await get(path);
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter((s: any) => s.action || s.guide?.pages.some((p: any) => p.shot))).toEqual([]);
  }
  for (const row of (await get("/api/due?days=90")).rows) {
    const list = await get(`/api/due/steps?kind=${encodeURIComponent(row.kind)}&date=${row.date}`);
    expect(JSON.stringify(list)).not.toContain("pobierze go sama");
  }
  const list: { steps?: any[] } = {};
  cutSteps(list);
  expect(list).toEqual({});
});

test("an own firm: invoices and costs in, out again", () => {
  const own = { name: "Próbna Firma", owner: "Jan", surname: "Testowy", nip: "1111111111", street: "Polna 1", code: "00-001",
    city: "Miasto", start: "2026-10-01", form: "linear" as const, zus: "" };
  expect(() => books.empty({ ...own, nip: "1" }, today)).toThrow("NIP");
  expect(() => books.empty({ ...own, start: "2025-01-01" }, today)).toThrow("Początek");
  expect(() => books.empty({ ...own, zus: "1" }, today)).toThrow("ZUS");
  books.empty(own, today);
  expect(books.firm()).toEqual(own);
  const sale = { number: "1/A", date: today, client: "", taxId: "", net: 100, country: "", paid: true };
  books.addSale(sale, today);
  books.addSale({ ...sale, number: "2/A", paid: false, client: "K", country: "ie", taxId: "IE1234567X" }, today);
  expect(() => books.addSale(sale, today)).toThrow("już jest");
  expect(() => books.addSale({ ...sale, number: "3", country: "PL" }, today)).toThrow("Kraj");
  expect(() => books.addSale({ ...sale, number: "" }, today)).toThrow("kwotę");
  expect(() => books.addSale({ ...sale, number: "3", date: "2026-01-01" }, "2026-01-01")).toThrow("Data");
  expect(books.sales().map((s) => [s.number, s.client, s.paid])).toEqual([["1/A", "Klient", true], ["2/A", "K", false]]);
  books.addCost({ number: "K1", date: today, seller: "", nip: "", net: 50, vat: 0 }, today);
  expect(books.costs()).toEqual([{ number: "K1", date: today, seller: "Sprzedawca", nip: "", net: 50, vat: 0 }]);
  books.remove("cost", 0, today);
  books.remove("sale", 9, today);
  books.remove("sale", 0, today);
  expect([books.costs().length, books.sales().length]).toEqual([0, 1]);
});

test("a firm that started this month has no closed month yet, and every screen still loads", async () => {
  books.empty({ ...books.firm(), start: today }, today);
  // 62 days: from the first of a month its ZUS is due on the 20th of the next, past the usual 45.
  const pay = "/api/pay?days=62";
  for (const p of ["/api/due", pay, "/api/files", "/api/taxes", "/api/books"]) {
    const r = await call("GET", p);
    expect([p, r.status, r.status === 200 ? "" : r.body]).toEqual(p === pay ? [p, 409, expect.stringContaining("Brak: NRS")] : [p, 200, ""]);
  }
});

test("Moje dane: every button and form", async () => {
  const dialog = body.querySelector("dialog")!;
  const button = (text: string, i = 0) => [...bar.all(), ...dialog.all()].filter((e) => e.textContent === text)[i]!;
  const form = (i: number) => dialog.querySelectorAll("form")[i]!;
  const submit = async (i: number, values: Record<string, string | boolean>) => {
    const f = form(i);
    for (const [n, v] of Object.entries(values)) f.elements.namedItem(n)![typeof v === "boolean" ? "checked" : "value"] = v;
    f.onsubmit({ preventDefault: () => {} });
    await Bun.sleep(5);
  };
  const problem = () => dialog.all().find((e) => e.className === "problem")!.textContent as string;

  button("Zamknij") ?? button("👤 Dane").click();
  button("Zamknij").click();
  expect(reloads).toBe(0);
  button("👤 Dane").click();
  // A browser fills the inputs with their value; here each needs one before a submit.
  for (const f of dialog.querySelectorAll("form")) for (const e of f.all()) if (e.name) e.value ??= "";
  const firm = { name: "Druga", owner: "Ola", surname: "Testowa", nip: "1111111111", street: "Leśna 2", code: "00-002", city: "Wieś",
    start: today, form: "regular", zus: "" };
  await submit(0, firm);
  expect([problem(), books.firm().name]).toEqual(["", "Druga"]);
  await submit(1, { number: "P/1", date: today, client: "K", country: "DE", taxId: "", net: "10", paid: true });
  await submit(2, { number: "P/2", date: today, seller: "S", nip: "", net: "0", vat: "0" });
  expect(problem()).toContain("kwotę");
  await submit(2, { number: "P/2", date: today, seller: "S", nip: "", net: "5", vat: "1" });
  expect(books.costs().map((c) => c.number)).toEqual(["P/2"]);
  const drop = async (i: number) => { button("Usuń", i).click(); await Bun.sleep(5); };
  const count = books.sales().length;
  await drop(0);
  expect(books.sales().length).toBe(count - 1);
  await drop(books.sales().length);
  expect(books.costs()).toEqual([]);

  // To a file and back.
  let blob: Blob | undefined;
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (b) => ((blob = b as Blob), "blob:x");
  URL.revokeObjectURL = () => {};
  const timer = globalThis.setTimeout;
  (globalThis as any).setTimeout = (f: () => void) => f();
  button("⬇ Zapisz").click();
  globalThis.setTimeout = timer;
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  const saved = await blob!.text();
  const read = async (text: string | undefined) => {
    button("⬆ Wczytaj").click();
    const input = clicked.at(-1)!;
    input.files = text === undefined ? [] : [{ text: async () => text }];
    await input.onchange();
    await Bun.sleep(5);
  };
  await read(undefined);
  await read("nie json");
  expect(problem()).toContain("Obcy");
  sure = false;
  button("↺ Przykład").click();
  button("🧹 Wyczyść").click();
  expect(books.firm().name).toBe("Druga");
  sure = true;
  button("↺ Przykład").click();
  await Bun.sleep(5);
  expect(books.firm().name).not.toBe("Druga");
  await read(saved);
  expect([problem(), books.firm().name]).toEqual(["", "Druga"]);
  for (const e of form(0).all()) if (e.name) e.value = (firm as any)[e.name];
  button("🧹 Wyczyść").click();
  await Bun.sleep(5);
  expect(books.sales()).toEqual([]);
  button("Zamknij").click();
  expect(reloads).toBe(1);
});

test("the disk is kept and read back; a broken store says so", async () => {
  mem.mkdirSync("/visitor/keep", { recursive: true });
  mem.writeFileSync("/visitor/keep/a", "x");
  await disk.save();
  await disk.save();
  mem.files.delete("/visitor/keep/a");
  await disk.load();
  expect(mem.readFileSync("/visitor/keep/a", "utf8")).toBe("x");
  record = undefined;
  await disk.load();
  broken = "open";
  await expect(disk.load()).rejects.toThrow("blocked");
  broken = "write";
  mem.writeFileSync("/visitor/keep/a", "y");
  await expect(disk.save()).rejects.toThrow("full");
  broken = undefined;
});

test("memfs behaves as node:fs", () => {
  const d = "/visitor/m";
  mem.mkdirSync(`${d}/a/b`, { recursive: true });
  expect(() => mem.mkdirSync(d)).toThrow("EEXIST");
  expect(mem.mkdirSync(d, { recursive: true })).toBeUndefined();
  expect(() => mem.mkdirSync(`${d}/no/dir`)).toThrow("ENOENT");
  expect(() => mem.writeFileSync(`${d}/no/f`, "")).toThrow("ENOENT");
  mem.writeFileSync(`${d}/a/./b/../f`, "tekst");
  expect(mem.readFileSync(`${d}/a/f`, { encoding: "utf8" })).toBe("tekst");
  expect(mem.readFileSync(`${d}/a/f`).length).toBe(5);
  expect(() => mem.readFileSync(d)).toThrow("EISDIR");
  expect(() => mem.readdirSync(`${d}/a/f`)).toThrow("ENOTDIR");
  expect(mem.readdirSync(d)).toEqual(["a"]);
  expect(mem.readdirSync("/")).toContain("visitor");
  const all = mem.readdirSync(d, { withFileTypes: true, recursive: true });
  expect(all.map((e) => [e.name, e.isFile(), e.isDirectory(), e.isSymbolicLink()])).toContainEqual(["a/f", true, false, false]);
  const s = mem.lstatSync(`${d}/a/f`);
  expect([s.size, s.mtime.getTime(), mem.statSync(d).size]).toEqual([5, s.mtimeMs, 0]);
  mem.copyFileSync(`${d}/a/f`, `${d}/a/g`);
  mem.chmodSync();
  mem.renameSync(`${d}/a`, `${d}/z`);
  expect(mem.existsSync(`${d}/z/g`)).toBe(true);
  mem.unlinkSync(`${d}/z/g`);
  expect(() => mem.rmSync(`${d}/gone`)).toThrow("ENOENT");
  expect(mem.rmSync(`${d}/gone`, { force: true })).toBeUndefined();
  expect(mem.existsSync(mem.mkdtempSync(`${d}/t-`))).toBe(true);
  mem.rmSync(d, { recursive: true });
  mem.rmSync("/", { recursive: true });
  expect([...mem.files.keys()]).toEqual(["/"]);
  mem.clean();
  expect(mem.dirty).toBe(false);
  expect(mem.default.existsSync("/")).toBe(true);
});

test("the server bundles for the browser", async () => {
  const out = await mkdtemp(join(tmpdir(), "ksiegowosc-site-"));
  const argv = process.argv;
  process.argv = [argv[0]!, "build.ts", out];
  try {
    await import("./build");
    expect(await readdir(out)).toContain("server.js");
    // Without it the page dies on load: "process is not defined".
    expect(await readFile(join(out, "server.js"), "utf8")).toStartWith("globalThis.process??=");
  } finally {
    process.argv = argv;
    await rm(out, { recursive: true, force: true });
  }
}, 60_000);

test("the site's sample and pages: ZUS in its parts, no placeholder link, no PESEL", async () => {
  books.sample(today);
  const zus = JSON.parse((await call("GET", "/api/taxes")).body).items.find((i: any) => i.kind === "ZUS");
  expect(zus.parts.social + zus.parts.health + zus.parts.work).toBe(zus.amount);
  const year = (await call("GET", "/api/year-end")).body;
  for (const gone of ["provider.example", "czerwonej ramce", "notatka dnia"]) expect(year).not.toContain(gone);
  for (const p of ["/api/firm", "/api/pit36"]) {
    const page = (await call("GET", p)).body;
    for (const gone of ["PESEL", "tax.json", "KSeF\",\"rows"]) expect(page).not.toContain(gone);
  }
});
