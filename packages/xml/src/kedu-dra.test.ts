// DRA as KEDU 5.7: made-up payer only (NIP 1111111111; the PESEL is the one in the ZUS test data set).
import { expect, test } from "bun:test";
import { type KpirMonth, gr, zusMonths } from "@ksiegowosc/domain";
import { type DraPayer, draXml, healthBaseUsed, peselBirthDate, peselValid } from "./kedu-dra";
import { ensureKeduXsd } from "./xsd";

const PAYER: DraPayer = { nip: "1111111111", pesel: "18111193241", firstName: "Jan", lastName: "Testowy" };
const START = "2026-02-02";
// February 2026 - April 2027; the gains differ so the health base is the gain in some months and the floor in others.
const kpir: KpirMonth[] = [
  ["2026-02", 300_000], ["2026-03", 900_000], ["2026-04", 900_000], ["2026-05", 900_000], ["2026-06", 900_000],
  ["2026-07", 900_000], ["2026-08", 900_000], ["2026-09", 900_000], ["2026-10", 900_000],
  ["2026-11", 900_000], ["2026-12", 200_000], ["2027-01", 1_200_000], ["2027-02", 900_000], ["2027-03", 900_000],
  ["2027-04", 900_000],
].map(([period, income]) => ({ period: period as string, income: gr(income as number), costs: gr(0) }));
const at = (p: string, sickness = false) => zusMonths(kpir, { firmStart: START, sickness }).find((m) => m.period === p)!;
const field = (xml: string, block: string, p: number) =>
  new RegExp(`<${block}>.*?<p${p}>([^<]*)</p${p}>.*?</${block}>`).exec(xml)?.[1];

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureKeduXsd().catch((e) => (console.warn(`KEDU schema tests skipped: ${e}`), "")) : "";
const valid = (xml: string) => Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });

test("PESEL check digit and birth date, across centuries", () => {
  expect(peselValid(PAYER.pesel)).toBe(true);
  expect(peselBirthDate(PAYER.pesel)).toBe("1918-11-11");
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const make = (ten: string) => ten + ((10 - (w.reduce((s, x, i) => s + x * Number(ten[i]), 0) % 10)) % 10);
  expect(peselBirthDate(make("0523151234"))).toBe("2005-03-15");
  expect(peselBirthDate(make("9992311234"))).toBe("1899-12-31");
  expect(peselValid("18111193242")).toBe(false);
  expect(() => peselBirthDate("18111193242")).toThrow(/check digit/);
});

test("preferential month without sickness: self-payer columns, code 0570 0 0, sums add up", () => {
  const z = at("2027-02");
  const { xml, sums } = draXml(z, PAYER, { createdOn: "2027-03-05" });
  expect(xml).toContain("<I><p1>6</p1><p2><p1>01</p1><p2>2027-02</p2></p2></I>");
  expect(xml).toContain("<II><p1>1111111111</p1><p3>18111193241</p3><p7>TESTOWY</p7><p8>JAN</p8><p9>1918-11-11</p9></II>");
  expect(xml).toContain("<III><p1>1</p1><p3>1.67</p3></III>");
  // 30% of 4950 zł = 1485 zł: pension 289.87, disability 118.80, accident 24.80.
  expect([1, 2, 3, 4, 5, 6, 19, 20, 21, 22, 23, 24, 37].map((p) => field(xml, "IV", p))).toEqual(
    ["289.87", "118.80", "408.67", "289.87", "118.80", "408.67", "0.00", "24.80", "24.80", "0.00", "24.80", "24.80", "433.47"]);
  expect(field(xml, "IV", 9)).toBe("0.00");
  // January's gain 12000 zł less December's social ZUS 420.86 zł -> 9% = 1042.12 zł.
  expect(z.health).toBe(gr(104_212));
  expect([1, 2, 5, 7].map((p) => field(xml, "VI", p))).toEqual(["0.00", "1042.12", "1042.12", "1042.12"]);
  expect(field(xml, "IX", 2)).toBe("1475.59");
  expect(sums.toPay).toBe(gr(147_559));
  expect(xml).toContain("<X><p1><p1>0570</p1><p2>0</p2><p3>0</p3></p1><p2>1485.00</p2><p4>1485.00</p4><p5>11579.14</p5></X>");
  expect(xml).toContain("<XI><p1>true</p1><p2>11579.14</p2><p3>11579.14</p3><p4>1042.12</p4></XI>");
  expect(xml).toContain("<XIII><p1>2027-03-05</p1></XIII>");
});

test("the floor: a low gain puts the least wage (4806 zł until 2027-01) in the health base", () => {
  const z = at("2027-01"); // December's gain 2000 zł less social ZUS is below the floor
  expect(healthBaseUsed(z)).toBe(gr(480_600));
  const { xml } = draXml(z, PAYER, { createdOn: "2027-02-05" });
  expect(xml).toContain("<XI><p1>true</p1><p2>1579.14</p2><p3>4806.00</p3><p4>432.54</p4></XI>");
});

test("ulga na start: only the health part, code 0540, no social bases", () => {
  const { xml, sums } = draXml(at("2026-08"), PAYER, { createdOn: "2026-09-05" });
  expect(field(xml, "IV", 37)).toBe("0.00");
  expect(xml).toContain("<X><p1><p1>0540</p1><p2>0</p2><p3>0</p3></p1><p5>9000.00</p5></X>");
  expect(sums.toPay).toBe(gr(81_000));
});

test("sickness chosen: its base goes in X p3 and its sum in IV 19/22", () => {
  const { xml, sums } = draXml(at("2027-02", true), PAYER, { createdOn: "2027-03-05" });
  expect(field(xml, "IV", 19)).toBe("36.38");
  expect(field(xml, "IV", 22)).toBe("36.38");
  expect(xml).toContain("</p1><p2>1485.00</p2><p3>1485.00</p3><p4>1485.00</p4><p5>");
  expect(sums.social).toBe(gr(43_347 + 3_638));
});

test("refuses April (yearly health settlement), a bad NIP, a long name", () => {
  expect(() => draXml(at("2027-04"), PAYER, { createdOn: "2027-05-05" })).toThrow(/block XII/); // kedu-dra-year.test.ts
  expect(() => draXml(at("2027-02"), { ...PAYER, nip: "1111111112" }, { createdOn: "2027-03-05" })).toThrow(/NIP/);
  expect(() => draXml(at("2027-02"), { ...PAYER, lastName: "X".repeat(32) }, { createdOn: "2027-03-05" })).toThrow(/31/);
});

test.skipIf(!xmllint || !XSD)("each DRA passes the ZUS KEDU 5.7 schema", () => {
  for (const [p, sick] of [["2026-02", false], ["2026-08", false], ["2027-01", false], ["2027-02", true], ["2027-03", false]] as const) {
    const { xml } = draXml(at(p, sick), { ...PAYER, regon: "123456785" }, { createdOn: "2027-03-05" });
    const r = valid(xml);
    expect(`${p}: ${r.stderr.toString()}`).toContain("validates");
  }
});
