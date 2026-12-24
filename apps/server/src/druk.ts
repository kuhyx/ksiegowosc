// An official print form (a "druk" PDF from podatki.gov.pl) filled in: the values are laid over the MF's own pages,
// each in its box. The boxes are found from the words of the PDF itself (poppler's pdftotext -bbox): a box's number
// ("87.") at its top left; in an amount box the printed comma between złote and grosze (or the "zł" of a whole-złoty
// box); the comb of a NIP, a year or a date ("└────┴────┘", one digit a cell); a check box ("❑"). The values go on a
// page of their own printed by Chromium (HTML, the same size), stamped on the form with pdftk (multistamp).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Word { text: string; x0: number; y0: number; x1: number; y1: number }
export interface Page { width: number; height: number; words: Word[] }

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unent = (s: string) => s.replace(/&(\w+);/g, (m, e: string) => ENT[e] ?? m);

/** The pages of `pdftotext -bbox` output. */
export function parseBbox(html: string): Page[] {
  return html.split(/<page\b/).slice(1).map((p) => {
    const size = /width="([\d.]+)" height="([\d.]+)"/.exec(p);
    const words = [...p.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map((m) => ({ x0: Number(m[1]), y0: Number(m[2]), x1: Number(m[3]), y1: Number(m[4]), text: unent(m[5]!) }));
    return { width: Number(size?.[1] ?? 595.44), height: Number(size?.[2] ?? 841.68), words };
  });
}

/** What goes into one box. `n`: the box number. amount: grosze (złote and grosze either side of the printed comma);
 * zl: whole złote; text: a line, in capitals; comb: digits, one a cell; check: an X in the box's "❑" or, with
 * `word`, in the "❑" just before that word after the box number; strike: a line through `word` after the number. */
export type Fill =
  | { n: number; amount: number } | { n: number; zl: number } | { n: number; text: string } | { n: number; comb: string }
  | { n: number; check: true; word?: string } | { n: number; strike: string };

/** A mark on a page: text with its left (or right, `right: true`) end at x and its baseline at y, or a line. */
export interface Mark { page: number; x: number; y: number; text?: string; right?: boolean; center?: boolean; size?: number; line?: number }

const NOT_A_LABEL = /^(poz\.?|z|i|lub|oraz|do|od|w|kwot|kwoty|kwotę|❑)$/i;

/** Where box `n` is: its number's word, the first one in the form not inside a sentence ("z poz. 292."). */
export function label(pages: Page[], n: number): { page: number; w: Word } {
  for (const [i, p] of pages.entries()) {
    const at = p.words.findIndex((w, k) => w.text === `${n}.` && !(k > 0 && NOT_A_LABEL.test(p.words[k - 1]!.text) && Math.abs(p.words[k - 1]!.y0 - w.y0) < 3));
    if (at >= 0) return { page: i, w: p.words[at]! };
  }
  throw new Error(`no box ${n} on the form`);
}

const LABEL = /^\d{1,3}\.$/;

/** The box's cell: from its number to the next box number on its right and the next one below it. */
function cell(p: Page, w: Word) {
  const labels = p.words.filter((v) => LABEL.test(v.text) && v !== w);
  const right = Math.min(p.width - 22, ...labels.filter((v) => Math.abs(v.y0 - w.y0) < 3 && v.x0 > w.x1).map((v) => v.x0 - 2));
  const bottom = Math.min(w.y0 + 64, ...labels.filter((v) => v.y0 > w.y0 + 3 && v.x0 < right && v.x1 > w.x0 - 2).map((v) => v.y0));
  return { right, bottom };
}

const inCell = (w: Word, l: Word, c: { right: number; bottom: number }) => w.x0 >= l.x0 - 4 && w.x1 <= c.right + 4 && w.y0 > l.y0 && w.y0 < c.bottom;
const near = (ws: Word[]) => ws.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)[0];

/** 5120000 → ["51200", "00"]. */
const parts = (g: number) => [String(Math.trunc(Math.abs(g) / 100)), String(Math.abs(g) % 100).padStart(2, "0")] as const;

/** Where each fill goes on the pages; throws when a box or its comb or check box is not there. */
export function place(pages: Page[], fills: Fill[]): Mark[] {
  return fills.flatMap((f): Mark[] => {
    const { page, w } = label(pages, f.n), p = pages[page]!, c = cell(p, w);
    const own = p.words.filter((v) => inCell(v, w, c));
    if ("amount" in f || "zl" in f) {
      const comma = "amount" in f ? near(own.filter((v) => v.text === ",")) : undefined;
      const zl = near(own.filter((v) => v.text === "zł" || v.text === "zł,")), gr = near(own.filter((v) => v.text === "gr"));
      const [z, g] = "amount" in f ? parts(f.amount) : [String(f.zl), ""], sign = "amount" in f && f.amount < 0 ? "-" : "";
      if (zl && gr && "amount" in f) {
        return [{ page, x: zl.x0 - 3, y: zl.y1 - 1, text: `${sign}${z}`, right: true }, { page, x: gr.x0 - 3, y: gr.y1 - 1, text: g, right: true }];
      }
      if (comma) {
        const y = comma.y1 - 1;
        return [{ page, x: comma.x0 - 1.5, y, text: `${sign}${z}`, right: true }, { page, x: comma.x1 + 1.5, y, text: g }];
      }
      const text = `${sign}${z}${"amount" in f ? `,${g}` : ""}`;
      if (zl) return [{ page, x: zl.x0 - 3, y: zl.y1 - 1, text, right: true }];
      // No mark of its own (the whole-złoty column of part E): level with the commas of its row.
      const row = p.words.filter((v) => v.text === "," && v.x1 < w.x0 && v.y0 > w.y0 && v.y0 < c.bottom).sort((a, b) => b.x0 - a.x0)[0];
      return [{ page, x: c.right - 6, y: row ? row.y1 - 1 : c.bottom - 4, text, right: true }];
    }
    if ("text" in f) return [{ page, x: w.x0 + 2, y: Math.min(w.y1 + 13, c.bottom - 3), text: f.text.toLocaleUpperCase("pl") }];
    if ("comb" in f) {
      const comb = near(p.words.filter((v) => v.text.startsWith("└") && v.y0 > w.y0 - 2 && v.y0 < w.y0 + 40 && v.x0 > w.x0 - 4 && v.x0 < c.right));
      if (!comb) throw new Error(`no comb in box ${f.n}`);
      const chars = [...comb.text], step = (comb.x1 - comb.x0) / chars.length, cells: number[] = [];
      let from = 0;
      for (const [i, ch] of chars.entries()) {
        if (i > 0 && /[┴┘]/.test(ch)) { cells.push(comb.x0 + ((from + i) / 2 + 0.5) * step); from = i; }
        if (ch === "-" || ch === "└") from = i;
      }
      const digits = [...f.comb.replace(/\D/g, "")];
      if (digits.length > cells.length) throw new Error(`box ${f.n} holds ${cells.length} digits, not ${digits.length}`);
      return digits.map((d, i) => ({ page, x: cells[i]!, y: comb.y0 + 2.5, text: d, center: true }));
    }
    if ("check" in f) {
      let box: Word | undefined;
      if (f.word) {
        const after = p.words.slice(p.words.indexOf(w)), at = after.find((v) => v.text === f.word);
        box = at && after.filter((v) => v.text === "❑" && v.x1 <= at.x0 + 1 && v.y1 > at.y0 && v.y0 < at.y1).sort((a, b) => b.x0 - a.x0)[0];
      } else box = near(own.filter((v) => v.text === "❑"));
      if (!box) throw new Error(`no check box in box ${f.n}${f.word ? ` (${f.word})` : ""}`);
      // The glyph's square sits low and a little left in its word box.
      return [{ page, x: box.x0 + (box.x1 - box.x0) * 0.46, y: box.y1 - 5, text: "X", center: true, size: 11 }];
    }
    const at = p.words.slice(p.words.indexOf(w)).find((v) => v.text === f.strike);
    if (!at) throw new Error(`no ${f.strike} in box ${f.n}`);
    return [{ page, x: at.x0 - 1, y: (at.y0 + at.y1) / 2, line: at.x1 - at.x0 + 2 }];
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pt = (v: number) => `${Math.round(v * 100) / 100}pt`;

/** The marks as pages of HTML, each the size of the form's page, to print and stamp on it. */
export function overlayHtml(pages: Page[], marks: Mark[]): string {
  const body = pages.map((p, i) => {
    const ms = marks.filter((m) => m.page === i).map((m) => {
      if (m.line) return `<i style="left:${pt(m.x)};top:${pt(m.y - 0.4)};width:${pt(m.line)}"></i>`;
      const size = m.size ?? 9, top = m.y - size * 0.78;
      const pos = m.right ? `right:${pt(p.width - m.x)}` : m.center ? `left:${pt(m.x - 20)};width:40pt;text-align:center` : `left:${pt(m.x)}`;
      return `<b style="${pos};top:${pt(top)};font-size:${pt(size)}">${esc(m.text ?? "")}</b>`;
    }).join("");
    return `<div class="p" style="width:${pt(p.width)};height:${pt(p.height)}">${ms}</div>`;
  }).join("");
  const p0 = pages[0] ?? { width: 595.44, height: 841.68 };
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${pt(p0.width)} ${pt(p0.height)};margin:0}
html,body{margin:0;padding:0}.p{position:relative;overflow:hidden;page-break-after:always}.p:last-child{page-break-after:auto}
b{position:absolute;font:normal 9pt/1 "DejaVu Sans Mono","Liberation Mono",monospace;color:#1a237e;white-space:pre}
i{position:absolute;height:0.8pt;background:#1a237e}</style></head><body>${body}</body></html>`;
}

export interface DrukTools {
  /** `pdftotext -bbox` of a PDF. */
  bbox: (pdf: string) => string;
  /** Prints HTML to a PDF (renderPdf). */
  pdf: (html: string, out: string) => void;
  /** Runs pdftk with these arguments; throws on a failure. */
  pdftk: (args: string[]) => void;
}

/** The form `druk` with `fills` on it, written to `out`. */
export function fillDruk(t: DrukTools, druk: string, fills: Fill[], out: string): void {
  const pages = parseBbox(t.bbox(druk)), dir = mkdtempSync(join(tmpdir(), "druk-"));
  try {
    t.pdf(overlayHtml(pages, place(pages, fills)), join(dir, "over.pdf"));
    t.pdftk([druk, "multistamp", join(dir, "over.pdf"), "output", out]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Several PDFs as one. */
export const joinPdfs = (t: Pick<DrukTools, "pdftk">, files: string[], out: string) => t.pdftk([...files, "cat", "output", out]);

type Get = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** The MF's PDF of a form, kept in `dir` under `name` once fetched (the forms do not change once out). */
export async function druk(dir: string, name: string, url: string, get: Get = fetch): Promise<string> {
  const f = join(dir, name);
  if (existsSync(f) && statSync(f).size > 0) return f;
  const r = await get(url);
  if (!r.ok) throw new Error(`podatki.gov.pl gave ${r.status} for the form ${name}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.subarray(0, 5).toString() !== "%PDF-") throw new Error(`the form ${name} from podatki.gov.pl is not a PDF`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${f}.part`, b);
  renameSync(`${f}.part`, f);
  return f;
}


type Spawn = (cmd: string, args: string[]) => { status: number | null; stdout: Buffer; stderr: Buffer };
const spawn: Spawn = (cmd, args) => {
  const r = spawnSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? Buffer.alloc(0), stderr: r.stderr ?? Buffer.alloc(0) };
};

/** poppler's pdftotext and pdftk on this PC; `pdf` prints HTML (renderPdf). */
export function drukTools(pdf: DrukTools["pdf"], run: Spawn = spawn): DrukTools {
  const ok = (cmd: string, args: string[]) => {
    const r = run(cmd, args);
    if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr.toString().slice(0, 300) || `exit ${r.status}`}`);
    return r.stdout.toString();
  };
  return { bbox: (f) => ok("pdftotext", ["-bbox", f, "-"]), pdf, pdftk: (args) => void ok("pdftk", args) };
}
