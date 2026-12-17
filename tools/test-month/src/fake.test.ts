import { expect, test } from "bun:test";
import { type Purchase, type Sale, gr, vatMonth } from "@ksiegowosc/domain";
import { buildFa3, type Fa3Invoice } from "@ksiegowosc/xml";
import { Faker, crc8, fakeKsefNumber, sameShape, sellerNip } from "./fake";
import { sameShape as sameSums } from "./month";

test("crc8 gives the check pair of a KSeF number (the MF sample UPO's number)", () => {
  expect(crc8("5265877635-20250916-0200A0D6723E")).toBe("C2");
  const n = fakeKsefNumber("2222222222", "2026-11-30");
  expect(n).toMatch(/^2222222222-20261130-[0-9A-F]{12}-[0-9A-F]{2}$/);
  expect(n.slice(-2)).toBe(crc8(n.slice(0, -3)));
});

test("the seller NIP suits KSeF, the JPK schema and the MF test gate", () => {
  for (let i = 0; i < 200; i++) {
    const n = sellerNip();
    expect(Number(n[9]) % 2).toBe(0);
    expect(n.slice(1, 3)).not.toBe("00");
  }
});

test("sameShape keeps the form of an id and changes its content", () => {
  const x = sameShape("4276970QH", () => 0);
  expect(x).toBe("0000000AA");
});

const REAL_NAME = "Real Client Ltd", REAL_ID = "4276970QH";
const sale = (number: string, ksef: Sale["ksef"]): Sale => ({
  number, issueDate: "2026-11-30", workEnd: "2026-11-30", kind: "np-28b", net: gr(1_000_000),
  buyer: { name: REAL_NAME, country: "IE", taxId: REAL_ID }, ksef,
});
const buy = (number: string, seller: Purchase["seller"], ksef: Purchase["ksef"]): Purchase =>
  ({ number, issueDate: "2026-11-10", receivedOn: "2026-11-10", seller, ksef, kind: "domestic", net: gr(10000), vat: gr(2300) });

test("a fake month holds none of the real names or ids, and sums the same", () => {
  const f = new Faker();
  const sales = [sale("1/11/2026", { mode: "ksef", number: "5265877635-20261130-0200A0D6723E-C2", assignedOn: "2026-11-30" })];
  const buys = [buy("FV/REAL/77", { name: "Real Shop sp. z o.o.", country: "PL", taxId: "5265877635" },
    { mode: "ksef", number: "5265877635-20261110-0200A0D6723E-11", assignedOn: "2026-11-10" })];
  const fs = sales.map((s) => f.sale(s, `${f.nip}-20261207-0123456789AB-CD`)), fb = buys.map((b) => f.purchase(b));
  const text = JSON.stringify([fs, fb]);
  for (const real of [REAL_NAME, REAL_ID, "Real Shop", "5265877635", "FV/REAL"]) expect(text).not.toContain(real);
  expect(fs[0]!.ksef).toEqual({ mode: "ksef", number: `${f.nip}-20261207-0123456789AB-CD`, assignedOn: "2026-11-30" });
  expect(fb[0]!.ksef.number).toMatch(/^\d{10}-20261110-[0-9A-F]{12}-[0-9A-F]{2}$/);
  expect(sameSums(vatMonth("2026-11", sales, buys), vatMonth("2026-11", fs, fb)).ok).toBe(true);
  expect(sameSums(vatMonth("2026-11", sales, buys), vatMonth("2026-11", fs, [])).ok).toBe(false);
});

test("one real buyer maps to one fake buyer, in the invoice and in the books", () => {
  const f = new Faker();
  const inv: Fa3Invoice = {
    generatedAt: "2026-11-30T03:36:59Z", systemInfo: "Provider",
    seller: { nip: "5265877635", name: "Real Me", country: "PL", addressL1: "Real Street 5" },
    buyer: { name: REAL_NAME, country: "IE", addressL1: "Real Road 1", nip: `IE${REAL_ID}` }, currency: "PLN",
    issueDate: "2026-11-30", number: "1/11/2026", saleDate: "2026-11-30",
    lines: [{ name: "Real project X", unit: "szt.", quantity: 1, unitNet: gr(1_000_000), net: gr(1_000_000), rate: "np I" }],
    reverseCharge: true, notes: [{ key: "Uwagi", value: "real note" }],
    payment: { due: "2026-12-14", form: 6, account: "12345678901234567890123456", bankName: "Real Bank" },
  };
  const x = f.invoice(inv, "2026-12-07T10:00:00Z"), xml = buildFa3(x);
  for (const real of [REAL_NAME, REAL_ID, "Real Me", "Real Street", "Real Road", "Real project", "real note", "1234567890", "Real Bank", "5265877635"])
    expect(xml).not.toContain(real);
  expect(xml).toContain("<tns:P_15>10000</tns:P_15>");
  expect(x.seller.nip).toBe(f.nip);
  expect(x.buyer.nip).toBe(`IE${f.sale(sale("1/11/2026", { mode: "outside" })).buyer.taxId}`);
  expect([x.issueDate, x.saleDate, x.number, x.payment.due]).toEqual([inv.issueDate, inv.saleDate, inv.number, inv.payment.due]);
});
