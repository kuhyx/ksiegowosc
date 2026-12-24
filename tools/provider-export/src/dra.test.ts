// dra: made-up account (NIP 1111111111, the ZUS test-set PESEL) and made-up sales.
import { expect, test } from "bun:test";
import { type Sale, gr } from "@ksiegowosc/domain";
import { draFor, draPayer } from "./dra";
import type { Settings } from "./snapshot";

const ACCOUNT = [{ firm: { tax_id: "111-111-11-11", pesel: "18111193241", regon: "", ownerFirst: "Jan", ownerLast: "Testowy" } }];
const S: Settings = { taxOffice: "", firmStart: "2026-02-02", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const sale = (date: string, net: number): Sale => ({
  number: `x/${date}`, issueDate: date, workEnd: date, buyer: { name: "B", country: "DE" }, kind: "np-28b", net: gr(net),
} as unknown as Sale);

test("payer: NIP and names from account.json, PESEL from tax.json when the provider masks it", () => {
  expect(draPayer(ACCOUNT, {})).toEqual({ nip: "1111111111", pesel: "18111193241", firstName: "Jan", lastName: "Testowy" });
  const masked = [{ firm: { ...ACCOUNT[0]!.firm, pesel: "181111*****", regon: "123456785" } }];
  expect(() => draPayer(masked, {})).toThrow(/tax.json/);
  expect(draPayer(masked, { pesel: "18111193241" })).toMatchObject({ pesel: "18111193241", regon: "123456785" });
  expect(() => draPayer(masked, { pesel: "90010112349" })).toThrow(/differs/);
  expect(() => draPayer([{ firm: { pesel: "18111193241" } }], {})).toThrow(/NIP/);
});

test("default month is last month; the provider's sum is compared; months out of range refused", () => {
  const books = { sales: [], buys: [] };
  const fees = [{ period: "2026-11-01", correction: false, totalSum: 85340 }];
  const r = draFor(books, fees, ACCOUNT, S, "2026-12-07");
  expect(r.period).toBe("2026-11");
  expect(r.sums.toPay).toBe(gr(85340)); // preferential ZUS, no gain: social plus the health floor
  expect(r.provider).toEqual({ sum: gr(85340), same: true });
  expect(r.xml).toContain("<p2>2026-11</p2>");
  expect(draFor(books, [{ ...fees[0], totalSum: 1 }], ACCOUNT, S, "2026-12-07").provider?.same).toBe(false);
  expect(() => draFor(books, fees, ACCOUNT, S, "2026-12-07", "2026-01")).toThrow(/outside/);
  expect(() => draFor(books, fees, ACCOUNT, S, "2026-12-07", "2027-01")).toThrow(/outside/);
  expect(() => draFor(books, fees, ACCOUNT, S, "2026-12-07", "2026-1")).toThrow(/YYYY-MM/);
  expect(draFor({ sales: [sale("2026-10-15", 1_000_000)], buys: [] }, [], ACCOUNT, S, "2026-12-07").sums.health).toBe(gr(86_212));
});

test("ryczałt: a month shows its band in block XI; the April after a ryczałt year sets that year right in XII", () => {
  const R: Settings = { ...S, form: { 2026: "ryczalt12", 2027: "skala" } };
  const books = { sales: [sale("2026-06-10", 30_000_000), sale("2026-11-10", 10_000_000)], buys: [] };
  const nov = draFor(books, [], ACCOUNT, R, "2026-12-07");
  expect(nov.xml).toContain("<p12>true</p12><p13>400000.00</p13>");
  expect(nov.sums.health).toBe(gr(149_504)); // 9% of 180% of 9228.64 zł: past 300000 zł since 1 January
  const apr = draFor(books, [], ACCOUNT, R, "2027-05-07");
  expect(apr.xml).toContain("<XII><p1>2026</p1>");
  expect(apr.xml).toContain("<p21>true</p21><p22>400000.00</p22>");
  // Paid by band month by month; due: every month of the year at the top band.
  expect(apr.xml).toContain("<p24>16445.44</p24><p25>9136.38</p25><p26>7309.06</p26>");
  expect(apr.xml).toContain("<XI><p1>true</p1>"); // 2027 back on skala
  expect(apr.sums.health).toBe(gr(730_906 + 44_550)); // the top-up plus April's skala floor (9% of 4950 zł)
});

test("skala: the April DRA sets last year's health right in XII p4-p12; a firm new this year gets none", () => {
  const books = { sales: [sale("2026-10-15", 1_000_000)], buys: [] };
  const apr = draFor(books, [], ACCOUNT, S, "2027-05-07", "2027-04");
  // The gain is below 12 months (February-January) x 4806 zł = 57672 zł, so the floor is the base: 5190.48 zł due.
  // More was paid than due: ZUS owes us 429.58 zł.
  expect(apr.xml).toContain("<XII><p1>2026</p1><p2>false</p2><p3>false</p3><p4>true</p4><p5>8737.42</p5><p6>false</p6>"
    + "<p8>57672.00</p8><p9>5190.48</p9><p10>5620.06</p10><p11>0.00</p11><p12>429.58</p12><p28>0.00</p28><p29>429.58</p29></XII>");
  expect(apr.sums.health).toBe(gr(44_550)); // April's own floor (9% of 4950 zł); the refund needs a request (RZS-R)
  const late = draFor(books, [], ACCOUNT, { ...S, firmStart: "2027-02-01" }, "2027-05-07", "2027-04");
  expect(late.xml).not.toContain("<XII>");
});

test("19%: a month fills block XI p5-p8; the April after a 19% year fills XII p13-p20", () => {
  const L: Settings = { ...S, form: { 2026: "liniowy" } };
  const sales = ["2026-10-15", "2026-11-15", "2026-12-15", "2027-01-15", "2027-02-15", "2027-03-15"].map((d) => sale(d, 1_000_000));
  const nov = draFor({ sales, buys: [] }, [], ACCOUNT, L, "2026-12-07");
  expect(nov.sums.health).toBe(gr(46_938)); // 4.9% of October's gain after social ZUS
  expect(nov.xml).toContain("<XI><p5>true</p5><p6>9579.14</p6><p7>9579.14</p7><p8>469.38</p8></XI>");
  const apr = draFor({ sales, buys: [] }, [], ACCOUNT, L, "2027-05-05");
  expect(apr.xml).toMatch(/<XII><p1>2026<\/p1><p2>false<\/p2><p3>false<\/p3><p13>true<\/p13>/);
});
