import { expect, test } from "bun:test";
import { type Transfer, gr } from "@ksiegowosc/domain";
import { qrRows, qrencode, withQr } from "./qr";

const zus: Transfer = { due: "2026-12-22", to: "ZUS", account: "1".repeat(26), amount: gr(123456), title: "Skladki ZUS 2026-11", what: "ZUS" };
const tax: Transfer = { ...zus, to: "mikrorachunek", tax: { idType: "N", id: "1", period: "26M11", symbol: "PPL" } };

test("a ZUS transfer: its ZBP text goes to qrencode; the modules come back as rows of 1 and 0", () => {
  const seen: string[] = [];
  const rows = qrRows(zus, (t) => { seen.push(t); return "##  ##\n  ####\n"; });
  expect(seen).toEqual([`|PL|${"1".repeat(26)}|123456|ZUS|Skladki ZUS 2026-11|||`]);
  expect(rows).toEqual(["101", "011"]);
});

test("no code for a tax transfer, nor when qrencode is missing or fails", () => {
  expect(qrRows(tax, () => "##")).toBeNull();
  expect(qrRows(zus, () => null)).toBeNull();
  expect(withQr(tax)).toEqual({ ...tax, qr: null });
});

test.skipIf(!Bun.which("qrencode"))("the real qrencode: a square code", () => {
  const rows = withQr(zus, qrencode).qr!;
  expect(rows.length).toBeGreaterThan(20);
  expect(rows.every((r) => r.length === rows.length && /^[01]+$/.test(r))).toBe(true);
  expect(qrencode("x".repeat(8000))).toBeNull(); // too long for any QR version
});
