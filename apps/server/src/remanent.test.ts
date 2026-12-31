import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adoptSigned, hasPades, remanentHtml, remanentName } from "./remanent";

test("adoptSigned: a signed spis from the phone or Downloads becomes the signed one; an unsigned one does not", () => {
  const root = mkdtempSync(join(tmpdir(), "adopt-")), docs = join(root, "docs"), phone = join(docs, "z-telefonu"), dl = join(root, "dl");
  mkdirSync(phone, { recursive: true });
  mkdirSync(dl);
  writeFileSync(join(phone, "spis-z-natury-2026-12-31.pdf"), "%PDF-1.7 no signature");
  writeFileSync(join(phone, "inny.pdf"), "%PDF-1.7 /ByteRange /Contents");
  expect(adoptSigned(docs, [phone, dl, join(root, "none")], 2026)).toBe(false);
  writeFileSync(join(dl, "spis-z-natury-2026-12-31_signed.pdf"), "%PDF-1.7 /ByteRange [0 42 46 0] /Contents <ab>");
  expect(adoptSigned(docs, [phone, dl], 2026)).toBe(true);
  expect(readFileSync(join(docs, "spis-z-natury-2026-12-31-podpisany.pdf"), "utf8")).toContain("/ByteRange");
  expect(adoptSigned(docs, [], 2026)).toBe(true);
  expect(hasPades(Buffer.from("x /ByteRange /Contents"))).toBe(false);
  // The same signed file that a viewer saved anew: shorter than its signature says, or with the bytes moved.
  expect(hasPades(Buffer.from("%PDF-1.7 /ByteRange [0 42 46 9] /Contents <ab>"))).toBe(false);
  expect(hasPades(Buffer.from("%PDF-1.7 /ByteRange [0 40 44 0] /Contents <ab>"))).toBe(false);
});

test("the zero spis z natury names the firm, the day, the zero and the law", () => {
  const h = remanentHtml({ name: "A & B", owner: "Jan Kowalski", nip: "5250000000", address: "Prosta 1" }, 2026);
  expect(h).toContain("na dzień 31.12.2026 r.");
  expect(h).toContain("A &amp; B");
  expect(h).toContain("Spis zakończono na pozycji 1.");
  expect(h).toContain("art. 24 ust. 2");
  expect(remanentName(2026)).toBe("spis-z-natury-2026-12-31.pdf");
});
