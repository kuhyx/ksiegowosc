// DRA on 19% (EWD 2.27 zał. 1, block XI p5-p8): made-up payer and sums.
import { expect, test } from "bun:test";
import { type KpirMonth, gr, healthMinimum, healthOnLiniowy, zusMonths } from "@ksiegowosc/domain";
import { type DraPayer, draXml } from "./kedu-dra";
import { ensureKeduXsd } from "./xsd";

const PAYER: DraPayer = { nip: "1111111111", pesel: "18111193241", firstName: "Jan", lastName: "Testowy" };
const at = (p: string, income: number) => {
  const kpir: KpirMonth[] = ["2027-01", "2027-02"].map((period) => ({ period, income: gr(income), costs: gr(0) }));
  const z = zusMonths(kpir, { firmStart: "2026-06-08", sickness: false }).find((m) => m.period === p)!;
  return { ...z, health: healthOnLiniowy(z.healthBase ?? gr(0), healthMinimum(p)) };
};
const block = (xml: string, b: string) => new RegExp(`<${b}>(.*?)</${b}>`).exec(xml)?.[1];
const field = (xml: string, b: string, p: number) => new RegExp(`<p${p}>([^<]*)</p${p}>`).exec(block(xml, b) ?? "")?.[1];

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureKeduXsd().catch((e) => (console.warn(`KEDU schema tests skipped: ${e}`), "")) : "";
const valid = (xml: string) => Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });

test("a 19% month: block XI p5-p8 (last month's gain, the base, 4.9%), X p5 the same base", () => {
  const z = at("2027-02", 1_050_000); // January's gain 10500 zł, no social ZUS paid in it (December was ulga na start)
  expect(z.health).toBe(gr(51_450));
  const { xml, sums } = draXml(z, PAYER, { createdOn: "2027-03-05", liniowy: true });
  expect(block(xml, "XI")).toBe("<p5>true</p5><p6>10500.00</p6><p7>10500.00</p7><p8>514.50</p8>");
  expect(field(xml, "X", 5)).toBe("10500.00");
  expect(sums.health).toBe(gr(51_450));
  if (XSD) expect(valid(xml).exitCode).toBe(0);
});

test("the floor: when 4.9% of the gain is below 9% of the least wage, the least wage is the base", () => {
  const z = at("2027-02", 500_000); // 4.9% of 5000 zł = 245 zł < 445.50 zł
  const { xml } = draXml(z, PAYER, { createdOn: "2027-03-05", liniowy: true });
  expect(block(xml, "XI")).toBe("<p5>true</p5><p6>5000.00</p6><p7>4950.00</p7><p8>445.50</p8>");
  if (XSD) expect(valid(xml).exitCode).toBe(0);
});

test("a month cannot be on ryczałt and on 19% at once", () => {
  const z = at("2027-02", 500_000);
  expect(() => draXml(z, PAYER, { createdOn: "2027-03-05", liniowy: true, ryczalt: { revenueSoFar: gr(1), base: gr(1) } })).toThrow(/not both/);
});
