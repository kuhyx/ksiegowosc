// "Dokumenty firmy" (files-route.ts): made-up files in a temp folder; poppler is a fake.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { MAX_UPLOAD, type Run, type RunAsync, cleanName, dirOf, filesRoute, freeName, listFiles, okName, okPath, pdfPage, pdfPages, pageStore, typeOf, walk } from "./files-route";

const root = mkdtempSync(join(tmpdir(), "ks-files-"));
const firm = join(root, "documents"), phone = join(firm, "z-telefonu");
mkdirSync(phone, { recursive: true });
writeFileSync(join(firm, "umowa.pdf"), "%PDF-1.4 made up");
writeFileSync(join(firm, "notatka.txt"), "hello");
writeFileSync(join(firm, ".hidden"), "x");
const folders = {
  shown: {
    firma: { label: "Dokumenty firmy", dir: firm },
    telefon: { label: "Z telefonu", dir: phone },
    none: { label: "Brak", dir: join(root, "missing") },
  },
  upload: "telefon",
};
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const fake: Run = (cmd, args) =>
  cmd === "pdfinfo" ? { status: 0, stdout: Buffer.from("Title: x\nPages:          3\n") }
  : args.includes("9") ? { status: 1, stdout: Buffer.alloc(0) } : { status: 0, stdout: png };
const drawnPages: string[] = [];
const fakeA: RunAsync = async (cmd, args) => { drawnPages.push(args[args.indexOf("-f") + 1]!); return fake(cmd, args); };

test("names: safe ones only, cleaned, never over an old file; the types", () => {
  expect(okName("a.pdf")).toBe(true);
  expect(okName(".env")).toBe(false);
  expect(okName("a/b")).toBe(false);
  expect(cleanName("../../Faktura zażółć #1.PDF")).toBe("Faktura_zazolc_1.PDF");
  expect(cleanName("C:\\x\\..")).toBe("plik");
  expect(cleanName("x".repeat(200) + ".pdf")).toHaveLength(120);
  expect(freeName(firm, "new.pdf")).toBe("new.pdf");
  expect(freeName(firm, "umowa.pdf")).toBe("umowa-1.pdf");
  expect(typeOf("A.JPG")).toBe("image/jpeg");
  expect(typeOf("a.bin")).toBe("application/octet-stream");
});

test("poppler: the page count and a page, null when it fails", () => {
  expect(pdfPages("x.pdf", fake)).toBe(3);
  expect(pdfPages("x.pdf", () => ({ status: 1, stdout: Buffer.alloc(0) }))).toBeNull();
  expect(pdfPages("x.pdf", () => ({ status: 0, stdout: Buffer.from("no count") }))).toBeNull();
  expect(pdfPage("x.pdf", 1, fake)).toEqual(png);
  expect(pdfPage("x.pdf", 9, fake)).toBeNull();
  // the real programs: a broken PDF gives null, not a throw
  expect(pdfPages(join(firm, "umowa.pdf"))).toBeNull();
  expect(pdfPage(join(firm, "umowa.pdf"), 1)).toBeNull();
});

test("listFiles: each folder's files, no hidden ones or folders, PDFs with their pages", () => {
  const l = listFiles(folders, fake);
  expect(l.map((f) => [f.folder, f.name, f.pages])).toEqual([["firma", "notatka.txt", null], ["firma", "umowa.pdf", 3]]);
  expect(l[0]!.size).toBe(5);
  expect(l[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("the route: list, a file, a page; uploads into the phone folder only", async () => {
  const bare = new Hono();
  filesRoute(bare, undefined); // no folders: no route
  expect((await bare.request("/api/files")).status).toBe(404);
  const app = new Hono();
  filesRoute(app, folders, fake, fakeA);
  const l = (await (await app.request("/api/files")).json()) as any;
  expect(l.files).toHaveLength(2);
  expect(l.folders.map((f: any) => f.folder)).toEqual(["firma", "telefon", "none"]); // the order to show them in
  const f = await app.request("/api/files/firma/notatka.txt");
  expect(f.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(await f.text()).toBe("hello");
  expect((await app.request("/api/files/firma/nope.txt")).status).toBe(404);
  expect((await app.request("/api/files/other/notatka.txt")).status).toBe(404);
  expect((await app.request("/api/files/firma/.hidden")).status).toBe(404);
  const p = await app.request("/api/files/firma/umowa.pdf/page/1");
  expect(p.headers.get("content-type")).toBe("image/jpeg");
  expect(Buffer.from(await p.arrayBuffer())).toEqual(png);
  expect((await app.request("/api/files/firma/umowa.pdf/page/9")).status).toBe(404);
  expect((await app.request("/api/files/firma/umowa.pdf/page/0")).status).toBe(400);
  expect((await app.request("/api/files/firma/notatka.txt/page/1")).status).toBe(404);

  const up = (name: string, body: BodyInit) => app.request(`/api/files?name=${encodeURIComponent(name)}`, { method: "POST", body });
  const r1 = (await (await up("skan rachunku.jpg", "jpg-bytes")).json()) as any;
  expect(r1).toEqual({ folder: "telefon", name: "skan_rachunku.jpg" });
  const r2 = (await (await up("skan rachunku.jpg", "other")).json()) as any;
  expect(r2.name).toBe("skan_rachunku-1.jpg");
  expect(readFileSync(join(phone, "skan_rachunku.jpg"), "utf8")).toBe("jpg-bytes"); // the first one is kept
  expect((await app.request("/api/files", { method: "POST", body: "x" })).status).toBe(200); // no name: "plik"
  expect((await up("e.txt", "")).status).toBe(400);
  expect((await up("big.bin", new Uint8Array(MAX_UPLOAD + 1))).status).toBe(413);
});

// The provider archive: dated runs, each with costs/<one cost>/{cost.json, faktura.pdf}; the newest run is read.
const arch = join(root, "archive");
for (const run of ["2026-12-01T10-00-00", "2026-12-08T18-00-00"]) {
  mkdirSync(join(arch, run, "costs", "2026-11-01_x", ".cache"), { recursive: true });
  writeFileSync(join(arch, run, "costs", "2026-11-01_x", "faktura.pdf"), run);
  writeFileSync(join(arch, run, "costs", "2026-11-01_x", "cost.json"), "{}");
}
mkdirSync(join(arch, "2026-12-09T00-00-00")); // a run with no costs folder is passed over
writeFileSync(join(arch, "SHA256SUMS"), "");
const deep = { shown: { koszty: { label: "Koszty", dir: arch, newest: "costs", deep: true, only: [".pdf"] } }, upload: "koszty" };

test("deep folders: the newest run, its subfolders, the given endings only", async () => {
  expect(okPath("a/b.pdf")).toBe(true);
  for (const bad of ["../x", "a/../b", "/a", "a//b", "a/.git/x", ""]) expect(okPath(bad)).toBe(false);
  expect(dirOf({ label: "", dir: join(root, "missing") })).toBeNull();
  expect(dirOf({ label: "", dir: arch, newest: "none" })).toBeNull();
  expect(dirOf(deep.shown.koszty)).toBe(join(arch, "2026-12-08T18-00-00", "costs"));
  expect(walk(firm, {})).toEqual(["notatka.txt", "umowa.pdf"]); // not deep: z-telefonu/ is left out
  expect(walk(join(arch, "2026-12-08T18-00-00"), { deep: true })).toEqual(["costs/2026-11-01_x/cost.json", "costs/2026-11-01_x/faktura.pdf"]);
  const l = listFiles(deep, fake);
  expect(l.map((f) => [f.folder, f.name, f.pages])).toEqual([["koszty", "2026-11-01_x/faktura.pdf", 3]]);

  const app = new Hono();
  filesRoute(app, deep, fake, fakeA);
  const f = await app.request(`/api/files/koszty/${encodeURIComponent("2026-11-01_x/faktura.pdf")}`);
  expect(await f.text()).toBe("2026-12-08T18-00-00");
  expect((await app.request(`/api/files/koszty/${encodeURIComponent("2026-11-01_x/faktura.pdf")}/page/1`)).status).toBe(200);
  for (const bad of ["2026-11-01_x/cost.json", "../2026-12-01T10-00-00/costs/2026-11-01_x/faktura.pdf", "2026-11-01_x"])
    expect((await app.request(`/api/files/koszty/${encodeURIComponent(bad)}`)).status).toBe(404);
});

test("a folder with a print: each upo.xml gets its upo.pdf once; other XML and a failed print get none", () => {
  const dir = join(root, "upos"), made: string[] = [];
  mkdirSync(join(dir, "a"), { recursive: true });
  mkdirSync(join(dir, "b"), { recursive: true });
  writeFileSync(join(dir, "a/upo.xml"), "<x/>");
  writeFileSync(join(dir, "a/JPK.xml"), "<j/>");
  writeFileSync(join(dir, "b/upo.xml"), "<bad/>");
  const f = { shown: { upo: { label: "UPO", dir, deep: true, only: [".xml", ".pdf"], print: (x: string) => `html ${x}` } }, upload: "upo",
    pdf: (html: string, out: string) => { if (html.includes("bad")) throw new Error("no chromium"); made.push(html); writeFileSync(out, "%PDF"); } };
  expect(listFiles(f, fake).map((x) => x.name).sort()).toEqual(["a/JPK.xml", "a/upo.pdf", "a/upo.xml", "b/upo.xml"]);
  listFiles(f, fake);
  expect(made).toEqual(["html <x/>"]);
  expect(listFiles({ ...f, pdf: undefined }, fake)).toHaveLength(4);
});

test("pages are drawn once a file as it is, the first ones behind, the next before it is asked for", async () => {
  const dir = join(root, "kept");
  mkdirSync(dir);
  writeFileSync(join(dir, "a.pdf"), "%PDF a");
  writeFileSync(join(dir, "b.pdf"), "%PDF b");
  writeFileSync(join(dir, "c.txt"), "c");
  const f = { shown: { k: { label: "K", dir } }, upload: "k", warm: true };
  drawnPages.length = 0;
  const app = new Hono();
  await filesRoute(app, f, fake, fakeA); // at start: page 1 of each PDF
  expect(drawnPages).toEqual(["1", "1"]);
  await app.request("/api/files"); // after a list: kept already, nothing drawn again
  await app.request("/api/files/k/a.pdf/page/1");
  await Bun.sleep(0);
  expect(drawnPages).toEqual(["1", "1", "2"]); // page 1 kept, page 2 drawn ahead
  await app.request("/api/files/k/a.pdf/page/2");
  await Bun.sleep(0);
  expect(drawnPages).toEqual(["1", "1", "2", "3"]);
  writeFileSync(join(dir, "a.pdf"), "%PDF a, changed");
  await app.request("/api/files/k/a.pdf/page/1"); // a changed file is drawn again
  expect(drawnPages.at(-2)).toBe("1");
  expect(filesRoute(new Hono(), { ...f, warm: false }, fake, fakeA)).toBeUndefined();

  // a store keeps the newest `most`; a file gone gives null; a list going on is not started twice
  drawnPages.length = 0;
  const page = pageStore(fakeA, 1);
  await page(join(dir, "a.pdf"), 1);
  await page(join(dir, "b.pdf"), 1);
  await page(join(dir, "a.pdf"), 1);
  expect(drawnPages).toEqual(["1", "1", "1"]);
  expect(await page(join(dir, "gone.pdf"), 1)).toBeNull();
  expect(await pageStore(async () => { throw new Error("no pdftoppm"); })(join(dir, "a.pdf"), 1)).toBeNull();
  expect(await pageStore()(join(firm, "umowa.pdf"), 1)).toBeNull(); // the real pdftoppm: a broken PDF, null
  const two = new Hono();
  filesRoute(two, { ...f, warm: false }, fake, fakeA);
  drawnPages.length = 0;
  await Promise.all([two.request("/api/files"), two.request("/api/files")]);
  await Bun.sleep(5);
  expect(drawnPages).toEqual(["1", "1"]);
});
