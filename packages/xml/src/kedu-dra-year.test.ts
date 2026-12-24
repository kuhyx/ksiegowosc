// The April DRA after a skala or liniowy year (EWD 2.27 zał. 1, block XII p4-p20, p28-p29): made-up payer and sums.
import { expect, test } from "bun:test";
import { type KpirMonth, add, gr, healthYearParts, zusMonths } from "@ksiegowosc/domain";
import { type DraPayer, type YearPart, draXml } from "./kedu-dra";
import { ensureKeduXsd } from "./xsd";

const PAYER: DraPayer = { nip: "1111111111", pesel: "18111193241", firstName: "Jan", lastName: "Testowy" };
const kpir: KpirMonth[] = ["2027-01", "2027-02", "2027-03", "2027-04"].map((period) => ({ period, income: gr(900_000), costs: gr(0) }));
const apr = zusMonths(kpir, { firmStart: "2026-02-02", sickness: false }).at(-1)!;
const block = (xml: string, b: string) => new RegExp(`<${b}>(.*?)</${b}>`).exec(xml)?.[1];
const field = (xml: string, b: string, p: number) => new RegExp(`<p${p}>([^<]*)</p${p}>`).exec(block(xml, b) ?? "")?.[1];

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureKeduXsd().catch((e) => (console.warn(`KEDU schema tests skipped: ${e}`), "")) : "";
const valid = (xml: string) => Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });

// ZUS DRA guide, example 10: a gain of 120000 zł, 10800 zł due and 10800 zł paid by month.
const ex10: YearPart = { year: 2026, income: gr(12_000_000), base: gr(12_000_000), due: gr(1_080_000), monthly: gr(1_080_000) };

test("skala: p4-p12 as in the ZUS guide's example 10 (p7 left out), the totals p28-p29 at zero", () => {
  const { xml, sums } = draXml(apr, PAYER, { createdOn: "2027-05-05", skalaYear: ex10 });
  expect(block(xml, "XII")).toBe("<p1>2026</p1><p2>false</p2><p3>false</p3><p4>true</p4><p5>120000.00</p5><p6>false</p6>"
    + "<p8>120000.00</p8><p9>10800.00</p9><p10>10800.00</p10><p11>0.00</p11><p12>0.00</p12><p28>0.00</p28><p29>0.00</p29>");
  expect(sums.health).toBe(apr.health);
});

test("skala: a top-up joins April's health in VI and IX; a refund stays in XII", () => {
  const up = draXml(apr, PAYER, { createdOn: "2027-05-05", skalaYear: { ...ex10, due: gr(1_100_000) } });
  expect([11, 12, 28, 29].map((p) => field(up.xml, "XII", p))).toEqual(["200.00", "0.00", "200.00", "0.00"]);
  expect(up.sums.health).toBe(add(apr.health, gr(20_000)));
  expect(field(up.xml, "IX", 2)).toBe((up.sums.toPay / 100).toFixed(2));
  // 12 months February-January, a gain of 110000 zł, 10000 zł paid: ZUS owes 100 zł back.
  const ms = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"];
  const h = healthYearParts("skala", gr(11_000_000), ms, [gr(1_000_000)]);
  const back = draXml(apr, PAYER, { createdOn: "2027-05-05", skalaYear: { year: 2026, ...h } });
  expect([8, 9, 10, 11, 12, 28, 29].map((p) => field(back.xml, "XII", p)))
    .toEqual(["110000.00", "9900.00", "10000.00", "0.00", "100.00", "0.00", "100.00"]);
  expect(back.sums.health).toBe(apr.health);
});

test("liniowy: p13-p20 (no tax field), skala's part left out", () => {
  const h = healthYearParts("liniowy", gr(2_100_000), ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"], [gr(216_270)]);
  const { xml } = draXml(apr, PAYER, { createdOn: "2027-05-05", liniowyYear: { year: 2026, ...h } });
  expect(block(xml, "XII")).toBe("<p1>2026</p1><p2>false</p2><p3>false</p3><p13>true</p13><p14>21000.00</p14><p15>false</p15>"
    + "<p16>24030.00</p16><p17>2162.70</p17><p18>2162.70</p18><p19>0.00</p19><p20>0.00</p20><p28>0.00</p28><p29>0.00</p29>");
});

test("April needs block XII unless the firm ran no month last year; XII only in April; one year in all parts", () => {
  expect(() => draXml(apr, PAYER, { createdOn: "2027-05-05" })).toThrow(/block XII/);
  expect(draXml(apr, PAYER, { createdOn: "2027-05-05", noYearBefore: true }).xml).not.toContain("<XII>");
  const mar = zusMonths(kpir, { firmStart: "2026-02-02", sickness: false })[2]!;
  expect(() => draXml(mar, PAYER, { createdOn: "2027-04-05", skalaYear: ex10 })).toThrow(/April DRA only/);
  const ry = { year: 2025, revenue: gr(0), base: gr(0), due: gr(0), monthly: gr(0) };
  expect(() => draXml(apr, PAYER, { createdOn: "2027-05-05", skalaYear: ex10, ryczaltYear: ry })).toThrow(/different years/);
});

test.skipIf(!xmllint || !XSD)("the skala and liniowy April DRAs pass the ZUS KEDU 5.7 schema", () => {
  const li = { ...ex10, base: gr(2_403_000) };
  for (const o of [{ skalaYear: ex10 }, { liniowyYear: li }, { skalaYear: { ...ex10, due: gr(1_100_000) } }]) {
    expect(valid(draXml(apr, PAYER, { createdOn: "2027-05-05", ...o }).xml).stderr.toString()).toContain("validates");
  }
});
