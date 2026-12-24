import { expect, test } from "bun:test";
import { adeStep } from "./ade-step";

const FORM = { date: "2026-01-26", pkd: "62.20.B", others: [], adeAsked: true, adeEmail: "", adeOwn: "" };

/* eslint-disable @typescript-eslint/no-explicit-any */

test("with no key, the public search's address marks the step done and says from when", () => {
  const s = adeStep({ key: false, form: FORM, publicAde: { at: "2026-12-05", ade: "AE:PL-1" } });
  expect(s.state).toBe("done");
  expect(s.copies).toEqual([{ label: "Adres do e-Doręczeń", value: "AE:PL-1" }]);
  expect(s.lines[0]).toStartWith("Wyszukiwarka firm CEIDG (5 grudnia 2026) pokazuje Twój adres do e-Doręczeń: AE:PL-1.");
});

test("the API's answer wins over the public search, even with no address", () => {
  const now = { pkd: "62.20.B", pkdYear: "2025", others: [], ade: "", status: "AKTYWNY" };
  expect(adeStep({ key: true, form: FORM, now, publicAde: { at: "2026-12-05", ade: "AE:PL-1" } }).state).toBe("todo");
});

test("the public search with no address, or not answering, stays a line to check by hand", () => {
  const none = adeStep({ key: false, form: FORM, publicAde: { at: "2026-12-05", ade: "" } });
  expect(none.state).toBe("info");
  expect(none.lines[0]).toBe("Wyszukiwarka firm CEIDG (5 grudnia 2026) nie pokazuje adresu do e-Doręczeń. Sprawdź tam sam albo na edoreczenia.gov.pl.");
  expect(none.lines[1]).toContain("(powiadomienia na Twój e-mail)");
  expect(none.links!.map((l) => l.label)).toContain("Sprawdź w wyszukiwarce CEIDG");
  const down = adeStep({ key: false, form: FORM, publicAde: { at: "2026-12-05", error: "przerwa serwisowa w CEIDG" } });
  expect(down.lines[0]).toBe("Wyszukiwarka firm CEIDG (5 grudnia 2026): przerwa serwisowa w CEIDG. Aplikacja zapyta znowu za godzinę.");
  expect(down.action!.path).toBe("/api/year-end/ceidg-key");
});

test("CEIDG silent: Gmail's mails give the box, from when it works, and each letter still in it with its last day", () => {
  const gmail = { at: "2026-12-05", ade: "AE:PL-9", created: "2026-02-02", active: "2026-02-10", letters: [{ day: "2026-08-03", id: "PPSA-E-1" }, { day: "2026-01-10", id: "PPSA-E-2" }] };
  const down = { at: "2026-12-05", error: "przerwa serwisowa w CEIDG" };
  const s = adeStep({ key: false, form: FORM, publicAde: down, mailAde: gmail, today: "2026-12-05" });
  expect([s.state, s.copies![0]!.value]).toEqual(["info", "AE:PL-9"]);
  expect(s.lines).toEqual([
    "Gmail: adres do e-Doręczeń AE:PL-9 założony 2 lutego 2026, skrzynka aktywna od 10 lutego 2026 (e-maile z edoreczenia.gov.pl i Poczty Polskiej). "
      + "Listy z urzędów czytasz na edoreczenia.gov.pl albo w mObywatelu.",
    expect.stringMatching(/^„Sprawdź skrzynkę”: aplikacja sama otwiera skrzynkę firmy/),
    "Poczta Polska pisała 3 sierpnia 2026 o nowym liście w tej skrzynce (PPSA-E-1). Jeśli go nie otworzyłeś, zrób to najpóźniej 29 stycznia 2027: "
      + "potem skrzynka go usuwa (za doręczony uznaje się go i tak po 14 dniach)."]);
  // Once the letters are gone: done. No mail about the activation: to do. No day given: every letter is named.
  expect(adeStep({ key: false, form: FORM, mailAde: gmail, today: "2027-01-30" }).state).toBe("done");
  const off = adeStep({ key: false, form: FORM, mailAde: { ...gmail, active: undefined, letters: undefined } });
  expect([off.state, off.lines[1]]).toEqual(["todo", "Nie widzę e-maila o aktywacji skrzynki. Aktywuj ją: biznes.gov.pl > Konto Przedsiębiorcy > e-Doręczenia > Aktywuj."]);
  expect(off.lines[0]).toContain("założony 2 lutego 2026 (e-maile");
  expect(adeStep({ key: false, form: FORM, mailAde: gmail }).lines).toHaveLength(4);
  // CEIDG's address wins; Gmail's letters show only when it is the same box.
  const pub = { at: "2026-12-05", ade: "AE:PL-9" };
  expect(adeStep({ key: false, form: FORM, publicAde: pub, mailAde: gmail, today: "2026-12-05" }).lines).toHaveLength(3);
  expect(adeStep({ key: false, form: FORM, publicAde: { ...pub, ade: "AE:PL-8" }, mailAde: gmail, today: "2026-12-05" }).state).toBe("done");

  // The box read (ade-box.json): an opened letter is named with its day and file, and no longer asked for.
  const box = { at: "2026-12-05", ade: "AE:PL-9", letters: [{ id: "PPSA-E-1", from: "KPRM", subject: "Skrzynka jest aktywna", sent: "2026-01-02 10:00",
    received: "2026-01-02 10:00", file: "e-doreczenia/a.zip" }, { id: "PPSA-E-3", from: "US", subject: "x", sent: "2026-01-02 10:00" }] };
  const read = adeStep({ key: false, form: FORM, mailAde: gmail, box, today: "2026-12-05" });
  expect([read.state, read.lines.slice(2)]).toEqual(["done", ["Skrzynka sprawdzona 5 grudnia 2026: listów w Odebranych 2.", "List od KPRM „Skrzynka jest aktywna” (wysłany 2 stycznia 2026): otwarty 2 stycznia 2026, "
    + "plik w Dokumentach firmy: e-doreczenia/a.zip."]]);
  expect(adeStep({ key: false, form: FORM, mailAde: gmail, box: { ...box, letters: [{ ...box.letters[0]!, file: undefined }] }, today: "2026-12-05" }).lines[3])
    .toEndWith("otwarty 2 stycznia 2026.");
  expect(adeStep({ key: false, form: FORM, mailAde: gmail, box: { ...box, ade: "AE:PL-8" }, today: "2026-12-05" }).lines).toHaveLength(3);
});

test("Sprawdź skrzynkę: the key, then the link to mObywatel while it waits, then reading, then an error with the last read", () => {
  const gmail = { at: "2026-12-05", ade: "AE:PL-9", created: "2026-02-02", active: "2026-02-10" };
  const box = { at: "2026-12-10", ade: "AE:PL-9", letters: [] };
  const at = (check: any) => adeStep({ key: false, form: FORM, mailAde: gmail, box, check, today: "2026-12-05" });
  expect(at(null).action).toEqual({ label: "Sprawdź skrzynkę (potwierdzisz w mObywatelu)", path: "/api/year-end/ade/check" });
  const wait = at({ at: "t", state: "waiting", link: "mobywatel://app/q", sent: true });
  expect(wait.links![0]).toEqual({ label: "Zaloguj w mObywatelu", url: "mobywatel://app/q" });
  expect(wait.lines[2]).toBe("Potwierdź logowanie w mObywatelu w 5 minut: telefon już go pokazuje, potem „Udostępnij dane”.");
  expect(at({ at: "t", state: "waiting", link: "m://" }).lines[2]).toContain("na telefonie dotknij „Zaloguj w mObywatelu”");
  expect(at({ at: "t", state: "reading" }).lines.slice(2)).toEqual(["Czytam skrzynkę… Odśwież za minutę."]);
  expect(at({ at: "t", state: "error", error: "Nie wiem" }).lines.slice(2)).toEqual(["Sprawdzanie skrzynki nie wyszło: Nie wiem. Spróbuj znowu.",
    "Skrzynka sprawdzona 10 grudnia 2026: listów w Odebranych 0."]);
  expect(adeStep({ key: false, form: FORM, mailAde: gmail, check: { at: "t", state: "error", error: "x" } }).lines).toHaveLength(3);
  expect(adeStep({ key: false, form: FORM, mailAde: { ...gmail, active: undefined } }).action).toBeUndefined();
});
