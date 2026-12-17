// JPK_PKPIR(3) and JPK_EWP(4): a made-up taxpayer (NIP 2222222222) and made-up books.
import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { type BookLine, type YearHeader, buildJpkEwp, buildJpkPkpir } from "./jpk-pd";
import { ensureEwpXsd, ensurePkpirXsd } from "./xsd";

const T = { nip: "2222222222", firstName: "Jan", lastName: "Testowy", birthDate: "1980-01-01", email: "jan@example.com" };
const H: YearHeader = { generatedAt: "2027-03-21T09:30:47Z", purpose: 1, taxOffice: "1471", from: "2026-01-01", to: "2026-12-31" };
const sale = (date: string, net: number, doc: string): BookLine => ({
  date, doc, country: "DE", taxId: "DE123456789", party: "Kunde GmbH & Co", address: "Hauptstr. 1, 10115 Berlin, DE",
  what: "Usługi programistyczne", income: gr(net), cost: gr(0),
});
const LINES: BookLine[] = [
  sale("2026-07-31", 1_500_000, "2/07/2026"),
  { date: "2026-07-05", doc: "FV 7/2026", ksef: "5260250274-20260705-0100A0B0C0D0-8F", country: "PL", taxId: "5260250274",
    party: "Biuro Sp. z o.o.", address: "ul. Prosta 1, 00-001 Warszawa", what: "Najem biurka", income: gr(0), cost: gr(50_000) },
  sale("2026-06-30", 1_000_000, "1/06/2026"),
];
const field = (xml: string, n: string) => [...xml.matchAll(new RegExp(`<${n}>([^<]*)</${n}>`, "g"))].map((m) => m[1]);

const xmllint = Bun.which("xmllint");
const xsd = async (f: () => Promise<string>) => (xmllint ? await f().catch((e) => (console.warn(`schema tests skipped: ${e}`), "")) : "");
const [PKPIR, EWP] = [await xsd(ensurePkpirXsd), await xsd(ensureEwpXsd)];
const lint = (xml: string, s: string) =>
  Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", s, "-"], { stdin: Buffer.from(xml) }).stderr.toString();

test("JPK_PKPIR: rows by date, sales in K_7/K_9, costs in K_13/K_14, P_3 the costs, P_4 the gain, the control sums", () => {
  const xml = buildJpkPkpir(H, T, LINES);
  expect(xml).toContain('<KodFormularza kodSystemowy="JPK_PKPIR (3)" wersjaSchemy="1-0">JPK_PKPIR</KodFormularza><WariantFormularza>3</WariantFormularza>');
  expect(field(xml, "K_3A")).toEqual(["1/06/2026", "FV 7/2026", "2/07/2026"]);
  expect(field(xml, "K_1")).toEqual(["1", "2", "3"]);
  expect(field(xml, "K_9")).toEqual(["10000.00", "15000.00"]);
  expect(field(xml, "K_14")).toEqual(["500.00"]);
  expect(field(xml, "K_5A")).toContain("Kunde GmbH &amp; Co");
  expect(xml).toContain("<P_1>0.00</P_1><P_2>0.00</P_2><P_3>500.00</P_3><P_4>24500.00</P_4>");
  expect(xml).toContain("<LiczbaWierszy>3</LiczbaWierszy><SumaPrzychodow>25000.00</SumaPrzychodow>");
  expect(xml).toContain("<etd:NIP>2222222222</etd:NIP>");
});

test("JPK_PKPIR refuses an empty book, a line out of the year, a blank address, a line both sale and cost", () => {
  expect(() => buildJpkPkpir(H, T, [])).toThrow(/LiczbaWierszy/);
  expect(() => buildJpkPkpir(H, T, [sale("2027-01-02", 1, "x")])).toThrow(/outside/);
  expect(() => buildJpkPkpir(H, T, [{ ...sale("2026-07-01", 1, "x"), address: " " }])).toThrow(/address/);
  expect(() => buildJpkPkpir(H, T, [{ ...sale("2026-07-01", 1, "x"), cost: gr(1) }])).toThrow(/either/);
  expect(() => buildJpkPkpir({ ...H, taxOffice: "14" }, T, LINES)).toThrow(/KodUrzedu/);
});

test("JPK_EWP: only the sales, each with its rate, the control sums", () => {
  const xml = buildJpkEwp(H, T, LINES);
  expect(xml).toContain('<KodFormularza kodSystemowy="JPK_EWP (4)" wersjaSchemy="1-0">JPK_EWP</KodFormularza><WariantFormularza>4</WariantFormularza>');
  expect(field(xml, "K_4")).toEqual(["1/06/2026", "2/07/2026"]);
  expect(field(xml, "K_9")).toEqual(["12", "12"]);
  expect(xml).toContain("<LiczbaWierszy>2</LiczbaWierszy><SumaPrzychodow>25000.00</SumaPrzychodow>");
  expect(() => buildJpkEwp(H, T, LINES.filter((l) => l.cost))).toThrow(/no sales/);
});

test.skipIf(!xmllint || !PKPIR || !EWP)("both pass the MF schemas", () => {
  expect(lint(buildJpkPkpir(H, T, LINES), PKPIR)).toContain("validates");
  expect(lint(buildJpkPkpir({ ...H, purpose: 2 }, { ...T, phone: "500600700" }, LINES, { cash: true }), PKPIR)).toContain("validates");
  expect(lint(buildJpkEwp(H, T, LINES), EWP)).toContain("validates");
});
