import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountantMail, accountantStep, readAccountant, zusChange } from "./accountant";
import type { YearEndData } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

// The ZUS point of the reply to the accountant (accountant.ts zusChange): asked of her, or confirmed when she agreed. A made-up firm.
const data = (): YearEndData => ({
  snapshot: "s", books: { sales: [], buys: [] }, settings: { form: {} } as any,
  account: [{ company_data: { company_name: "Jan Nowak IT", first_name: "Jan", last_name: "Nowak", tax_id: "525-000-00-00" } }],
});
const HER = { email: "anna@biuro.pl", mailed: {}, spis: {} };
const DEC = "2026-12-12" as any;

test("the ZUS scheme change on 1 January: asked of the accountant who sends the DRA, in the mail and the step", () => {
  const zus = (s: any) => ({ ...data(), settings: { form: {}, firmStart: "2026-06-02", sickness: false, draFiledBy: "accountant", ...s } as any });
  expect(zusChange({ draFiledBy: "me", firmStart: "2026-06-02" } as any, 2026)).toBeNull();
  expect(zusChange({ draFiledBy: "accountant" } as any, 2026)).toBeNull();
  expect(zusChange(zus({}).settings, 2027)).toBeNull(); // preferential all through 2027 into 2028
  const m = accountantMail(zus({}), 2026, DEC, { pkd: "62.10.B" });
  expect(m.text).toContain("\n5. Od 1 stycznia 2027 kończy się ulga na start i przechodzę na preferencyjne składki ZUS. Proszę o wysłanie do ZUS "
    + "do 8 stycznia 2027: ZWUA z kodem 05 40 0 0 (wyrejestrowanie z dniem 1 stycznia 2027, kod przyczyny 600) i ZUA z kodem 05 70 0 0 "
    + "od 1 stycznia 2027, bez dobrowolnego chorobowego, oddział NFZ 07R. Jeśli mam to zrobić sam w eZUS, proszę o szybką informację.\n");
  expect(accountantMail(zus({ sickness: true, nfz: "01R" }), 2026, DEC, {}).text).toContain("z dobrowolnym chorobowym, oddział NFZ 01R.");
  const step = accountantStep(zus({}), 2026, DEC, {}, HER);
  expect(step.lines[0]).toBe("Odpowiedź na list „Koniec roku” od Twojej księgowej w biurze: dokumenty, spis z natury, kod PKD, e-Doręczenia, forma "
    + "opodatkowania od 2027, prośba o ZWUA i ZUA (preferencyjne składki ZUS od 1 stycznia, termin 8 stycznia 2027). Możesz ją wysłać od razu. "
    + "Księgowa wpisze to w biurze sama.");
  expect(accountantStep(data(), 2026, DEC, {}, HER).lines[0]).toBe("Odpowiedź na list „Koniec roku” od Twojej księgowej w biurze: dokumenty, "
    + "spis z natury, kod PKD, e-Doręczenia, forma opodatkowania od 2027. Możesz ją wysłać od razu. Księgowa wpisze to w biurze sama.");
  expect(step.due).toBe("2027-01-05");
  // Ryczałt all year (no spis): the ZUS deadline is the step's day.
  expect(accountantStep(zus({ form: { 2026: "ryczalt12" } }), 2026, DEC, {}, HER).due).toBe("2027-01-08");
});

test("ZUS forms she already agreed to send (accountant.json zusAgreed): the mail confirms it instead of asking", () => {
  const d = { ...data(), settings: { form: {}, firmStart: "2026-06-02", sickness: false, draFiledBy: "accountant" } as any };
  const m = accountantMail(d, 2026, DEC, { zusAgreed: "2026-12-07" });
  expect(m.text).toContain("ZUS: zgodnie z ustaleniem z 7 grudnia 2026 przerejestrowanie zgłasza Pani w styczniu: od 1 stycznia 2027 kończy się "
    + "ulga na start i przechodzę na preferencyjne składki ZUS, czyli ZWUA z kodem 05 40 0 0 (wyrejestrowanie z dniem 1 stycznia 2027, kod "
    + "przyczyny 600) i ZUA z kodem 05 70 0 0 od 1 stycznia 2027, bez dobrowolnego chorobowego, oddział NFZ 07R, termin 8 stycznia 2027. Dziękuję.\n");
  expect(m.text).not.toContain("Proszę o wysłanie do ZUS");
  const acc = { ...HER, zusAgreed: { 2026: "2026-12-07" } };
  expect(accountantStep(d, 2026, DEC, {}, acc).lines[0]).toContain("forma opodatkowania od 2027, potwierdzenie, że ZWUA i ZUA zgłasza ona "
    + "(ustalone 7 grudnia 2026; preferencyjne składki ZUS od 1 stycznia, termin 8 stycznia 2027).");
  const config = mkdtempSync(join(tmpdir(), "acc-"));
  writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: "a@b.pl", zusAgreed: { 2026: "2026-12-07" } }));
  expect(readAccountant(config)).toEqual({ email: "a@b.pl", mailed: {}, spis: {}, zusAgreed: { 2026: "2026-12-07" } });
});
