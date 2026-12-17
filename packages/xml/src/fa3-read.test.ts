import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { buildFakeCostFa3 } from "./fa3-fake-cost";
import { grosze, ksefNumberDate, purchaseFromFa3, readFa3 } from "./fa3-read";
import { ensureFa3Xsd } from "./xsd";

const SELLER = "1111111111", US = "2222222222", KSEF = `${SELLER}-20261208-0100001AF629-AF`;
const xml = buildFakeCostFa3({ sellerNip: SELLER, buyerNip: US, number: "FV 7/12/2026", day: "2026-12-07",
  net: gr(10005), generatedAt: "2026-12-07T10:00:00Z" });

test("grosze and the KSeF number date", () => {
  expect(grosze("1234.5")).toBe(gr(123450));
  expect(grosze("10000")).toBe(gr(1_000_000));
  expect(grosze("-0.07")).toBe(gr(-7));
  expect(() => grosze("1.234")).toThrow();
  expect(ksefNumberDate(KSEF)).toBe("2026-12-08");
  expect(() => ksefNumberDate("x")).toThrow(/KSeF number/);
});

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureFa3Xsd().catch(() => "") : "";
test.skipIf(!xmllint || !XSD)("the fake cost invoice passes the FA(3) schema", () => {
  const p = Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });
  expect(p.stderr.toString()).toContain("validates");
  expect(p.exitCode).toBe(0);
});

test("reads a 23 % cost invoice into a Purchase received on the KSeF day", () => {
  const f = readFa3(xml);
  expect(f).toMatchObject({ sellerNip: SELLER, buyerNip: US, number: "FV 7/12/2026", issueDate: "2026-12-07",
    currency: "PLN", kind: "VAT", net: gr(10005), vat: gr(2301), gross: gr(12306) });
  const { purchase } = purchaseFromFa3(xml, KSEF, US);
  expect(purchase).toEqual({
    number: "FV 7/12/2026", issueDate: "2026-12-07", receivedOn: "2026-12-08",
    seller: { name: "Dostawca Testowy sp. z o.o. (fikcyjny)", country: "PL", taxId: SELLER },
    ksef: { mode: "ksef", number: KSEF, assignedOn: "2026-12-08" }, kind: "domestic", net: gr(10005), vat: gr(2301),
  });
});

test("any prefix, entities and several rates", () => {
  const x = xml.replace(/tns:/g, "a:").replace('xmlns:tns=', 'xmlns:a=').replace("(fikcyjny)</a:Nazwa>", "&amp; s-ka</a:Nazwa>")
    .replace("<a:P_15>123.06</a:P_15>", "<a:P_13_2>100</a:P_13_2><a:P_14_2>8</a:P_14_2><a:P_13_7>50</a:P_13_7><a:P_15>281.06</a:P_15>");
  const f = readFa3(x);
  expect(f.sellerName).toBe("Dostawca Testowy sp. z o.o. & s-ka");
  expect([f.net, f.vat, f.gross]).toEqual([gr(25005), gr(3101), gr(28106)]);
});

test("refuses what it cannot book safely", () => {
  expect(() => purchaseFromFa3(xml, KSEF, "3333333333")).toThrow(/buyer NIP/);
  expect(() => purchaseFromFa3(xml, `3333333333-20261208-0100001AF629-AF`, US)).toThrow(/seller's/);
  expect(() => purchaseFromFa3(xml.replace(">VAT<", ">KOR<"), KSEF, US)).toThrow(/KOR invoice/);
  expect(() => purchaseFromFa3(xml.replace(">PLN<", ">EUR<"), KSEF, US)).toThrow(/EUR/);
  expect(() => purchaseFromFa3(xml.replace("<tns:P_15>123.06", "<tns:P_15>123.07"), KSEF, US)).toThrow(/not the total/);
  expect(() => readFa3(xml.replace("<tns:P_15>", "<tns:P_13_10>1</tns:P_13_10><tns:P_15>"))).toThrow(/P_13_10; book it by hand/);
  expect(() => readFa3(xml.replace('kodSystemowy="FA (3)"', 'kodSystemowy="FA (2)"'))).toThrow(/not FA \(3\)/);
  expect(() => readFa3("<x/>")).toThrow(/not a FA invoice/);
});

test("numeric entities, a missing field and a foreign seller", () => {
  expect(readFa3(xml.replace("(fikcyjny)</tns:Nazwa>", "&#261;&#38;</tns:Nazwa>")).sellerName).toBe("Dostawca Testowy sp. z o.o. ą&");
  expect(() => readFa3(xml.replace(/<tns:KodWaluty>PLN<\/tns:KodWaluty>/, "<tns:KodWaluty> </tns:KodWaluty>"))).toThrow(/no KodWaluty/);
  expect(() => purchaseFromFa3(xml.replace("<tns:KodKraju>PL", "<tns:KodKraju>DE"), KSEF, US)).toThrow(/seller country DE/);
});
