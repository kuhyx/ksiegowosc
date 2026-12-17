import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { place, parseBbox, type Fill } from "./druk";
import { fakeBbox } from "./fake-druk";
import { bornOf, FORMS, formNotes, type Person, personOf, pit36Fills } from "./pit36-form";

/* eslint-disable @typescript-eslint/no-explicit-any */

const CEIDG = `<?xml version="1.0"?><w:Wniosek xmlns:w="x"><w:DaneWnioskodawcy><w:Imie>Jan</w:Imie><w:Nazwisko>Nowak</w:Nazwisko>
<w:DataUrodzenia>2000-05-01</w:DataUrodzenia><w:PESEL>00250112345</w:PESEL></w:DaneWnioskodawcy><w:AdresZamieszkania><w:Kraj>PL</w:Kraj>
<w:Wojewodztwo>MAZOWIECKIE</w:Wojewodztwo><w:Powiat>Warszawa</w:Powiat><w:Gmina>Warszawa</w:Gmina><w:Miejscowosc>Warszawa</w:Miejscowosc>
<w:Ulica>Prosta</w:Ulica><w:Budynek>1</w:Budynek><w:Lokal>2</w:Lokal><w:KodPocztowy>00-001</w:KodPocztowy></w:AdresZamieszkania></w:Wniosek>`;

function manual(xml: string) {
  const m = mkdtempSync(join(tmpdir(), "manual-"));
  mkdirSync(join(m, "Załączniki z CEiDG"));
  writeFileSync(join(m, "Załączniki z CEiDG", "wniosek_ceidg.xml"), xml);
  return m;
}

const account = { company_data: { tax_id: "525-000-00-00", owner_name: "Janek", owner_surname: "Kowal", street_name: "Firmowa",
  street_number: "5", flat_number: "6", city: "Kraków", postal_code: "30-001" } };

test("bornOf: the date, else from the PESEL (each century), else nothing", () => {
  expect(bornOf("2000-05-01", undefined)).toBe("01052000");
  expect(["85010112345", "00250112345", "00450112345", "00650112345", "00850112345"].map((p) => bornOf("", p)))
    .toEqual(["01011985", "01052000", "01052100", "01052200", "01051800"]);
  expect(bornOf("", "123")).toBe("");
  expect(bornOf("", undefined)).toBe("");
});

describe("personOf", () => {
  test("from the CEIDG-1: name, birth date, home address; the NIP from the provider, the office from tax.json", () => {
    expect(personOf([account], { taxOfficeName: "Urząd Skarbowy Warszawa-Mokotów" }, manual(CEIDG))).toEqual({
      nip: "5250000000", surname: "Nowak", name: "Jan", born: "01052000", country: "Polska", voivodeship: "MAZOWIECKIE",
      county: "Warszawa", commune: "Warszawa", street: "Prosta", house: "1", flat: "2", city: "Warszawa", postal: "00-001",
      office: "Urząd Skarbowy Warszawa-Mokotów",
    });
    expect(personOf(account, {}, manual(CEIDG.replace("<w:Kraj>PL", "<w:Kraj>DE"))).country).toBe("DE");
  });

  test("no CEIDG-1: the provider's firm address and the PESEL's birth date; nothing at all: blanks", () => {
    expect(personOf(account, { pesel: "00250112345" }, "/nonexistent")).toEqual({
      nip: "5250000000", surname: "Kowal", name: "Janek", born: "01052000", country: "Polska", voivodeship: "", county: "",
      commune: "", street: "Firmowa", house: "5", flat: "6", city: "Kraków", postal: "30-001", office: "",
    });
    expect(personOf({ company_data: { first_name: "A", last_name: "B" } }, {})).toMatchObject({ nip: "", name: "A", surname: "B", house: "", flat: "" });
    expect(personOf(undefined, {})).toMatchObject({ nip: "", name: "", surname: "", city: "" });
  });
});

const person: Person = { nip: "5250000000", surname: "Nowak", name: "Jan", born: "01052000", country: "Polska", voivodeship: "M",
  county: "W", commune: "W", street: "Prosta", house: "1", flat: "", city: "Warszawa", postal: "00-001", office: "US" };
const months = (advance: number) => Array.from({ length: 12 }, (_, i) => ({ period: `2026-${String(i + 1).padStart(2, "0")}`, advance }));
const dry = (o: any = {}): any => ({
  year: 2026, guessed: 0, months: months(10_000),
  firm: { income: 7_000_000, costs: 1_000_000, socialZus: 500_000, advances: 120_000 },
  jobs: [{ payer: "X", pay: 1_000_000, costs: 200_000, socialZus: 0, advance: 50_000 }],
  result: { gains: 6_800_000, socialZus: 500_000, ikze: 0, base: 6_300_000, tax: 396_000, advances: 170_000, balance: 226_000 }, ...o,
});
const at = (fs: Fill[], n: number) => fs.filter((f) => f.n === n).map(({ n: _, ...v }) => v);

describe("pit36Fills", () => {
  test("a gain, a PIT-11, tax left to pay: each box", () => {
    const { pit36, pitb } = pit36Fills(dry(), person, 0 as any);
    expect(at(pit36, 1)).toEqual([{ comb: "5250000000" }, { strike: "PESEL" }]);
    expect(at(pit36, 6)).toEqual([{ check: true, word: "indywidualnie" }]);
    expect(at(pit36, 21)).toEqual([]); // no flat
    expect(at(pit36, 59)).toEqual([]);
    expect([87, 88, 89, 90, 91].map((n) => at(pit36, n))).toEqual([[{ amount: 7_000_000 }], [{ amount: 1_000_000 }], [{ amount: 6_000_000 }], [], [{ zl: 1200 }]]);
    expect([98, 100, 102, 103, 104].map((n) => at(pit36, n))).toEqual([[{ amount: 1_000_000 }], [{ amount: 800_000 }], [{ zl: 500 }], [{ amount: 1_000_000 }], [{ amount: 200_000 }]]);
    expect([137, 138, 208, 210, 212, 232, 295, 296, 306].map((n) => at(pit36, n)[0])).toEqual([
      { amount: 6_800_000 }, { zl: 1700 }, { amount: 500_000 }, { amount: 6_300_000 }, undefined, { amount: 6_300_000 }, { zl: 63_000 },
      { amount: 396_000 }, { zl: 3960 }]);
    expect([307, 308, 309, 433, 435].map((n) => at(pit36, n)[0])).toEqual([
      { amount: 170_000 }, { amount: 226_000 }, { amount: 0 }, { amount: 226_000 }, { amount: 0 }]);
    // January to June in 310..315, July to December in 334..339; paid the same.
    expect([310, 315, 334, 339, 340, 328, 355, 361].map((n) => at(pit36, n)[0])).toEqual([
      { zl: 100 }, { zl: 100 }, { zl: 100 }, { zl: 100 }, { zl: 1200 }, { zl: 100 }, { zl: 100 }, { zl: 1200 }]);
    expect(at(pit36, 525)).toEqual([]);
    expect(at(pitb, 3)).toEqual([{ comb: "01" }]);
    expect([9, 10, 24, 27, 29, 32].map((n) => at(pitb, n)[0])).toEqual([{ amount: 6_000_000 }, undefined, { amount: 6_000_000 }, undefined, { amount: 6_000_000 }, { amount: 6_000_000 }]);
    // Every box is on the form (a made-up one with all numbers).
    expect(place(parseBbox(fakeBbox()), [...pit36, ...pitb]).length).toBeGreaterThan(100);
  });

  test("a loss, no PIT-11, pay free of tax, IKZE, a refund, no birth date or address words", () => {
    const d = dry({ jobs: [], firm: { income: 100_000, costs: 300_000, socialZus: 0, advances: 0 }, months: [],
      result: { gains: 0, socialZus: 500_000, ikze: 10_000, base: 0, tax: 0, advances: 0, balance: 0 } });
    const { pit36, pitb } = pit36Fills(d, { ...person, born: "", street: "" }, 2_000_000 as any);
    expect([59, 69, 89, 90, 98, 14, 19].map((n) => at(pit36, n))).toEqual([[{ check: true }], [{ amount: 2_000_000 }], [], [{ amount: 200_000 }], [], [], []]);
    expect([208, 212, 525].map((n) => at(pit36, n)[0])).toEqual([{ amount: 0 }, { amount: 10_000 }, { text: "1" }]);
    expect([6, 10, 25, 27, 29, 33].map((n) => at(pitb, n)[0])).toEqual([undefined, { amount: 200_000 }, { amount: 200_000 }, { amount: 200_000 }, undefined, { amount: 200_000 }]);
    const refund = pit36Fills(dry({ result: { ...dry().result, tax: 100_000 } }), person, 0 as any).pit36;
    expect([308, 309, 434, 436].map((n) => at(refund, n)[0])).toEqual([{ amount: 0 }, { amount: 70_000 }, { amount: 0 }, { amount: 70_000 }]);
  });
});

test("formNotes: the stand-in form, guessed months, IKZE, no home address, a refund; always the signature", () => {
  const sign = "Podpis (poz. 541) i data są Twoje. Najprościej złożyć to samo w e-Urzędzie Skarbowym (Twój e-PIT), przepisując kwoty.";
  expect(formNotes(2025, FORMS[2025]!, dry(), person)).toEqual([sign]);
  const all = formNotes(2026, FORMS[2026]!, dry({ guessed: 1, closedTo: "2026-11", guesses: [{ period: "2026-12", income: 1 }], result: { ...dry().result, ikze: 1, balance: -1 } }), { ...person, voivodeship: "" });
  expect(all.length).toBe(6);
  expect(all[0]).toStartWith("Na formularzu PIT-36(32) i PIT/B(22) (za 2025): MF nie wydało jeszcze druku za 2026.");
  expect(all.slice(1, 5).map((s) => s.slice(0, 20))).toEqual(["Część miesięcy jest ", "Wpłata na IKZE (poz.", "Brak wniosku CEIDG-1", "Część V (rachunek do"]);
  expect(all[1]).toBe("Część miesięcy jest przyjęta, nie z ksiąg (grudzień: tak jak listopad): to jeszcze nie jest zeznanie do złożenia.");
});

test("formNotes with today's check of podatki.gov.pl: still no new form, a newer one out, or not asked", () => {
  const one = (check: any) => formNotes(2026, FORMS[2026]!, dry(), person, check)[0]!;
  expect(one({ day: "2026-12-12", found: [{ form: "PIT-36", version: 32, year: 2025, url: "u" }] }))
    .toContain("MF nie wydało jeszcze druku za 2026 (sprawdzone na podatki.gov.pl 2026-12-12).");
  expect(one({ day: "2026-12-12", error: "HTTP 503" })).toContain("za 2026 (nie sprawdzono na podatki.gov.pl 2026-12-12: HTTP 503).");
  const newer = one({ day: "2027-01-20", found: [{ form: "PIT-36", version: 33, year: 2026, url: "https://www.gov.pl/attachment/n" }] });
  expect(newer).toStartWith("MF wydało już PIT-36(33) za 2026 (sprawdzone na podatki.gov.pl 2027-01-20), a ten PDF jest jeszcze na PIT-36(32) i PIT/B(22).");
  expect(newer).toEndWith("Nowy druk: https://www.gov.pl/attachment/n");
});
