import { expect, test } from "bun:test";
import { compareDra, filedDraName, parseFiledDra, transferQr } from "./month";

const zus = { due: "2026-12-21", to: "ZUS", account: "75 6000 0002 0260 0000 0000 0000", amount: 87750, title: "Skladki ZUS 2026-11", what: "ZUS for 2026-11" } as never;

test("the bank QR code: ZUS only, account digits, 6-digit grosze, title cut to 32", () => {
  expect(transferQr(zus)).toBe("|PL|75600000020260000000000000|087750|ZUS|Skladki ZUS 2026-11|||");
  expect(transferQr({ ...(zus as object), title: "x|".repeat(30) } as never)!.split("|")[5]!.length).toBe(32);
  expect(transferQr({ ...(zus as object), to: "mikrorachunek", tax: { idType: "N", id: "1", period: "26M11", symbol: "PIT" } } as never)).toBeUndefined();
  expect(transferQr({ ...(zus as object), account: "123" } as never)).toBeUndefined();
});

const page = (health: string, pay: string, id = "0 1      1 0 / 2 0 2 6") => `ZUS DRA
 6   01. Termin przysyłania                    02. Identyfikator deklaracji (numer/mm/rrrr)
     deklaracji i raportów                      ${id}
VI. ZESTAWIENIE NALEŻNYCH SKŁADEK NA UBEZPIECZENIE ZDROWOTNE
01. Kwota należnych składek                        0 , 0 0 05. Kwota należnych                 ${health}
IX. ZESTAWIENIE NALEŻNYCH SKŁADEK DO ZWROTU/ ZAPŁATY (P.IV.37 + P.VI.07)
01. Kwota do zwrotu przez ZUS                                               02. Kwota do zapłaty
                          0 , 0 0                                                    ${pay}
`;

test("a filed DRA read from eZUS's PDF text: number, month, health, to pay", () => {
  expect(parseFiledDra(page("8 7 7 , 5 0", "8 7 7 , 5 0"))).toEqual({ number: "01", period: "2026-10", health: 87750, toPay: 87750 });
  expect(parseFiledDra(page("1 2 3 4 , 5 6", "2 0 3 4 , 5 6", "0 2      0 1 / 2 0 2 7"))).toEqual({ number: "02", period: "2027-01", health: 123456, toPay: 203456 });
  expect(parseFiledDra("some other PDF")).toBeUndefined();
});

test("eZUS's PDF names map to one name per month; a correction keeps its number", () => {
  expect(filedDraName("Deklaracja rozliczeniowa ZUS DRA 01 10-2026.pdf")).toBe("zus-dra-2026-10-filed.pdf");
  expect(filedDraName("Deklaracja rozliczeniowa ZUS DRA 01 10-2026(1).pdf")).toBe("zus-dra-2026-10-filed.pdf");
  expect(filedDraName("Deklaracja rozliczeniowa ZUS DRA 02 10-2026.pdf")).toBe("zus-dra-2026-10-02-filed.pdf");
  expect(filedDraName("upo.pdf")).toBeUndefined();
});

test("filed against ours", () => {
  const f = { number: "01", period: "2026-10", health: 87750, toPay: 87750 }, pln = (g: number) => (g / 100).toFixed(2);
  expect(compareDra(f, { health: 87750, toPay: 87750 }, pln)).toBe("2026-10 DRA nr 01: filed 877.50, ours 877.50  same");
  expect(compareDra(f, { health: 50000, toPay: 50000 }, pln)).toContain("DIFF");
  expect(compareDra(f, undefined, pln)).toContain("can't count");
});
