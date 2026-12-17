// For the tests of druk.ts and its users: a made-up print form as `pdftotext -bbox` gives it, and tools that make
// no real PDF. Each box 1..last has its row: the number, a "❑", a comb of 12 cells and a printed comma; box 1 also
// says "PESEL", boxes 6 and 10 the words their checks name ("❑ indywidualnie", "❑ złożenie").
import { writeFileSync } from "node:fs";
import type { DrukTools } from "./druk";

const word = (text: string, x0: number, y0: number, x1: number, y1: number) =>
  `<word xMin="${x0}" yMin="${y0}" xMax="${x1}" yMax="${y1}">${text}</word>`;

/** The `pdftotext -bbox` of a one-page form with boxes 1..last. */
export function fakeBbox(last = 600): string {
  const rows: string[] = [];
  for (let n = 1; n <= last; n++) {
    const y = 20 * n, low = y + 8;
    rows.push(word(`${n}.`, 20, y, 30, y + 7), word("❑", 40, low, 48, low + 7), word(`└${"─┴".repeat(11)}─┘`, 100, low, 196, low + 7),
      word(",", 300, low, 302, low + 7));
    if (n === 1) rows.push(word("PESEL", 220, y, 250, y + 7));
    if (n === 6 || n === 10) rows.push(word("❑", 400, low, 408, low + 7), word(n === 6 ? "indywidualnie" : "złożenie", 410, low, 460, low + 7));
  }
  return `<doc><page width="595.44" height="${20 * last + 40}">${rows.join("")}</page></doc>`;
}

/** Tools for `fakeBbox`: each PDF written holds its arguments, so a test can see what was done. */
export function fakeTools(bbox = fakeBbox()): DrukTools & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    bbox: (f) => (calls.push(["bbox", f]), bbox),
    pdf: (html, out) => (calls.push(["pdf", out]), writeFileSync(out, html)),
    pdftk: (args) => {
      calls.push(["pdftk", ...args]);
      writeFileSync(args[args.length - 1]!, `%PDF-1.4 ${args.join(" ")}`);
    },
  };
}

// The shape of podatki.gov.pl's list (checked 2026-12-12): a year block, then a link per form version.
const yearOf = (y: number, links: string) => `<div class="col-sm-auto year mb-3" data-year="${y}"><a class="year-link" data-year="${y}">`
  + `<h3>${y}</h3></a>${links}</div>`;
const link = (url: string, name: string) => `<a href="${url}" target="_blank">\n   <h3>${name}</h3>\n</a>`;
/** podatki.gov.pl's list of print forms: PIT-36(33) and PIT/B(23) for 2026, PIT-36(32) for 2025. */
export const PAGE = `<a href="/x"><h3>PIT-36(1)</h3></a>${yearOf(2026, link("u33", "PIT-36(33)") + link("ub", "PIT/B(23)"))}`
  + yearOf(2025, link("u32", "PIT-36(32)") + link("u31k", "PIT-36L(20)"));

