import { expect, test } from "bun:test";
import { CEIDG_CHANGE, MBANK_TERMS, MLINIA, mbankBooksPages, ryczaltGuide } from "./ryczalt-guide";
import type { GuidePage } from "./steps";
import { SHOTS } from "./guide-pictures";

test("the ryczałt guide: the days, the photos it names exist, the date to copy, field 16 ringed", () => {
  const g = ryczaltGuide(2027, "2027-02-22" as never);
  expect(g.label).toBe("Krok po kroku");
  expect(g.pages[0]!.lines[0]).toBe("Między 1 stycznia a 22 lutego 2027. Najlepiej w styczniu, zanim wystawisz fakturę za styczeń.");
  expect(g.pages[0]!.lines[1]).toBe("Nie wcześniej: CEIDG nie przyjmie daty zmiany z przyszłości, więc w grudniu wniosku z datą 01-01-2027 nie wyślesz.");
  for (const p of g.pages) if (p.shot) expect(SHOTS[p.shot]).toBeDefined();
  expect(g.pages.filter((p) => p.shot).map((p) => p.shot)).toEqual(["ceidg-start", "ceidg-login"]);
  expect(g.pages[1]!.links).toEqual([{ label: "Zmień dane firmy w CEIDG", url: CEIDG_CHANGE }]);
  expect(g.pages.flatMap((p) => p.copies ?? [])[0]).toEqual({ label: "Data powstania zmiany", value: "01-01-2027" });
  const sixteen = g.pages.find((p) => p.mock?.screen.startsWith("16."))!;
  expect(sixteen.mock!.parts.filter((x) => x.mark).map((x) => x.label)).toEqual(["Ryczałt od przychodów ewidencjonowanych"]);
  expect(g.pages.every((p) => !p.mock || p.lines.some((l) => l.startsWith("Schemat")))).toBe(true);
  const [bank, books, chat] = g.pages.slice(-3) as [GuidePage, GuidePage, GuidePage];
  expect(bank.title).toBe("Powiedz mBankowi");
  expect(bank.links).toEqual([{ label: "Regulamin rachunków dla firm (mBank), rozdz. 15", url: MBANK_TERMS }]);
  expect(bank.mock!.parts.find((x) => x.mark)!.label).toBe("Zmień dane");
  expect(books.mock!.parts.find((x) => x.mark)!.value).toBe("Ryczałt ewidencjonowany");
  expect(chat.copies![0]!.value).toStartWith("Dzień dobry, od 1 stycznia 2027 moja firma rozlicza się ryczałtem");
  expect(chat.lines[1]).toContain(MLINIA);
  expect(mbankBooksPages(2027)).toEqual([bank, books, chat]);
});
