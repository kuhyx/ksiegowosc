// DRA on ryczałt (EWD 2.27 zał. 1, blocks XI p12-p17 and XII p21-p29): made-up payer and sums.
import { expect, test } from "bun:test";
import { type KpirMonth, add, gr, healthRyczalt, healthRyczaltBase, healthRyczaltYearParts, zusMonths } from "@ksiegowosc/domain";
import { type DraPayer, draXml } from "./kedu-dra";
import { ensureKeduXsd } from "./xsd";

const PAYER: DraPayer = { nip: "1111111111", pesel: "18111193241", firstName: "Jan", lastName: "Testowy" };
const kpir: KpirMonth[] = ["2027-01", "2027-02", "2027-03", "2027-04"]
  .map((period) => ({ period, income: gr(1_050_000), costs: gr(0) }));
const at = (p: string) => zusMonths(kpir, { firmStart: "2026-02-02", sickness: false }).find((m) => m.period === p)!;
const block = (xml: string, b: string) => new RegExp(`<${b}>(.*?)</${b}>`).exec(xml)?.[1];
const field = (xml: string, b: string, p: number) => new RegExp(`<p${p}>([^<]*)</p${p}>`).exec(block(xml, b) ?? "")?.[1];

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureKeduXsd().catch((e) => (console.warn(`KEDU schema tests skipped: ${e}`), "")) : "";
const valid = (xml: string) => Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });

const so = gr(2_100_000); // 21000 zł since 1 January: the lowest band (up to 60000 zł)
const febHealth = healthRyczalt("2027-02", so);
const feb = () => draXml({ ...at("2027-02"), health: febHealth }, PAYER,
  { createdOn: "2027-03-05", ryczalt: { revenueSoFar: so, base: healthRyczaltBase("2027-02", so) } });

test("a ryczałt month: block XI p12-p17 (revenue since 1 January, the band's base, health), X p5 the same base", () => {
  expect(febHealth).toBe(gr(49_835)); // 9% of 60% of 9228.64 zł
  const { xml, sums } = feb();
  expect(block(xml, "XI")).toBe("<p12>true</p12><p13>21000.00</p13><p14>false</p14><p16>5537.18</p16><p17>498.35</p17>");
  expect(field(xml, "X", 5)).toBe("5537.18");
  expect([2, 5, 7].map((p) => field(xml, "VI", p))).toEqual(["498.35", "498.35", "498.35"]);
  expect(sums.health).toBe(febHealth);
  expect(xml).not.toContain("<XII>");
});

// 2026 on ryczałt: 11 months, 400000 zł revenue (the top band, 180%), each month paid in the lowest band.
const parts = healthRyczaltYearParts(2026, gr(40_000_000), 11, Array(11).fill(gr(49_835)));
const year = { year: 2026, revenue: gr(40_000_000), base: parts.base, due: parts.due, monthly: parts.monthly };

test("April after a ryczałt year: block XII p1 and p21-p29; the top-up joins April's health in VI and IX", () => {
  expect(parts.rest).toBe(gr(1_096_359));
  const z = at("2027-04");
  const { xml, sums } = draXml(z, PAYER, { createdOn: "2027-05-05", ryczaltYear: year });
  expect(block(xml, "XII")).toBe("<p1>2026</p1><p2>false</p2><p3>false</p3><p21>true</p21><p22>400000.00</p22>"
    + "<p23>182727.05</p23><p24>16445.44</p24><p25>5481.85</p25><p26>10963.59</p26><p27>0.00</p27><p28>10963.59</p28><p29>0.00</p29>");
  const health = add(z.health, gr(1_096_359));
  expect(sums.health).toBe(health);
  expect(field(xml, "VI", 7)).toBe((health / 100).toFixed(2));
  expect(sums.toPay).toBe(add(z.social, health));
  expect(field(xml, "IX", 2)).toBe((sums.toPay / 100).toFixed(2));
});

test("April after a ryczałt year with too much paid: the refund only in XII (a request to ZUS), April's health as is", () => {
  const z = at("2027-04");
  const { xml, sums } = draXml(z, PAYER, { createdOn: "2027-05-05", ryczaltYear: { ...year, revenue: gr(1_000_000), due: gr(0) } });
  expect([26, 27, 28, 29].map((p) => field(xml, "XII", p))).toEqual(["0.00", "5481.85", "0.00", "5481.85"]);
  expect(sums.health).toBe(z.health);
});

test.skipIf(!xmllint || !XSD)("the ryczałt DRAs pass the ZUS KEDU 5.7 schema", () => {
  for (const xml of [feb().xml, draXml(at("2027-04"), PAYER, { createdOn: "2027-05-05", ryczaltYear: year }).xml]) {
    expect(valid(xml).stderr.toString()).toContain("validates");
  }
});
