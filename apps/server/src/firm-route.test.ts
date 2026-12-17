import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { firmOf, firmRoute, iban } from "./firm-route";

const ACC = "12345678901234567890123456", ZUS = "98765432109876543210987654", FIRM = "11112222333344445555666677";

function snap() {
  const dir = mkdtempSync(join(tmpdir(), "2026-12-10T08-00-00-"));
  writeFileSync(join(dir, "invoices.json"), JSON.stringify([{ number: "1/12/2026", invoice_date: "2026-12-01", bank_account: `PL${FIRM}` }]));
  return dir;
}

const account = [{
  account_data: { email: "jan@example.invalid" },
  company_data: {
    company_name: "Jan Test", owner_name: "Jan", owner_surname: "Test", tax_id: "123-456-32-18", regon: "123456785", pesel: "440514*****",
    street: "Prosta 1/2", postal_code: "00-001", city: "Warszawa", mailing_street: "Skrytka 5", mailing_postal_code: "00-950", mailing_city: "Warszawa",
    business_activity_code: "62.01Z", phone_number: "",
  },
  accounting_settings: {
    vat_sales: { label: "zwolniony" }, vat_method: { label: "memoriałowa" }, zus: { label: "Ulga na start" },
    individual_tax_account_number: ACC, insurance_fee_account_number: "00 0000",
  },
  foundation_process: { company_started_at: "2026-06-01" },
}];
const settings = { pesel: "44051401359", taxOffice: "1435", taxOfficeName: "Urząd Skarbowy Warszawa-Test", firmStart: "2026-06-02", zusAccount: ZUS, form: { "2026": "ryczalt12" }, formWarnings: ["2026: inny"] };

test("firmOf: the firm, its taxes and ZUS, the firm account and the KSeF keys, each with what to copy", () => {
  const cfg = mkdtempSync(join(tmpdir(), "ks-firm-"));
  writeFileSync(join(cfg, "company.json"), JSON.stringify({ nip: "1234563218" }));
  writeFileSync(join(cfg, "ksef-read-token"), `20261210-EC-0123456789-ABCDEF0123-AB|nip-1234563218|exp-20271210|${"a".repeat(64)}\n`);
  writeFileSync(join(cfg, "live.json"), JSON.stringify({ ksef: { on: true } }));
  const f = firmOf({ snapshot: snap(), account, settings }, cfg, "2026-12-10" as any);
  const at = (t: string) => Object.fromEntries(f.sections.find((x) => x.title === t)!.rows.map((r) => [r.label, r]));
  const firm = at("Firma");
  expect(firm.NIP).toEqual({ label: "NIP", value: "1234563218", copy: "1234563218" });
  expect(firm.PESEL).toEqual({ label: "PESEL", value: "44051401359", copy: "44051401359", secret: true });
  expect(firm["Właściciel"]).toEqual({ label: "Właściciel", value: "Jan Test" });
  expect(firm.Adres!.value).toBe("Prosta 1/2, 00-001 Warszawa");
  expect(firm["Adres do korespondencji"]!.value).toBe("Skrytka 5, 00-950 Warszawa");
  expect(firm["Działa od"]!.value).toBe("2026-06-02");
  expect(firm.Telefon).toBeUndefined();
  const tax = at("Podatki i ZUS");
  expect(tax["Forma opodatkowania (2026)"]!.value).toContain("ryczałt");
  expect(tax["Ustawienia VAT w biurze"]!.value).toBe("zwolniony; metoda memoriałowa");
  expect(tax["Urząd skarbowy"]!.value).toBe("Urząd Skarbowy Warszawa-Test, kod 1435");
  expect(tax["Mikrorachunek podatkowy"]).toMatchObject({ value: iban(ACC), copy: ACC });
  expect(tax["Rachunek składek ZUS (NRS)"]!.copy).toBe(ZUS);
  expect(at("Konto firmowe")["Z ostatniej faktury"]!.copy).toBe(FIRM);
  expect(at("KSeF")["Klucz do odczytu"]!.value).toBe("jest, ważny do 2027-12-10");
  expect(at("KSeF")["Wysyłka faktur"]!.value).toBe("do prawdziwego KSeF");
  expect(f.warnings).toEqual(["2026: inny"]);
  expect(f.source).toMatch(/^biuro \(kopia 2026-12-10T08-00-00-.+\) i tax\.json$/);
});

test("firmOf: little known: rows left out, the old form, no key, and company.json missing, broken or with another NIP warns", () => {
  const cfg = mkdtempSync(join(tmpdir(), "ks-firm-"));
  const bare = firmOf({ snapshot: cfg, account: {}, settings: {} }, cfg, "2026-12-10" as any);
  expect(bare.sections.map((x) => x.title)).toEqual(["Podatki i ZUS", "KSeF"]);
  expect(bare.sections[0]!.rows[0]!.value).toContain("skala");
  expect(bare.sections[1]!.rows.map((r) => r.value)).toEqual(["wyłączona (tylko serwer testowy)", "brak (ksiegowosc ksef read-key)"]);
  expect(bare.warnings).toEqual(["Brak company.json: faktury do KSeF nie mają jeszcze sprzedawcy."]);
  writeFileSync(join(cfg, "company.json"), "{bad");
  writeFileSync(join(cfg, "ksef-read-token"), "ref|tok\n");
  const same = { ...account[0], company_data: { ...account[0]!.company_data, mailing_street: "Prosta 1/2", mailing_postal_code: "00-001" } };
  const f = firmOf({ snapshot: cfg, account: same, settings: {} }, cfg, "2026-12-10" as any);
  expect(f.warnings).toEqual(["NIP w company.json (sprzedawca na fakturach do KSeF) różni się od NIP w biurze."]);
  const firm = f.sections[0]!.rows.map((r) => r.label);
  expect(firm).not.toContain("PESEL");
  expect(firm).not.toContain("Adres do korespondencji");
  expect(f.sections.at(-1)!.rows[1]!.value).toBe("jest");
  expect(f.sections[0]!.rows.find((r) => r.label === "Działa od")!.value).toBe("2026-06-01");
});

test("firmOf: the PKD of the CEIDG-1 wins over the provider's own field; without it, the provider's", () => {
  const manual = mkdtempSync(join(tmpdir(), "firm-manual-")), cfg = mkdtempSync(join(tmpdir(), "firm-cfg-"));
  mkdirSync(join(manual, "Załączniki z CEiDG"));
  writeFileSync(join(manual, "Załączniki z CEiDG", "wniosek_ceidg.xml"), "<W><Przewazajacy>6210B</Przewazajacy></W>");
  const acc = { company_data: { business_activity_code: "90099" } };
  const pkd = (m?: string) => firmOf({ snapshot: cfg, account: acc, settings: {} }, cfg, "2026-12-10" as any, m)
    .sections[0]!.rows.find((r) => r.label === "PKD (główne)")!.value;
  expect([pkd(manual), pkd(cfg), pkd()]).toEqual(["62.10.B", "90099", "90099"]);
});

test("iban: groups of four after the first two digits", () => {
  expect(iban(ACC)).toBe("12 3456 7890 1234 5678 9012 3456");
});

test("GET /api/ksef/key: the end day and days left; the warning only from 14 days before", async () => {
  const cfg = mkdtempSync(join(tmpdir(), "ks-key-")), app = new Hono();
  writeFileSync(join(cfg, "ksef-read-token"), `20261210-EC-0123456789-ABCDEF0123-AB|nip-1234563218|${"a".repeat(64)}\n`);
  let today = "2027-02-23";
  firmRoute(app, { config: cfg, today: () => today as any, load: async () => { throw new Error("not read"); } });
  expect(await (await app.request("/api/ksef/key")).json()).toEqual({ has: true, expires: "2027-03-10", daysLeft: 15, warning: null });
  today = "2027-02-24";
  expect(((await (await app.request("/api/ksef/key")).json()) as any).warning).toStartWith("KSeF: klucz do odczytu wygasa 2027-03-10 (za 14 dni).");
});
