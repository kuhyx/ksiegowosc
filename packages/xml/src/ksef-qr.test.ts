import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { invoiceQrLink, qrLabel } from "./ksef-qr";

test("KOD I link: the form of the kody-qr.md sample", () => {
  const xml = "<Faktura>x</Faktura>";
  const h = createHash("sha256").update(xml).digest("base64url");
  expect(h).not.toMatch(/[+/=]/);
  expect(invoiceQrLink("1111111111", "2026-02-01", xml)).toBe(`https://qr-test.${["ksef", "mf", "gov", "pl"].join(".")}/invoice/1111111111/01-02-2026/${h}`);
  expect(invoiceQrLink("1111111111", "2026-02-01", Buffer.from(xml))).toBe(invoiceQrLink("1111111111", "2026-02-01", xml));
  expect(() => invoiceQrLink("111", "2026-02-01", xml)).toThrow(/NIP/);
  expect(() => invoiceQrLink("1111111111", "01-02-2026", xml)).toThrow(/date/);
});

test("the label under the QR", () => {
  expect(qrLabel("5265877635-20250916-0200A0D6723E-C2")).toBe("5265877635-20250916-0200A0D6723E-C2");
  expect(qrLabel(undefined)).toBe("OFFLINE");
});
