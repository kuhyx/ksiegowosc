import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { accountantMail, accountantRoute, accountantStep, looksLikeEmail, plural, readAccountant, PKD_NAMES } from "./accountant";
import type { YearEndData } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

const SALES = [{ number: "1/11/2026", issueDate: "2026-11-30", net: 1000000 }, { number: "9/12/2025", issueDate: "2025-12-31", net: 1 }] as any;
const BUYS = [{ number: "A-9", issueDate: "2026-09-01", seller: { name: "Example Vendor Ltd", country: "IE" }, net: 30000 },
  { number: "7/2026", issueDate: "2026-03-01", seller: { name: "PROVIDER", country: "PL" }, net: 10000 },
  { number: "A-8", issueDate: "2026-08-01", seller: { name: "Example Vendor Ltd", country: "IE" }, net: 20000 }] as any;
const data = (form: Record<string, string> = {}, code = "62099"): YearEndData => ({
  snapshot: "s", books: { sales: SALES, buys: BUYS }, settings: { form } as any,
  account: [{ firm: { company_name: "Jan Nowak IT", first_name: "Jan", last_name: "Nowak", tax_id: "525-000-00-00", pkdCode: code } }],
});
const NONE = { email: null, mailed: {}, spis: {} }, OFFICE = { email: "office@example.com", mailed: {}, spis: {} };
// A code with a name, read from the table.
const [CODE, NAME] = Object.entries(PKD_NAMES).at(-1)!;
const DEC = "2026-12-05" as any, JAN = "2027-01-02" as any;

test("looksLikeEmail, plural", () => {
  expect(["office@example.com", "a@b", "a b@c.pl", ""].map(looksLikeEmail)).toEqual([true, false, false, false]);
  expect([0, 1, 2, 5, 12, 22, 112].map((n) => plural(n, ["faktura", "faktury", "faktur"]))).toEqual(
    ["0 faktur", "1 faktura", "2 faktury", "5 faktur", "12 faktur", "22 faktury", "112 faktur"]);
});

test("the reply to the letter, point by point: documents, spis to come, PKD 2025 already, e-Doręczenia, ryczałt to come", () => {
  const m = accountantMail(data(), 2026, DEC, { pkd: CODE, adeAsked: "2026-01-26" });
  expect(m.subject).toBe("Re: Koniec roku 2026 (Jan Nowak IT, NIP 5250000000)");
  expect(m.text).toBe([
    "Dzień dobry,", "", "odpowiadam na listę „Koniec roku” dla firmy Jan Nowak IT (NIP 5250000000), punkt po punkcie:", "",
    "1. Dokumenty za 2026: w biurze są wszystkie, 1 faktura sprzedaży i 3 dokumenty kosztowe:",
    "   - sprzedaż 1/11/2026 z 30.11.2026, 10 000,00 zł netto",
    "   - koszt 7/2026 z 01.03.2026, PROVIDER, 100,00 zł netto",
    "   - koszt A-8 z 01.08.2026, Example Vendor Ltd (IE, spoza KSeF), 200,00 zł netto",
    "   - koszt A-9 z 01.09.2026, Example Vendor Ltd (IE, spoza KSeF), 300,00 zł netto",
    "   Fakturę za grudzień wystawię w biurze 31 grudnia. W 2026 nie miałem dotacji, dofinansowań, benefitów ani przychodów z najmu prywatnego.",
    "2. Spis z natury na 31.12.2026 będzie zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. Faktura za grudzień go nie zmienia, "
      + "więc podpiszę go 31 grudnia i prześlę od razu, najpóźniej do 5 stycznia 2027.",
    `3. Kod PKD: sprawdziłem ${CODE} (${NAME}) w kalkulatorze PKD: jest poprawny, nic nie trzeba zmieniać.`,
    "4. e-Doręczenia: adres zamówiłem we wniosku CEIDG z 26 stycznia 2026 (publiczna usługa).",
    "5. Od 1 stycznia 2027 przechodzę na ryczałt od przychodów ewidencjonowanych, stawka 12%. Oświadczenie złożę w CEIDG na początku stycznia z datą 01.01.2027 "
      + "(kreator CEIDG nie przyjmuje daty z przyszłości), najpóźniej do 22 lutego 2027.",
    "", "Proszę o krótkie potwierdzenie.", "", "Pozdrawiam", "Jan Nowak",
  ].join("\n"));
  // In January: no December line; the spis sent already (by „Podpisz i wyślij”); the box from CEIDG; filed already; the same code in the provider.
  const jan = accountantMail(data({ 2027: "ryczalt12" }, CODE), 2026, JAN, { pkd: CODE, spisSent: "2026-12-31", ade: "AE:PL-1", adeAsked: "2026-01-26" }).text;
  expect(jan).toContain("300,00 zł netto\n   W 2026 nie miałem");
  expect(jan).toContain("\n2. Spis z natury na 31.12.2026: podpisany, wysłałem go Państwu osobnym e-mailem 31 grudnia 2026. To spis zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. "
    + `Proszę o wpisanie go w KPiR.\n3. Kod PKD: sprawdziłem ${CODE} (${NAME}) w kalkulatorze PKD: jest poprawny, nic nie trzeba zmieniać.\n4. e-Doręczenia: mam adres AE:PL-1 (wpisany w CEIDG).\n`
    + "5. Od 1 stycznia 2027 rozliczam się ryczałtem");
  // Not signed yet in January: it comes by 5 January.
  expect(accountantMail(data(), 2026, JAN, {}).text).toContain("wartość 0,00 zł. Podpisany prześlę do 5 stycznia 2027.\n");
  // A code with no name known gives only the code; an old PKD 2007 code (CEIDG's API) is to be changed.
  expect(accountantMail(data(), 2026, DEC, { pkd: "63.12.Z" }).text).toContain("\n3. Kod PKD: sprawdziłem 63.12.Z w kalkulatorze PKD: jest poprawny, nic nie trzeba zmieniać.\n");
  expect(accountantMail(data(), 2026, DEC, { pkd: "62.01.Z", pkdYear: "2007" }).text)
    .toContain("\n3. Kod PKD w CEIDG: 62.01.Z to jeszcze PKD 2007. Zmienię go w CEIDG na kod PKD 2025 przed końcem roku.\n");
  // A ryczałt year: no spis; no PKD, no box known; nothing from abroad.
  const r = accountantMail({ ...data({ 2026: "ryczalt12" }), books: { sales: [], buys: [] }, account: { firm: {} } }, 2026, DEC, {});
  expect(r.subject).toBe("Re: Koniec roku 2026 (, NIP )");
  expect(r.text).toContain("\n1. Dokumenty za 2026: w biurze są wszystkie, 0 faktur sprzedaży i 0 dokumentów kosztowych:\n   Fakturę za grudzień");
  expect(r.text).toContain("\n2. Spis z natury: w 2026 jestem na ryczałcie, nie prowadzę KPiR.\n3. W 2027 zostaję na ryczałcie 12%.\n");
});

test("the step: the address once; the reply alone, never with the spis (it goes by „Podpisz i wyślij”); done when both went", () => {
  const ask = accountantStep(data(), 2026, DEC, {}, NONE);
  expect([ask.state, ask.due, ask.action?.path, ask.action?.input?.label]).toEqual(["todo", "2027-01-05", "/api/year-end/accountant", "E-mail biura rachunkowego"]);
  const spisLine = "Podpisany spis z natury idzie do biura osobno: „Podpisz i wyślij” w kroku Spis z natury (od 31 grudnia) podpisuje go i wysyła sam.";
  const now = accountantStep(data(), 2026, DEC, { pkd: CODE }, OFFICE);
  expect([now.state, now.action?.label, now.action?.path, now.action?.mail?.attach]).toEqual(["todo", "Otwórz gotowy e-mail", "/api/year-end/accountant/mailed", undefined]);
  expect(now.action?.mail).toMatchObject({ to: "office@example.com", subject: "Re: Koniec roku 2026 (Jan Nowak IT, NIP 5250000000)" });
  expect(now.copies?.[0]?.value).toBe(now.action?.mail?.text);
  expect(now.lines.slice(1)).toEqual(["E-mail na office@example.com jest poniżej, słowo w słowo. „Otwórz gotowy e-mail” otworzy go w poczcie: tam naciśnij Wyślij.",
    spisLine, "Punkt 1 mówi, że w 2026 nie miałeś dotacji, benefitów ani najmu prywatnego: jeśli miałeś, popraw go przed Wyślij."]);
  // The spis went first: the reply says the day, still with nothing attached.
  const after = accountantStep(data(), 2026, JAN, { pkd: CODE }, { ...OFFICE, spis: { 2026: "2026-12-31" } });
  expect([after.action?.path, after.action?.mail?.attach, after.lines[2]]).toEqual(["/api/year-end/accountant/mailed", undefined,
    "Spis z natury jest już w biurze (wysłany 31 grudnia 2026)."]);
  expect(after.action?.mail?.text).toContain("wysłałem go Państwu osobnym e-mailem 31 grudnia 2026");
  // The reply went in December: done, the spis is its own step (the line still says how it goes).
  const replied = { ...OFFICE, mailed: { 2026: "2026-12-05" } };
  const wait = accountantStep(data(), 2026, JAN, {}, replied);
  expect([wait.state, wait.action?.label, wait.lines.slice(1)]).toEqual(["done", "Otwórz e-mail jeszcze raz", ["Odpowiedź na office@example.com otwarta 2026-12-05.", spisLine]]);
  // Gmail's Sent shows it (sent outside the app too): done, with that day.
  const sent = accountantStep(data(), 2026, DEC, {}, { ...OFFICE, sent: { 2026: "2026-12-05" } });
  expect([sent.state, sent.lines[1]]).toEqual(["done", "Odpowiedź na office@example.com wysłana 5 grudnia 2026 (Gmail, Wysłane)."]);
  // Done: on two days, or on one.
  const done = accountantStep(data(), 2026, JAN, {}, { ...replied, spis: { 2026: "2027-01-02" } });
  expect([done.state, done.action?.label, done.action?.path, done.action?.mail?.attach, done.lines.at(-1)]).toEqual(["done", "Otwórz e-mail jeszcze raz",
    "/api/year-end/accountant/mailed", undefined, "Odpowiedź na office@example.com otwarta 2026-12-05, spis z natury 2027-01-02."]);
  expect(accountantStep(data(), 2026, JAN, {}, { ...OFFICE, mailed: { 2026: "2027-01-02" }, spis: { 2026: "2027-01-02" } }).lines.at(-1))
    .toBe("Odpowiedź na office@example.com otwarta 2027-01-02.");
  // Ryczałt all year: no spis to wait for, nothing attached, no 5 January; done once the reply went.
  const ry = accountantStep(data({ 2026: "ryczalt12" }), 2026, DEC, {}, OFFICE);
  expect([ry.due, ry.action?.mail?.attach, ry.lines.slice(1, -1)]).toEqual([undefined, undefined, ["E-mail na office@example.com jest poniżej, słowo w słowo. „Otwórz gotowy e-mail” otworzy go w poczcie: tam naciśnij Wyślij."]]);
  const ryDone = accountantStep(data({ 2026: "ryczalt12" }), 2026, DEC, {}, { ...OFFICE, mailed: { 2026: "2026-12-05" } });
  expect([ryDone.state, ryDone.action?.mail?.attach, ryDone.lines.at(-1)]).toEqual(["done", undefined, "Odpowiedź na office@example.com otwarta 2026-12-05."]);
});

test("the routes: the address (checked, kept 600), the day the reply opened (the spis day is remanent-send's)", async () => {
  const config = mkdtempSync(join(tmpdir(), "acc-")), h = new Hono();
  let today = "2026-12-05";
  accountantRoute(h, { config, today: () => today as any });
  const post = (p: string, body: string) => h.request(p, { method: "POST", headers: { "content-type": "application/json" }, body });
  expect(readAccountant(config)).toEqual(NONE);
  for (const bad of ["{}", '{"value":"nope"}', "not json"]) {
    expect(await (await post("/api/year-end/accountant", bad)).json()).toEqual({ error: "To nie wygląda na adres e-mail." });
  }
  expect(await (await post("/api/year-end/accountant", '{"value":" office@example.com "}')).json()).toEqual({ said: "Zapisany: office@example.com." });
  expect(statSync(join(config, "accountant.json")).mode & 0o777).toBe(0o600);
  expect((await post("/api/year-end/accountant/mailed", "{}")).status).toBe(200);
  expect(readAccountant(config)).toEqual({ email: "office@example.com", mailed: { 2026: "2026-12-05" }, spis: {} });
  today = "2027-01-02";
  await post("/api/year-end/accountant/mailed", "{}");
  expect(JSON.parse(readFileSync(join(config, "accountant.json"), "utf8"))).toMatchObject({ mailed: { 2026: "2027-01-02" }, spis: {} });
});
