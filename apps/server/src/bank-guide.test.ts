import { expect, test } from "bun:test";
import { addressParts, countryOf, mobile } from "./mbank-form-pages";
import { MBANK_FORM, PROMO_RULES, ceidgAccountGuide, mbankGuide, promoUntil, turnoverRange } from "./bank-guide";
import { SHOTS } from "./guide-pictures";
import { CEIDG_CHANGE } from "./ryczalt-guide";

test("promoUntil: 1.12.2026 to 31.03.2027, for a firm under 12 months old", () => {
  expect(promoUntil("2026-12-12", "2026-06-02")).toBe("2027-03-31");
  expect(promoUntil("2026-12-12", "2026-03-15")).toBe("2027-03-14"); // the firm turns one first
  expect(promoUntil("2026-12-12", "2025-12-01")).toBeUndefined(); // older than a year
  expect(promoUntil("2026-11-30", "2026-06-02")).toBeUndefined(); // before the promotion
  expect(promoUntil("2027-04-01", "2026-06-02")).toBeUndefined(); // after it
  expect(promoUntil("2026-12-12")).toBeUndefined(); // no start day known
});

test("the mBank guide: the promotion while it lasts, the photo it names exists, the form's answers to copy, no extras ticked", () => {
  const g = mbankGuide({ today: "2026-12-12", firmStart: "2026-06-02", nip: "1234563218", regon: "123456785", name: "Krzysztof Rudnicki Software",
    address: "Prosta 1/2, 00-850 Warszawa", client: "ACME Inc.", monthlyNet: 12000 });
  expect(g.label).toBe("Krok po kroku");
  expect(g.pages[0]!.title).toBe("Promocja do 31 marca 2027");
  expect(g.pages[0]!.lines[0]).toContain("od 2 czerwca 2026");
  expect(g.pages[0]!.links).toEqual([{ label: "Regulamin promocji (PDF)", url: PROMO_RULES }]);
  for (const p of g.pages) if (p.shot) expect(Object.hasOwn(SHOTS, p.shot)).toBe(true);
  expect(SHOTS["mbank-start"]!.url).toBe(MBANK_FORM);
  expect(g.pages[1]!.links![0]!.url).toBe(MBANK_FORM);
  const [basic, firm, money] = [g.pages[2]!, g.pages[3]!, g.pages[4]!];
  expect(basic.title).toBe("Dane podstawowe");
  expect(basic.copies).toEqual([{ label: "NIP", value: "1234563218" }]);
  const tel = mbankGuide({ phone: "+48600100200" }).pages[2]!;
  expect(tel.copies).toEqual([{ label: "Numer telefonu komórkowego", value: "600-100-200" }]);
  expect(tel.lines[0]).toContain("(ten z biura)");
  expect(tel.mock!.parts.find((x) => x.label === "Numer telefonu komórkowego")!.value).toBe("600-100-200");
  expect(basic.mock!.parts.find((x) => x.mark)).toMatchObject({ label: "NIP", value: "1234563218" });
  expect(firm.copies).toEqual([{ label: "Data rozpoczęcia działalności", value: "02.06.2026" }, { label: "REGON", value: "123456785" },
    { label: "Nazwa skrócona firmy", value: "Krzysztof Rudnicki " }]);
  expect(firm.mock!.parts.find((x) => x.mark)!.value).toBe("Książka przychodów i rozchodów");
  expect(firm.lines[1]).toBe("Rodzaj prowadzonej księgowości: „Książka przychodów i rozchodów” (PIT na zasadach ogólnych: prowadzisz KPiR, w biurze czy w tej aplikacji).");
  expect(mbankGuide({ form: "liniowy" }).pages[3]!.lines[1]).toContain("„Książka przychodów i rozchodów” (podatek liniowy: prowadzisz KPiR");
  expect(mbankGuide({ form: "ryczalt12" }).pages[3]!.mock!.parts.find((x) => x.mark)!.value).toBe("Ryczałt ewidencjonowany");
  const addr = g.pages[5]!;
  for (const p of [basic, firm, money, addr, g.pages[6]!, g.pages[7]!]) expect(p.mock!).toMatchObject({ screen: "Rachunki firmowe", look: "mbank" });
  expect([basic, firm, money, addr, g.pages[6]!].map((p) => p.mock!.progress)).toEqual([33, 44, 44, 44, undefined]);
  expect(firm.mock!.parts.find((x) => x.label === "NIP")).toEqual({ kind: "text", label: "NIP", value: "1234563218" });
  expect(firm.mock!.parts.filter((x) => x.help).map((x) => x.label)).toEqual(["Nazwa skrócona firmy / nazwa firmy na karcie", "REGON", "PKD"]);
  expect(firm.mock!.parts.find((x) => x.max)).toMatchObject({ max: 19, value: "Krzysztof Rudnicki " });
  expect(firm.mock!.parts.some((x) => x.kind === "button")).toBe(false);
  expect(basic.mock!.parts.find((x) => x.focus)!.label).toBe("Forma prawna");
  expect(basic.mock!.parts.slice(1, 3).map((x) => x.value)).toEqual(["z logowania", "z logowania"]);
  expect(mbankGuide({ name: "Jan Kowalski" }).pages[2]!.mock!.parts.slice(1, 3).map((x) => x.value)).toEqual(["Jan", "Kowalski"]);
  expect(money.mock!.parts.filter((x) => x.help).length).toBe(5);
  expect(money.mock!.parts.map((x) => x.kind)).toContain("add");
  expect(addr.copies).toEqual([{ label: "Ulica", value: "Prosta" }, { label: "Nr budynku", value: "1" }, { label: "Nr lokalu", value: "2" },
    { label: "Kod pocztowy", value: "00-850" }, { label: "Miejscowość", value: "Warszawa" }]);
  expect(addr.mock!.parts.find((x) => x.focus)).toMatchObject({ label: "Miejscowość", value: "Warszawa" });
  expect(addr.mock!.parts.find((x) => x.mark)).toMatchObject({ kind: "button", label: "dalej" });
  expect(money.lines[1]).toBe("Planowane miesięczne obroty: „10 001 - 30 000 PLN” (wpływy i wydatki razem; faktura to 12\u00a0000 zł miesięcznie).");
  expect(money.lines[3]).toContain("płaci klient (ACME Inc.).");
  const extras = g.pages[6]!.mock!.parts.filter((x) => x.kind === "check");
  expect(extras.filter((x) => x.on).map((x) => x.label)).toEqual(["Karta debetowa"]);
  expect(g.pages.at(-1)!.title).toBe("Numer konta");
  const plain = mbankGuide();
  expect(plain.pages[0]!.title).toBe("Opłaty");
  expect(plain.pages[0]!.links).toBeUndefined();
  expect(plain.pages[2]!.copies).toEqual([]);
  expect(plain.pages[3]!.copies).toEqual([]);
  expect(plain.pages[2]!.mock!.parts.find((x) => x.mark)!.value).toBe("");
  expect(plain.pages[4]!.lines[1]).toContain("przedział, w którym");
  expect(plain.pages[4]!.lines[3]).toContain("płaci klient.");
});

test("countryOf: the newest sale from abroad, in Polish as mBank's list has it; none when all are Polish", () => {
  const sale = (issueDate: string, country: string) => ({ issueDate, buyer: { country } });
  expect(countryOf([sale("2026-12-01", "GB"), sale("2026-12-31", "PL"), sale("2026-06-30", "US")])).toBe("Wielka Brytania");
  expect(countryOf([sale("2026-12-31", "PL"), sale("2026-12-01", "")])).toBeUndefined();
  expect(countryOf([])).toBeUndefined();
});

test("mobile: the provider's phone as mBank's field takes it after +48", () => {
  expect(["600-100-200", "+48 600 100 200", "0048600100200", "48600100200", "600100200"].map((x) => mobile(x))).toEqual(Array(5).fill("600-100-200"));
  expect(mobile(" 22 123 45 67 8 ")).toBe("22 123 45 67 8");
  expect(mobile()).toBe("");
});

test("addressParts: company.json's line as mBank's fields, or whole when it has another shape", () => {
  expect(addressParts("ul. Prosta 12/3, 00-850 Warszawa")).toEqual({ street: "Prosta", no: "12", flat: "3", code: "00-850", city: "Warszawa" });
  expect(addressParts("Aleje Jerozolimskie 12A, 00-001 Warszawa")).toEqual({ street: "Aleje Jerozolimskie", no: "12A", flat: "", code: "00-001", city: "Warszawa" });
  expect(addressParts("Dolna")).toEqual({ street: "Dolna", no: "", flat: "", code: "", city: "" });
  expect(addressParts()).toEqual({ street: "", no: "", flat: "", code: "", city: "" });
});

test("turnoverRange: in and out of a month, twice the invoice, in mBank's ranges", () => {
  expect(turnoverRange(3000)).toBe("0 - 10 000 PLN");
  expect(turnoverRange(12000)).toBe("10 001 - 30 000 PLN");
  expect(turnoverRange(20000)).toBe("30 001 - 50 000 PLN");
  expect(turnoverRange(600000)).toBe("powyżej 1 000 000 PLN");
});

test("the CEIDG guide: field 22.1 with the number and today's date to copy", () => {
  const g = ceidgAccountGuide("73114020040000300201350000", "2026-12-12");
  expect(g.pages[1]!.links).toEqual([{ label: "Zmień dane firmy w CEIDG", url: CEIDG_CHANGE }]);
  for (const p of g.pages) if (p.shot) expect(Object.hasOwn(SHOTS, p.shot)).toBe(true);
  expect(g.pages[3]!.copies).toEqual([{ label: "Data powstania zmiany", value: "12-12-2026" }]);
  const acc = g.pages.find((p) => p.title === "Rachunek firmowy")!;
  expect(acc.copies).toEqual([{ label: "Numer rachunku (same cyfry)", value: "73114020040000300201350000" }]);
  expect(acc.mock!.parts.find((x) => x.mark)!.value).toBe("73114020040000300201350000");
  const bare = ceidgAccountGuide();
  expect(bare.pages[3]!.copies).toBeUndefined();
  expect(bare.pages.find((p) => p.title === "Rachunek firmowy")!.copies).toBeUndefined();
});
