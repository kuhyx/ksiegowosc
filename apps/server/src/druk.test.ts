import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { druk, drukTools, fillDruk, joinPdfs, label, overlayHtml, type Page, parseBbox, place, type Word } from "./druk";
import { fakeBbox, fakeTools } from "./fake-druk";

/* eslint-disable @typescript-eslint/no-explicit-any */

const w = (text: string, x0: number, y0: number, x1 = x0 + 8, y1 = y0 + 7): Word => ({ text, x0, y0, x1, y1 });
const page = (...words: Word[]): Page => ({ width: 600, height: 800, words });

test("parseBbox: the pages, their size and words, entities undone; a page with no size is A4", () => {
  const html = `<doc><page width="100.5" height="200"><word xMin="1" yMin="2.5" xMax="3" yMax="4">a&amp;b</word>`
    + `<word xMin="5" yMin="6" xMax="7" yMax="8">&nbsp;</word></page><page></page></doc>`;
  expect(parseBbox(html)).toEqual([
    { width: 100.5, height: 200, words: [{ x0: 1, y0: 2.5, x1: 3, y1: 4, text: "a&b" }, { x0: 5, y0: 6, x1: 7, y1: 8, text: "&nbsp;" }] },
    { width: 595.44, height: 841.68, words: [] },
  ]);
});

test("label: the first box number not inside a sentence; a later page; none throws", () => {
  const pages = [page(w("z", 10, 10), w("poz.", 20, 10), w("7.", 30, 10), w("z", 10, 50), w("7.", 30, 60)), page(w("8.", 10, 10))];
  expect(label(pages, 7)).toEqual({ page: 0, w: pages[0]!.words[4]! });
  expect(label(pages, 8).page).toBe(1);
  expect(() => label(pages, 9)).toThrow("no box 9 on the form");
});

describe("place", () => {
  test("an amount at the printed comma, minus for a loss; whole złote at 'zł'; złote and grosze at 'zł,' and 'gr'", () => {
    const p = page(w("1.", 20, 20), w(",", 100, 30), w("2.", 200, 20), w("zł", 300, 30), w("3.", 20, 60), w("zł,", 80, 70), w("gr", 120, 70));
    expect(place([p], [{ n: 1, amount: -123456 }, { n: 2, zl: 50 }, { n: 3, amount: 705 }])).toEqual([
      { page: 0, x: 98.5, y: 36, text: "-1234", right: true }, { page: 0, x: 109.5, y: 36, text: "56" },
      { page: 0, x: 297, y: 36, text: "50", right: true },
      { page: 0, x: 77, y: 76, text: "7", right: true }, { page: 0, x: 117, y: 76, text: "05", right: true },
    ]);
  });

  test("an amount with only 'zł' gets its grosze after a comma; a box with no mark of its own sits level with its row", () => {
    const p = page(w("1.", 20, 20), w("zł", 100, 30), w(",", 150, 120), w(",", 120, 120), w("2.", 200, 100), w("3.", 400, 300), w("4.", 400, 330));
    expect(place([p], [{ n: 1, amount: 1000 }, { n: 2, zl: 3 }, { n: 3, amount: 1 }])).toEqual([
      { page: 0, x: 97, y: 36, text: "10,00", right: true },
      { page: 0, x: 572, y: 126, text: "3", right: true },
      { page: 0, x: 572, y: 326, text: "0,01", right: true },
    ]);
  });

  test("text in capitals under the number, kept above the next box", () => {
    const p = page(w("1.", 20, 20), w("2.", 20, 30));
    expect(place([p], [{ n: 1, text: "łódź" }, { n: 2, text: "x" }])).toEqual([
      { page: 0, x: 22, y: 27, text: "ŁÓDŹ" }, { page: 0, x: 22, y: 50, text: "X" },
    ]);
  });

  test("a comb: one digit a cell; too many digits or no comb throws", () => {
    const p = page(w("1.", 20, 20), w("└──┴──┴──┘", 20, 30, 60), w("2.", 20, 100), w("3.", 20, 200), w("└─-─┘", 20, 210, 40));
    expect(place([p], [{ n: 1, comb: "1-2" }]).map((m) => [m.x, m.y, m.text, m.center])).toEqual([[28, 32.5, "1", true], [40, 32.5, "2", true]]);
    expect(place([p], [{ n: 3, comb: "9" }])[0]!.x).toBe(34);
    expect(() => place([p], [{ n: 1, comb: "1234" }])).toThrow("box 1 holds 3 digits, not 4");
    expect(() => place([p], [{ n: 2, comb: "1" }])).toThrow("no comb in box 2");
  });

  test("a check in the box's ❑ or in the ❑ before a word; a strike through a word; what is missing throws", () => {
    const p = page(w("1.", 20, 20), w("❑", 60, 40), w("❑", 30, 30), w("2.", 20, 100), w("❑", 30, 100), w("tak", 40, 100), w("❑", 80, 100), w("nie", 90, 100),
      w("PESEL", 150, 100, 170));
    expect(place([p], [{ n: 1, check: true }, { n: 2, check: true, word: "nie" }, { n: 2, strike: "PESEL" }])).toEqual([
      { page: 0, x: 33.68, y: 32, text: "X", center: true, size: 11 }, { page: 0, x: 83.68, y: 102, text: "X", center: true, size: 11 },
      { page: 0, x: 149, y: 103.5, line: 22 },
    ]);
    expect(() => place([p], [{ n: 2, check: true, word: "może" }])).toThrow("no check box in box 2 (może)");
    expect(() => place([p], [{ n: 2, strike: "NIP" }])).toThrow("no NIP in box 2");
    const bare = page(w("1.", 20, 20));
    expect(() => place([bare], [{ n: 1, check: true }])).toThrow("no check box in box 1");
  });
});

test("overlayHtml: a page per page of the form, each mark where it goes, text escaped; no pages: A4", () => {
  const pages = [page(), { width: 300, height: 400, words: [] }];
  const html = overlayHtml(pages, [
    { page: 0, x: 10, y: 20, text: "a<b&" }, { page: 0, x: 100, y: 20, text: "9", right: true },
    { page: 1, x: 50, y: 20, text: "X", center: true, size: 11 }, { page: 1, x: 5, y: 6, line: 7 }, { page: 1, x: 1, y: 2 },
  ]);
  expect(html).toContain("@page{size:600pt 800pt;margin:0}");
  expect(html).toContain('<div class="p" style="width:600pt;height:800pt"><b style="left:10pt;top:12.98pt;font-size:9pt">a&lt;b&amp;</b>'
    + '<b style="right:500pt;top:12.98pt;font-size:9pt">9</b></div>');
  expect(html).toContain('<b style="left:30pt;width:40pt;text-align:center;top:11.42pt;font-size:11pt">X</b>'
    + '<i style="left:5pt;top:5.6pt;width:7pt"></i><b style="left:1pt;top:-5.02pt;font-size:9pt"></b>');
  expect(overlayHtml([], [])).toContain("@page{size:595.44pt 841.68pt;margin:0}");
});

test("fillDruk prints the marks and stamps them on the form; joinPdfs puts files together", () => {
  const t = fakeTools(fakeBbox(3)), dir = mkdtempSync(join(tmpdir(), "druk-t-"));
  fillDruk(t, "form.pdf", [{ n: 2, amount: 100 }], join(dir, "out.pdf"));
  expect(t.calls.map((c) => c[0])).toEqual(["bbox", "pdf", "pdftk"]);
  expect(t.calls[2]!.slice(1, 3)).toEqual(["form.pdf", "multistamp"]);
  expect(readFileSync(join(dir, "out.pdf"), "utf8")).toContain("output");
  expect(existsSync(t.calls[1]![1]!)).toBe(false); // the overlay's folder is gone
  joinPdfs(t, ["a.pdf", "b.pdf"], join(dir, "ab.pdf"));
  expect(t.calls[3]).toEqual(["pdftk", "a.pdf", "b.pdf", "cat", "output", join(dir, "ab.pdf")]);
});

test("druk: fetched once and kept; a failed or non-PDF answer throws and keeps nothing", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "druki-")), "druki");
  const got: string[] = [];
  const get = (body: string, ok = true) => async (url: string) =>
    (got.push(url), { ok, status: ok ? 200 : 404, arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer });
  await expect(druk(dir, "A.pdf", "u1", get("x", false))).rejects.toThrow("podatki.gov.pl gave 404 for the form A.pdf");
  await expect(druk(dir, "A.pdf", "u2", get("<html>"))).rejects.toThrow("the form A.pdf from podatki.gov.pl is not a PDF");
  expect(await druk(dir, "A.pdf", "u3", get("%PDF-1.7"))).toBe(join(dir, "A.pdf"));
  expect(await druk(dir, "A.pdf", "u4", get("other"))).toBe(join(dir, "A.pdf"));
  expect(got).toEqual(["u1", "u2", "u3"]);
  expect(readFileSync(join(dir, "A.pdf"), "utf8")).toBe("%PDF-1.7");
});

test("drukTools: pdftotext and pdftk, a failure with what they said", () => {
  const ran: string[][] = [];
  const t = drukTools((_, out) => writeFileSync(out, "x"), (cmd, args) => {
    ran.push([cmd, ...args]);
    if (args[0] === "bad") return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("broken") };
    if (args[0] === "mute") return { status: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
    return { status: 0, stdout: Buffer.from("<doc/>"), stderr: Buffer.alloc(0) };
  });
  expect(t.bbox("f.pdf")).toBe("<doc/>");
  t.pdftk(["a", "cat"]);
  expect(ran).toEqual([["pdftotext", "-bbox", "f.pdf", "-"], ["pdftk", "a", "cat"]]);
  expect(() => t.pdftk(["bad"])).toThrow("pdftk failed: broken");
  expect(() => t.pdftk(["mute"])).toThrow("pdftk failed: exit null");
  // The real pdftotext, on a file that is not there.
  expect(() => drukTools(t.pdf).bbox("/nonexistent/x.pdf")).toThrow("pdftotext failed");
  expect((t.pdf as any).length).toBe(2);
});
