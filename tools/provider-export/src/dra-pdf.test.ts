import { expect, test } from "bun:test";
import { type ZusMonth, gr } from "@ksiegowosc/domain";
import { draXml } from "@ksiegowosc/xml/kedu-dra";
import { draBlock, draHtml, zl } from "./dra-pdf";

// Made-up payer: checksum-valid NIP and PESEL, no real person.
const payer = { nip: "1234563218", pesel: "44051401359", firstName: "Jan", lastName: "Testowy" };
const month = (period: string, scheme: ZusMonth["scheme"]): ZusMonth => ({
  period, scheme, base: gr(140_000), pension: gr(27_328), disability: gr(11_200), sickness: gr(3_430), accident: gr(2_324),
  labourFund: gr(0), social: gr(44_282), healthBase: gr(500_000), health: gr(45_000),
} as ZusMonth);

test("a block's top fields; a nested p stays inside its parent; a missing block is empty", () => {
  expect(draBlock("<I><p1>6</p1><p2><p1>01</p1><p2>2026-11</p2></p2></I>", "I")).toEqual({ 1: "6", 2: "<p1>01</p1><p2>2026-11</p2>" });
  expect(draBlock("<I/>", "XII")).toEqual({});
});

test("amounts as zł with spaces", () => {
  expect(zl("1234567.05")).toBe("1 234 567,05 zł");
  expect(zl("12")).toBe("12,00 zł");
  expect(zl("")).toBe("");
  expect(zl(undefined)).toBe("");
});

test("skala: the form's blocks and sums", () => {
  const h = draHtml(draXml(month("2026-11", "preferential"), payer, { createdOn: "2026-12-07" as never }).xml);
  for (const s of ["Identyfikator deklaracji: 01 11-2026", "<th>Nazwisko</th><td>TESTOWY</td>", "<th>Emerytalne</th><td>273,28 zł",
    "Razem (37)</th><td>442,82 zł", "Składka zdrowotna</th><td>450,00 zł", "preferencyjne składki (0570)",
    "Forma opodatkowania</th><td>skala podatkowa", "Dochód z poprzedniego miesiąca</th><td>5 000,00 zł", "To nie jest wydruk ZUS"]) {
    expect(h).toContain(s);
  }
  expect(h).not.toContain("XII. ROCZNE");
  expect(h).not.toContain("REGON");
});

test("liniowy, ryczałt, the April settlement, an odd title; an empty file", () => {
  const li = draHtml(draXml(month("2026-10", "ulgaNaStart"), payer, { createdOn: "2026-11-07" as never, liniowy: true }).xml);
  expect(li).toContain("Forma opodatkowania</th><td>podatek liniowy");
  expect(li).toContain("ulga na start (0540)");
  const ry = draHtml(draXml(month("2026-04", "full"), payer, { createdOn: "2026-05-07" as never,
    ryczalt: { revenueSoFar: gr(4_000_000), base: gr(800_000) },
    ryczaltYear: { year: 2025, revenue: gr(1), base: gr(1), due: gr(10_000), monthly: gr(9_000) } }).xml);
  expect(ry).toContain("Forma opodatkowania</th><td>ryczałt");
  expect(ry).toContain("Przychód od początku roku</th><td>40 000,00 zł");
  expect(ry).toContain("XII. ROCZNE ROZLICZENIE SKŁADKI ZDROWOTNEJ");
  expect(ry).toContain("Do dopłaty</th><td>10,00 zł");
  expect(draHtml("<X><p1><p1>9999</p1></p1></X>")).toContain("Kod tytułu ubezpieczenia</th><td>9999");
  const empty = draHtml("");
  expect(empty).toContain("Identyfikator deklaracji: </p>");
  expect(empty).not.toContain("III. LICZBA");
});
