import { expect, test } from "bun:test";
import { korekta, odsetki, officeGenitive, whoFrom } from "./korekta";

const ACCOUNT = [{ firm: { tax_id: "111-111-11-11", ownerFirst: "Jan", ownerLast: "Testowy", street: "Testowa 1/2", postal_code: "00-001", city: "Miasto" } }];
const WHO = whoFrom(ACCOUNT, "Urząd Skarbowy Miasto-Test");

test("office name in the genitive", () => {
  expect(officeGenitive("Urząd Skarbowy Kraków-Krowodrza")).toBe("Urzędu Skarbowego Kraków-Krowodrza");
  expect(officeGenitive("Pierwszy Urząd Skarbowy Kraków-Śródmieście")).toBe("Pierwszego Urzędu Skarbowego Kraków-Śródmieście");
  expect(officeGenitive("Małopolski Urząd Skarbowy w Krakowie")).toBe("Małopolskiego Urzędu Skarbowego w Krakowie");
  expect(WHO.office).toBe("Naczelnik Urzędu Skarbowego Miasto-Test");
  expect(WHO.lines).toEqual(["Jan Testowy", "NIP 111-111-11-11", "Testowa 1/2", "00-001 Miasto"]);
});

test("odsetki: days, rate, sum; today when no pay day", () => {
  const t = odsetki(["10000", "2026-10-26", "2026-11-26"], "2026-12-08");
  expect(t).toContain("2026-10-27..2026-11-26    31 days at 10.50%");
  expect(t).toContain("to pay 89.00 zł");
  expect(odsetki(["1170", "2026-11-20"], "2026-12-08")).toContain("none is due");
  expect(odsetki(["500", "2026-11-20", "2026-12-20", "zus"], "2026-12-08")).toContain("48.06");
});

test("wrong return: reduced rate within 6 months and 7 days, no draft", () => {
  const r = korekta(["wrong-return", "JPK_V7M", "2026-10", "2026-11-25", "10000", "2026-12-26", "draft"], "2026-12-26", WHO);
  expect(r.text).toContain("reduced rate (art. 56a) applies");
  expect(r.text).toContain("31 days at 5.25%");
  expect(r.draft).toBeUndefined();
});

test("late filing: a draft with the facts", () => {
  const r = korekta(["late-filing", "JPK_V7M", "2026-11", "2026-12-28", "0", "2026-12-29", "awaria", "komputera."], "2026-12-29", WHO);
  expect(r.name).toBe("2026-12-29-czynny-zal-JPK_V7M-2026-11.txt");
  expect(r.draft).toContain("Przyczyna: awaria komputera.");
  expect(r.draft).toContain("Naczelnik Urzędu Skarbowego Miasto-Test");
  expect(r.draft).not.toContain("wpłaciłem należny podatek");
});

test("late payment: a draft only on request", () => {
  const args = ["late-payment", "PIT-5", "2026-11", "2026-12-21", "1170", "2026-12-23"];
  expect(korekta(args, "2026-12-23", WHO).draft).toBeUndefined();
  expect(korekta([...args, "draft"], "2026-12-23", WHO).draft).toContain("nie wpłaciłem w terminie");
});

test("bad input fails with the usage", () => {
  expect(() => korekta(["oops"], "2026-12-08", WHO)).toThrow(/usage/);
  expect(() => odsetki(["10", "26-11-2026"], "2026-12-08")).toThrow(/YYYY-MM-DD/);
});
