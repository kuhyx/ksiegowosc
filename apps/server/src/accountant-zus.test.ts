import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountantMail, accountantStep, readAccountant, zusChange } from "./accountant";
import type { YearEndData } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

// The ZUS point of the reply to the accountant (accountant.ts zusChange): asked of the office, or confirmed when it agreed. A made-up firm.
const data = (): YearEndData => ({
  snapshot: "s", books: { sales: [], buys: [] }, settings: { form: {} } as any,
  account: [{ firm: { company_name: "Jan Nowak IT", first_name: "Jan", last_name: "Nowak", tax_id: "525-000-00-00" } }],
});
const OFFICE = { email: "office@example.com", mailed: {}, spis: {} };
const DEC = "2026-12-05" as any;

test("the ZUS scheme change on 1 January: asked of the accountant who sends the DRA, in the mail and the step", () => {
  const zus = (s: any) => ({ ...data(), settings: { form: {}, firmStart: "2024-06-14", sickness: false, draFiledBy: "accountant", ...s } as any });
  expect(zusChange({ draFiledBy: "me", firmStart: "2024-06-14" } as any, 2026)).toBeNull();
  expect(zusChange({ draFiledBy: "accountant" } as any, 2026)).toBeNull();
  expect(zusChange(zus({}).settings, 2027)).toBeNull(); // full all through 2027 into 2028
  const m = accountantMail(zus({}), 2026, DEC, { pkd: "62.20.B" });
  expect(m.text).toContain("\n5. Od 1 stycznia 2027 kończy się preferencyjne składki i przechodzę na pełne składki ZUS. Proszę o wysłanie do ZUS "
    + "do 8 stycznia 2027: ZWUA z kodem 05 70 0 0 (wyrejestrowanie z dniem 1 stycznia 2027, kod przyczyny 600) i ZUA z kodem 05 10 0 0 "
    + "od 1 stycznia 2027, bez dobrowolnego chorobowego, oddział NFZ 01R. Jeśli mam to zrobić sam w eZUS, proszę o szybką informację.\n");
  expect(accountantMail(zus({ sickness: true, nfz: "12R" }), 2026, DEC, {}).text).toContain("z dobrowolnym chorobowym, oddział NFZ 12R.");
  const step = accountantStep(zus({}), 2026, DEC, {}, OFFICE);
  expect(step.lines[0]).toBe("Odpowiedź na list „Koniec roku” z biura rachunkowego: dokumenty, spis z natury, kod PKD, e-Doręczenia, forma "
    + "opodatkowania od 2027, prośba o ZWUA i ZUA (pełne składki ZUS od 1 stycznia, termin 8 stycznia 2027). Możesz ją wysłać od razu. "
    + "Biuro wpisze to samo.");
  expect(accountantStep(data(), 2026, DEC, {}, OFFICE).lines[0]).toBe("Odpowiedź na list „Koniec roku” z biura rachunkowego: dokumenty, "
    + "spis z natury, kod PKD, e-Doręczenia, forma opodatkowania od 2027. Możesz ją wysłać od razu. Biuro wpisze to samo.");
  expect(step.due).toBe("2027-01-05");
  // Ryczałt all year (no spis): the ZUS deadline is the step's day.
  expect(accountantStep(zus({ form: { 2026: "ryczalt12" } }), 2026, DEC, {}, OFFICE).due).toBe("2027-01-08");
});

test("ZUS forms the office already agreed to send (accountant.json zusAgreed): the mail confirms it instead of asking", () => {
  const d = { ...data(), settings: { form: {}, firmStart: "2024-06-14", sickness: false, draFiledBy: "accountant" } as any };
  const m = accountantMail(d, 2026, DEC, { zusAgreed: "2026-12-03" });
  expect(m.text).toContain("ZUS: zgodnie z ustaleniem z 3 grudnia 2026 przerejestrowanie zgłaszają Państwo w styczniu: od 1 stycznia 2027 kończy się "
    + "preferencyjne składki i przechodzę na pełne składki ZUS, czyli ZWUA z kodem 05 70 0 0 (wyrejestrowanie z dniem 1 stycznia 2027, kod "
    + "przyczyny 600) i ZUA z kodem 05 10 0 0 od 1 stycznia 2027, bez dobrowolnego chorobowego, oddział NFZ 01R, termin 8 stycznia 2027. Dziękuję.\n");
  expect(m.text).not.toContain("Proszę o wysłanie do ZUS");
  const acc = { ...OFFICE, zusAgreed: { 2026: "2026-12-03" } };
  expect(accountantStep(d, 2026, DEC, {}, acc).lines[0]).toContain("forma opodatkowania od 2027, potwierdzenie, że ZWUA i ZUA zgłasza biuro "
    + "(ustalone 3 grudnia 2026; pełne składki ZUS od 1 stycznia, termin 8 stycznia 2027).");
  const config = mkdtempSync(join(tmpdir(), "acc-"));
  writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: "a@b.pl", zusAgreed: { 2026: "2026-12-03" } }));
  expect(readAccountant(config)).toEqual({ email: "a@b.pl", mailed: {}, spis: {}, zusAgreed: { 2026: "2026-12-03" } });
});
