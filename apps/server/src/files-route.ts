// "Dokumenty firmy", like the provider's screen of the same name: the firm's own files on this PC (the deal, the filed DRA
// copies, ...) for the app to show. Read-only, except for one thing: the phone may send a file in, and it lands in the
// upload folder only, under a fresh name, so nothing already there is ever overwritten. Nothing goes to the provider, the
// bank, ZUS or the MF. A PDF page comes as a JPEG drawn here (poppler's pdftoppm), so the app needs no PDF reader.
// Drawing takes 0.1 to 0.2 s and pdfinfo 7 ms a file, so both are kept by file, change time and size: the list asks
// pdfinfo once a file, and the first page of each PDF is drawn behind (at start and after each list, newest first,
// one at a time, off the server's thread), the next page when one is shown; a page asked for is then given at once.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { Hono } from "hono";

/** One folder shown. `deep`: its subfolders' files too (named "sub/file.pdf"); `only`: these endings alone
 * (".pdf", ...); `newest`: `dir` holds dated runs (the provider archive) and the files are in the newest one's `sub`. */
export interface Folder { label: string; dir: string; deep?: boolean; only?: string[]; newest?: string; print?: (xml: string) => string }
/** Prints HTML to a PDF file (renderPdf: headless Chromium). */
export type Pdf = (html: string, out: string) => void;
/** Each folder shown, by a short key; `upload` is the key of the one the phone sends files to. */
export interface FileFolders { shown: Record<string, Folder>; upload: string; pdf?: Pdf; warm?: boolean }

export interface FirmFile { folder: string; label: string; name: string; size: number; date: string; pages: number | null }

/** Runs a program and gives its exit code and output (spawnSync by default; tests pass a fake). */
export type Run = (cmd: string, args: string[]) => { status: number | null; stdout: Buffer };
const run: Run = (cmd, args) => {
  const r = spawnSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? Buffer.alloc(0) };
};

/** The same, not holding the server up (Bun.spawn); for the pages drawn behind. */
export type RunAsync = (cmd: string, args: string[]) => Promise<{ status: number | null; stdout: Buffer }>;
const runAsync: RunAsync = async (cmd, args) => {
  const p = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "ignore" });
  const stdout = Buffer.from(await new Response(p.stdout).arrayBuffer());
  return { status: await p.exited, stdout };
};

export const MAX_UPLOAD = 20 * 1024 * 1024;

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8", ".xml": "text/xml; charset=utf-8", ".json": "application/json",
};
export const typeOf = (name: string) => TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";

/** A file name we accept in a URL: no folder part, no hidden file. */
export const okName = (name: string) => /^[^/\\\0]+$/.test(name) && !name.startsWith(".");
/** A path under a folder: names joined by "/", none hidden, so never "..", "/x" or "a//b". */
export const okPath = (path: string) => path.split("/").every(okName);

/** The folder a `Folder` reads now: for `newest`, the last dated run (by name) that has the `sub` folder. */
export function dirOf(d: Folder): string | null {
  if (!existsSync(d.dir)) return null;
  if (d.newest === undefined) return d.dir;
  const runs = readdirSync(d.dir).filter((r) => okName(r) && existsSync(join(d.dir, r, d.newest!))).sort();
  return runs.length ? join(d.dir, runs.at(-1)!, d.newest) : null;
}

/** The files under `dir` as paths from it ("a.pdf", "sub/b.pdf" when deep): no hidden ones, `only` endings. */
export function walk(dir: string, d: Pick<Folder, "deep" | "only">, pre = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!okName(name)) continue;
    const st = statSync(join(dir, name));
    if (st.isDirectory()) { if (d.deep) out.push(...walk(join(dir, name), d, `${pre}${name}/`)); continue; }
    if (st.isFile() && (!d.only || d.only.includes(extname(name).toLowerCase()))) out.push(pre + name);
  }
  return out;
}

/** A sent file's name made safe: letters, digits and . _ - only, 120 at most; "plik" when nothing is left. */
export function cleanName(name: string): string {
  const base = name.split(/[/\\]/).at(-1)!.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L");
  const s = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(-120);
  return s || "plik";
}

/** `name`, or name-1.ext, name-2.ext, ... : the first one not yet in `dir`. */
export function freeName(dir: string, name: string): string {
  const ext = extname(name), stem = name.slice(0, name.length - ext.length);
  let out = name;
  for (let i = 1; existsSync(join(dir, out)); i++) out = `${stem}-${i}${ext}`;
  return out;
}

/** The page count of a PDF (pdfinfo); null when poppler fails or is missing. */
export function pdfPages(path: string, r: Run = run): number | null {
  const o = r("pdfinfo", [path]);
  const m = o.status === 0 ? /^Pages:\s+(\d+)/m.exec(o.stdout.toString()) : null;
  return m ? Number(m[1]) : null;
}

/** pdftoppm's switches for one page as a JPEG (110 dpi: readable on a phone; a JPEG takes 10 ms, a PNG 80). */
const pageArgs = (path: string, page: number) => {
  const p = String(page);
  return ["-jpeg", "-jpegopt", "quality=90", "-r", "110", "-f", p, "-l", p, "-singlefile", path];
};
const drawn = (o: { status: number | null; stdout: Buffer }) => (o.status === 0 && o.stdout.length > 0 ? o.stdout : null);

/** One PDF page as a JPEG (pdftoppm); null on failure. */
export function pdfPage(path: string, page: number, r: Run = run): Buffer | null {
  return drawn(r("pdftoppm", pageArgs(path, page)));
}

/** A file's key in the kept things: its path, change time and size, so a changed file is read again. */
const keyOf = (path: string) => {
  const st = statSync(path);
  return `${path}|${st.mtimeMs}|${st.size}`;
};
const counts = new Map<string, number | null>();

/** pdfPages, asked once a file (as it is now). */
export function keptPages(path: string, r: Run = run): number | null {
  const k = keyOf(path);
  if (!counts.has(k)) counts.set(k, pdfPages(path, r));
  return counts.get(k)!;
}

/** The drawn pages, the newest `most` kept: `page(path, n)` draws a page once, then gives the same one. */
export function pageStore(ra: RunAsync = runAsync, most = 400) {
  const kept = new Map<string, Promise<Buffer | null>>();
  return (path: string, n: number): Promise<Buffer | null> => {
    let k: string;
    try { k = `${keyOf(path)}|${n}`; } catch { return Promise.resolve(null); } // gone meanwhile
    let p = kept.get(k);
    if (!p) {
      p = ra("pdftoppm", pageArgs(path, n)).then(drawn, () => null); // no pdftoppm: none
      kept.set(k, p);
      if (kept.size > most) kept.delete(kept.keys().next().value!);
    }
    return p;
  };
}

/** A folder with a `print`: each upo.xml with no upo.pdf beside it gets one (a failed print is left for next time). */
export function printUpos(dir: string, d: Folder, pdf: Pdf): void {
  for (const name of walk(dir, { deep: d.deep })) {
    if (!/(^|\/)upo\.xml$/.test(name)) continue;
    const out = join(dir, name.replace(/xml$/, "pdf"));
    if (existsSync(out)) continue;
    try {
      pdf(d.print!(readFileSync(join(dir, name), "utf8")), out);
    } catch {}
  }
}

/** The files of each folder (and its subfolders when deep), newest first; a missing folder has none. */
export function listFiles(f: FileFolders, r: Run = run, pdf?: Pdf): FirmFile[] {
  const out: FirmFile[] = [];
  for (const [folder, d] of Object.entries(f.shown)) {
    const dir = dirOf(d), label = d.label;
    if (!dir) continue;
    if (d.print && (pdf ?? f.pdf)) printUpos(dir, d, (pdf ?? f.pdf)!);
    for (const name of walk(dir, d)) {
      const st = statSync(join(dir, name));
      const pages = extname(name).toLowerCase() === ".pdf" ? keptPages(join(dir, name), r) : null;
      out.push({ folder, label, name, size: st.size, date: st.mtime.toISOString().slice(0, 10), pages });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

/** The route; the first drawing of the first pages behind (its promise, for the tests). */
export function filesRoute(app: Hono, f: FileFolders | undefined, r: Run = run, ra: RunAsync = runAsync): Promise<void> | undefined {
  if (!f) return undefined;
  const page = pageStore(ra);
  let drawing: Promise<void> | undefined;
  // Each PDF's first page, newest first, one at a time; a round already going is not started twice.
  const drawFirst = (files: FirmFile[]) => (drawing ??= (async () => {
    for (const x of files) {
      const p = x.pages ? path(x.folder, x.name) : null;
      if (p) await page(p, 1); // one gone or unreadable meanwhile: null, and the next
    }
  })().finally(() => (drawing = undefined)));
  // Only a file the list would show: in a shown folder, a path it walks (so no "..", hidden or filtered-out file).
  const path = (folder: string, name: string) => {
    const d = f.shown[folder], dir = d && okPath(name) ? dirOf(d) : null;
    return dir && walk(dir, d!).includes(name) ? join(dir, name) : null;
  };
  const order = Object.entries(f.shown).map(([folder, d]) => ({ folder, label: d.label }));
  app.get("/api/files", (c) => {
    const files = listFiles(f, r);
    void drawFirst(files);
    return c.json({ folders: order, files });
  });
  app.get("/api/files/:folder/:name", (c) => {
    const p = path(c.req.param("folder"), c.req.param("name"));
    if (!p) return c.json({ error: "no such file" }, 404);
    return c.body(new Uint8Array(readFileSync(p)), 200, { "content-type": typeOf(p), "cache-control": "no-store" });
  });
  app.get("/api/files/:folder/:name/page/:n", async (c) => {
    const p = path(c.req.param("folder"), c.req.param("name")), n = Number(c.req.param("n"));
    if (!p || !p.toLowerCase().endsWith(".pdf")) return c.json({ error: "no such PDF" }, 404);
    if (!Number.isInteger(n) || n < 1) return c.json({ error: "bad page" }, 400);
    const jpg = await page(p, n);
    if (jpg) void page(p, n + 1); // the next one, before it is asked for
    return jpg ? c.body(new Uint8Array(jpg), 200, { "content-type": "image/jpeg", "cache-control": "no-store" }) : c.json({ error: "no such page" }, 404);
  });
  // The one write: the phone's file goes to the upload folder under a fresh name.
  app.post("/api/files", async (c) => {
    const name = cleanName(c.req.query("name") ?? "");
    const body = Buffer.from(await c.req.arrayBuffer());
    if (body.length === 0) return c.json({ error: "empty file" }, 400);
    if (body.length > MAX_UPLOAD) return c.json({ error: "file over 20 MB" }, 413);
    const dir = f.shown[f.upload]!.dir;
    mkdirSync(dir, { recursive: true });
    const saved = freeName(dir, name);
    writeFileSync(join(dir, saved), body, { flag: "wx" });
    return c.json({ folder: f.upload, name: saved });
  });
  return f.warm ? Promise.resolve().then(() => drawFirst(listFiles(f, r))) : undefined;
}
