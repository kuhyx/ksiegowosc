// dra on a change of tax form from 1 January (ZUS notice on January 2023): made-up account and sales.
import { expect, test } from "bun:test";
import { type Sale, gr } from "@ksiegowosc/domain";
import { draFor } from "./dra";
import type { Settings } from "./snapshot";

const ACCOUNT = [{ company_data: { tax_id: "111-111-11-11", pesel: "18111193241", regon: "", owner_name: "Jan", owner_surname: "Testowy" } }];
const S: Settings = { taxOffice: "", firmStart: "2026-06-08", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const sale = (date: string, net: number): Sale => ({
  number: `x/${date}`, issueDate: date, workEnd: date, buyer: { name: "B", country: "DE" }, kind: "np-28b", net: gr(net),
} as unknown as Sale);
const books = { sales: ["2026-10-15", "2026-12-15", "2027-01-15"].map((d) => sale(d, 1_000_000)), buys: [] };
const run = (form: Settings["form"], today: string) => draFor(books, [], ACCOUNT, { ...S, form }, today);

test("same form: January pays 9% of December's gain", () => {
  expect(run({}, "2027-02-07").sums.health).toBe(gr(90_000));
});

test("skala to 19%: January pays the floor, and the April DRA settles 2026 on skala and January on 19%", () => {
  const jan = run({ 2027: "liniowy" }, "2027-02-07");
  // December's 10000 zł was a skala gain: the base is the least wage of 1 February 2026, 9% of it.
  expect(jan.sums.health).toBe(gr(43_254));
  expect(jan.xml).toContain("<XI><p5>true</p5><p6>0.00</p6><p7>4806.00</p7><p8>432.54</p8></XI>");
  const apr = run({ 2027: "liniowy" }, "2027-05-07");
  // Skala: June-December, 7 x 4806 zł floor; paid 6 floors and 900 zł for November. 19%: January alone, at the floor.
  expect(apr.xml).toContain("<p4>true</p4><p5>20000.00</p5><p6>false</p6><p8>33642.00</p8><p9>3027.78</p9><p10>3495.24</p10>"
    + "<p11>0.00</p11><p12>467.46</p12><p13>true</p13><p14>0.00</p14><p15>false</p15><p16>4806.00</p16><p17>432.54</p17>"
    + "<p18>432.54</p18><p19>0.00</p19><p20>0.00</p20><p28>0.00</p28><p29>467.46</p29></XII>");
});

test("ryczałt to skala: January pays the floor and gets a skala part next to the ryczałt year", () => {
  const form = { 2026: "ryczalt12", 2027: "skala" } as const;
  expect(run(form, "2027-02-07").xml).toContain("<XI><p1>true</p1><p2>0.00</p2><p3>4806.00</p3><p4>432.54</p4></XI>");
  const apr = run(form, "2027-05-07");
  expect(apr.xml).toContain("<p4>true</p4><p5>0.00</p5><p6>false</p6><p8>4806.00</p8><p9>432.54</p9><p10>432.54</p10>");
  expect(apr.xml).toContain("<p21>true</p21><p22>20000.00</p22>");
});

test("skala to ryczałt: January on ryczałt goes in next year's ryczałt settlement, not this one", () => {
  const apr = run({ 2027: "ryczalt12" }, "2027-05-07");
  expect(apr.xml).toContain("<p8>33642.00</p8>"); // June-December only
  expect(apr.xml).not.toContain("<p13>true</p13>");
  expect(apr.xml).not.toContain("<p21>true</p21>");
});
