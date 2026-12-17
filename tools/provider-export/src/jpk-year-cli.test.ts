// jpk-year-cli: a made-up firm (NIP 1111111111, the ZUS test-set PESEL) in a temp HOME; a fake white list, a fake
// schema check; the send is only simulated (nothing leaves the machine).
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type JpkYearDeps, SCHEMAS, lintXml, run } from "./jpk-year-cli";

const tmp = mkdtempSync(join(tmpdir(), "jpk-year-cli-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const put = (f: string, v: unknown) => (mkdirSync(join(f, ".."), { recursive: true }), writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)));

const inv = {
  number: "1/06/2026", invoice_date: "2026-06-30", sale_date: "2026-06-30", net_price: 1_000_000, currency: "PLN", tax_price: 0,
  services: [{ tax_symbol: "np", name: "Software development" }], client_company_name: "Acme Inc.", client_country: "US",
  client_tax_code: "12-3456789", client_street: "Main St", client_street_number: "5", client_post_code: "94105", client_city: "San Francisco",
};
const cost = { number: "K/1", issue_date: "2026-07-03", currency: "PLN", net_price: 20_000, tax_price: 0, seller_name: "Biuro", seller_tax_code: "5260250274", description: "Biuro rachunkowe" };
/** A fresh HOME with one snapshot; `tax` goes into tax.json. */
const home = (tax: object, books = [{ period: "2026-06-01", income_price: 1_000_000, expenses_price: 0 }, { period: "2026-07-01", income_price: 0, expenses_price: 20_000 }]) => {
  const h = mkdtempSync(join(tmp, "home-")), snap = join(h, ".local/share/ksiegowosc/provider/2027-02-28");
  put(join(snap, "invoices.json"), [inv]);
  put(join(snap, "invoices-full.json"), [inv]);
  put(join(snap, "costs.json"), [cost]);
  put(join(snap, "account.json"), [{ company_data: { tax_id: "1111111111", pesel: "18111193241", owner_name: "Jan", owner_surname: "Testowy" } }]);
  put(join(snap, "books.json"), books);
  put(join(h, ".config/ksiegowosc/tax.json"), { firmStart: "2026-06-08", taxOffice: "1471", ...tax });
  return h;
};
const asked: string[] = [];
const wl: JpkYearDeps["fetch"] = async (url) => (asked.push(url), {
  status: 200, json: async () => ({ result: { subject: { workingAddress: "PROSTA 1, 00-001 WARSZAWA", residenceAddress: null } } }),
});
const deps = (h: string, out: string[], o: Partial<JpkYearDeps> = {}): Partial<JpkYearDeps> => ({
  home: h, today: "2027-03-01", generatedAt: "2027-03-01T10:00:00Z", log: (s) => out.push(s), fetch: wl, xmllint: "/usr/bin/xmllint",
  schemas: { JPK_EWP: async () => "/ewp.xsd", JPK_PKPIR: async () => "/pkpir.xsd" }, lint: () => ({ exitCode: 0, stderr: "" }), ...o,
});

test("skala: JPK_PKPIR of last year, checked, saved mode 600, and a simulated send; 'send' only says it never sends", async () => {
  const h = home({ pitIncome: { 2025: "1234.56" } }), out: string[] = [];
  const linted: string[] = [];
  const code = await run(["send"], deps(h, out, { lint: (bin, xsd, xml) => (linted.push(bin, xsd, xml.slice(0, 5)), { exitCode: 0, stderr: "" }) }));
  expect(code).toBe(0);
  expect(linted).toEqual(["/usr/bin/xmllint", "/pkpir.xsd", "<?xml"]);
  expect(asked).toEqual(["https://wl-api.mf.gov.pl/api/search/nip/5260250274?date=2026-07-03"]);
  const file = join(h, ".local/share/ksiegowosc/jpk-year/JPK_PKPIR_2026.xml");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).toContain("<K_5B>PROSTA 1, 00-001 WARSZAWA</K_5B>");
  expect(readdirSync(file.replace(/\.xml$/, ".sim")).sort()).toEqual(["AuthData.xml", "InitUpload.xml", "JPK_PKPIR_2026.xml.zip.aes"].sort());
  expect(out[0]).toBe("The tool never sends (read-only): it simulates the send instead.");
  expect(out[1]).toMatch(/^JPK_PKPIR for 2026: 2 line\(s\), passes the MF schema \(books from .*2027-02-28\)$/);
  expect(out[2]).toMatch(/^income +10000\.00 {3}provider +10000\.00 {2}same$/);
  expect(out[3]).toMatch(/^costs +200\.00 {3}provider +200\.00 {2}same$/);
  expect(out[4]).toBe(`saved to ${file}`);
  expect(out.filter((l) => l.startsWith("  ")).every((l) => l.startsWith("  ok "))).toBe(true);
  expect(out.at(-1)).toBe("The provider sends it by 30 April 2027, with the PIT-36; this file is your check (docs/jpk-year.md).");
});

test("ryczałt korekta: JPK_EWP from addresses.json, no costs line; no PIT sum for the gate fails the simulation", async () => {
  const h = home({ form: { 2026: "ryczalt12" } }, [{ period: "2026-06-01", income_price: 999, expenses_price: 0 }]), out: string[] = [];
  put(join(h, ".config/ksiegowosc/addresses.json"), { 5260250274: "ul. Krótka 2, 00-002 Warszawa" });
  const n = asked.length;
  expect(await run(["2026", "korekta"], deps(h, out))).toBe(1);
  expect(asked.length).toBe(n);
  const file = join(h, ".local/share/ksiegowosc/jpk-year/JPK_EWP_2026_korekta.xml");
  expect(readFileSync(file, "utf8")).toContain("<CelZlozenia>2</CelZlozenia>");
  expect(existsSync(join(file.replace(/\.xml$/, ".sim"), "AuthData.xml"))).toBe(false);
  expect(out.some((l) => l.startsWith("costs"))).toBe(false);
  expect(out[1]).toMatch(/provider +9\.99 {2}DIFF$/);
  expect(out).toContain('  MISSING the PIT przychód for 2025, the gate\'s proof of who you are: run "ksiegowosc pit-income 2025"');
  expect(out.at(-1)).toContain("with the PIT-28;");
});

test("no provider KPiR months: the sums stand alone", async () => {
  const h = home({ pitIncome: { 2025: "1.00" } }, []), out: string[] = [];
  await run([], deps(h, out));
  expect(out[1]).toMatch(/^income +10000\.00$/);
  expect(out[2]).toMatch(/^costs +200\.00$/);
});

test("it stops with no snapshot, no xmllint, or a file the MF schema refuses", async () => {
  const out: string[] = [];
  await expect(run([], deps(mkdtempSync(join(tmp, "empty-")), out))).rejects.toThrow("no snapshot: run `cli.ts export` first");
  const h = home({});
  await expect(run([], deps(h, out, { xmllint: null }))).rejects.toThrow("xmllint is missing");
  await expect(run([], deps(h, out, { lint: () => ({ exitCode: 1, stderr: "bad element" }) }))).rejects.toThrow("the file fails the MF schema:\nbad element");
  expect(existsSync(join(h, ".local/share/ksiegowosc/jpk-year"))).toBe(false);
  expect(Object.keys(SCHEMAS).sort()).toEqual(["JPK_EWP", "JPK_PKPIR"]);
});

test("lintXml runs xmllint offline against the schema", () => {
  const xsd = join(tmp, "a.xsd");
  put(xsd, `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="A" type="xs:int"/></xs:schema>`);
  const bin = Bun.which("xmllint");
  if (!bin) return; // libxml2 not installed here
  expect(lintXml(bin, xsd, "<A>1</A>").exitCode).toBe(0);
  const bad = lintXml(bin, xsd, "<A>x</A>");
  expect(bad.exitCode).not.toBe(0);
  expect(bad.stderr.toString()).toContain("not a valid value");
});
