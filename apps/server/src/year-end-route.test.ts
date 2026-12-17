import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { gr } from "@ksiegowosc/domain";
import { proofLine, yearEndOf, yearEndRoute, yearEndYear, type YearEndData, type YearEndFacts } from "./year-end-route";
import { plDate } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up firm: invoices to a client abroad June-November 2026, the provider fee and one cost from Ireland.
const sale = (m: string) => ({ number: `1/${m}/2026`, issueDate: `2026-${m}-30`, workEnd: `2026-${m}-30`, kind: "np-28b", net: gr(512_000),
  buyer: { name: "Client Ltd", country: "US", taxId: "1" }, ksef: { mode: "outside" } });
const buy = (name: string, country: string, kind: string, mode: string, d = "2026-07-01") =>
  ({ number: "F1", issueDate: d, kind, net: gr(35_900), seller: { name, country, taxId: "1" }, ksef: { mode } });
const buys = [buy("Biuro Sp. z o.o.", "PL", "domestic", "outside"), buy("Biuro Sp. z o.o.", "PL", "domestic", "outside"),
  buy("Cloud Ltd", "IE", "import-28b", "none"), buy("Sklep", "PL", "domestic", "ksef"), buy("Old", "PL", "domestic", "ksef", "2025-12-01")];
const account = { company_data: { tax_id: "525-000-00-00", company_name: "Jan Kowalski Software", first_name: "Jan", last_name: "Kowalski",
  street: "Prosta 1", postal_code: "00-001", city: "Warszawa", business_activity_code: "90099" } };
const data = (settings: any = {}, sales = ["06", "07", "08", "09", "10", "11"].map(sale)): YearEndData =>
  ({ snapshot: "/x/2026-12-12T08-00-00", books: { sales: sales as any, buys: buys as any }, account, settings: { pit11From: {}, jobs: {}, ...settings } });
const facts = (f: Partial<YearEndFacts> = {}): YearEndFacts => ({ remanent: false, proofs: [], form: null, key: false, ...f });
const FORM = { date: "2026-05-25", pkd: "62.10.B", others: [], adeAsked: true, adeEmail: "jan@example.com", adeOwn: "" };
const step = (s: ReturnType<typeof yearEndOf>, start: string) => s.steps.find((x) => x.title.startsWith(start))!;

test("the year: this one in December, else the last; plDate in Polish", () => {
  expect(yearEndYear("2026-12-12" as any)).toBe(2026);
  expect(yearEndYear("2027-01-04" as any)).toBe(2026);
  expect(plDate("2027-02-22")).toBe("22 lutego 2027");
});

test("proofLine counts the year's transfer proofs by kind", () => {
  const files = ["autopay_zus_26m06.pdf", "autopay_pit_5_26m08.pdf", "autopay_pit_5_26m10.pdf", "biuro_rachunkowe_26m07.pdf",
    "potwierdzenie_przelewu_2026_05.pdf", "autopay_zus_25m12.pdf"];
  expect(proofLine(files, 2026)).toStartWith("Potwierdzenia przelewów 2026 w kopii z biura: 5 (ZUS za miesiące 06; PIT-5 za 08, 10; "
    + "opłata biura 1; inne przelewy 1). Gdy płacisz");
  expect(proofLine([], 2026)).toStartWith("Potwierdzenia przelewów 2026 w kopii z biura: 0. Gdy");
});

test("December 2026 on the scale, from the CEIDG-1 only: what is left to do", () => {
  const s = yearEndOf(data({ pit11From: { 2026: "Firma X" } }), "2026-12-12" as any, facts({ form: FORM, proofs: ["autopay_zus_26m06.pdf"] }));
  expect(s.title).toBe("Koniec roku 2026");
  expect(s.steps.map((x) => [x.title, x.state, x.due])).toEqual([
    ["Spis z natury na 31 grudnia 2026", "todo", "2027-01-05"], ["Dokumenty za 2026 w biurze", "info", undefined],
    ["Kody PKD", "done", undefined], ["Skrzynka e-Doręczeń", "info", undefined],
    ["Forma opodatkowania w 2027: ryczałt", "todo", "2027-02-22"], ["E-mail do księgowej biura", "todo", "2027-01-05"],
    ["PIT-11 za 2026", "todo", "2027-03-01"],
  ]);
  expect(step(s, "Spis").action!.label).toBe("Zrób spis z natury (PDF)");
  const docs = step(s, "Dokumenty").lines;
  expect(docs[0]).toBe("Sprzedaż: 6 faktur, razem 30 720,00 zł; ostatnia 1/11/2026 z 2026-11-30.");
  expect(docs[1]).toStartWith("Faktury za grudzień jeszcze nie ma");
  expect(docs[2]).toBe("Koszty: 4 dokumenty, razem 1 436,00 zł netto, wszystkie już w biurze. Spoza KSeF lub z zagranicy: "
    + "Biuro Sp. z o.o. ×2, Cloud Ltd (IE).");
  expect(step(s, "Kody").lines).toEqual(["We wniosku CEIDG z 2026-05-25: główny kod 62.10.B.",
    "Firma powstała w 2026, a CEIDG od 2025 r. zapisuje nowe firmy kodami PKD 2025: nic do zmiany.",
    "Sprawdzisz to w kalkulatorze PKD gofin, który poleca biuro: kod PKD 2007 daje jego odpowiednik w PKD 2025 (62.01.Z daje 62.10.A i 62.10.B)."]);
  const ade = step(s, "Skrzynka");
  expect(ade.lines[0]).toContain("zakładał skrzynkę u publicznego dostawcy (powiadomienia na jan@example.com)");
  expect(ade.action!.path).toBe("/api/year-end/ceidg-key");
  expect(step(s, "PIT-11").lines[0]).toStartWith("Od: Firma X.");
  // The reply to the accountant's letter takes the PKD and the box from CEIDG: asked in the CEIDG-1, or the address found.
  const her = { accountant: { email: "anna@biuro.pl", mailed: {}, spis: {} } };
  const mail = (f: Partial<YearEndFacts>) => step(yearEndOf(data(), "2026-12-12" as any, facts({ ...her, ...f })), "E-mail").action!.mail!.text;
  expect(mail({ form: FORM })).toContain("nic nie trzeba zmieniać.\n4. e-Doręczenia: adres zamówiłem we wniosku CEIDG z 25 maja 2026 (publiczna usługa).\n");
  expect(mail({ form: FORM, publicAde: { at: "2026-12-12", ade: "AE:PL-2" } })).toContain("\n4. e-Doręczenia: mam adres AE:PL-2 (wpisany w CEIDG).\n");
  // CEIDG down: Gmail's mails about the box give the address and the day it was activated.
  const gmail = { at: "2026-12-12", ade: "AE:PL-4", created: "2026-06-02", active: "2026-06-22", letters: [{ day: "2026-06-22", id: "P" }] };
  expect(mail({ form: FORM, publicAde: { at: "2026-12-12", error: "przerwa serwisowa w CEIDG" }, mailAde: gmail }))
    .toContain("\n4. e-Doręczenia: mam aktywny adres AE:PL-4 (skrzynka aktywna od 22 czerwca 2026).\n");
  expect(mail({ form: FORM, mailAde: { ...gmail, active: undefined } })).toContain("\n4. e-Doręczenia: mam adres AE:PL-4 (wpisany w CEIDG).\n");
  const viaGmail = yearEndOf(data(), "2026-12-12" as any, facts({ form: FORM, mailAde: gmail }));
  expect(viaGmail.source).toContain("Gmail (e-Doręczenia), wniosek CEIDG");
  expect(step(viaGmail, "Skrzynka").state).toBe("info");
  expect(mail({ now: { pkd: "62.10.B", pkdYear: "2025", others: [], ade: "AE:PL-3", status: "AKTYWNY" }, key: true }))
    .toContain("\n4. e-Doręczenia: mam adres AE:PL-3");
  expect(mail({ form: { ...FORM, adeAsked: false } })).not.toContain("e-Doręczenia");
  expect(s.source).toBe("księgi z biura (kopia 2026-12-12T08-00-00), tax.json, wniosek CEIDG z biura");
});

test("in January, with CEIDG's answer, the spis made, ryczałt chosen and the PIT-11 read", () => {
  const settings = { form: { 2027: "ryczalt12" }, pit11From: { 2026: "Firma X" }, jobs: { 2026: [{ payer: "Firma X", pay: "1000.00", advance: "120.00",
    file: "/home/x/Downloads/pit11.xml" }, { payer: "Y", pay: "1.00", advance: "0.00" }] } };
  const now = { pkd: "62.01.Z", pkdYear: "2007", others: ["62.02.Z"], ade: "AE:PL-1", status: "AKTYWNY" };
  const s = yearEndOf(data(settings, []), "2027-01-04" as any, facts({ remanent: true, signed: true, now, key: true, form: { ...FORM, adeEmail: "" },
    accountant: { email: "k@biuro.pl", mailed: {}, spis: { 2026: "2027-01-03" } } }));
  expect(step(s, "Spis").state).toBe("done"); // the day it went (accountant.json): remanent-step.test.ts has the rest
  expect(step(s, "Dokumenty").lines[0]).toBe("Sprzedaż: 0 faktur, razem 0,00 zł.");
  const pkd = step(s, "Kody");
  expect([pkd.state, pkd.lines[0], pkd.links![0]!.label]).toEqual(["todo", "W CEIDG (dziś): główny kod 62.01.Z, pozostałe 62.02.Z.", "Zmień dane w CEIDG"]);
  expect(step(s, "Skrzynka")).toMatchObject({ state: "done", copies: [{ value: "AE:PL-1" }] });
  expect(step(s, "Forma")).toMatchObject({ title: "Forma opodatkowania w 2027", state: "done" });
  expect(step(s, "Forma").lines[0]).toStartWith("W 2027: ryczałt 12%");
  expect(step(s, "Forma").guide!.pages.map((p) => p.title)).toEqual(["Powiedz mBankowi", "Rodzaj księgowości", "Nie ma tego pola?"]);
  expect(step(s, "PIT-11").lines).toEqual(["Wczytany: Firma X: przychód 1000.00 zł, zaliczka 120.00 zł (pit11.xml). PIT-36 (podgląd) już go liczy.",
    "Wczytany: Y: przychód 1.00 zł, zaliczka 0.00 zł. PIT-36 (podgląd) już go liczy."]);
  expect(s.source).toEndWith("API CEIDG");
});

test("PKD 2025 in CEIDG, no box, CEIDG down, the form on ryczałt or liniowy already, the account as a list", () => {
  const now = { pkd: "62.10.B", pkdYear: "2025", others: [], ade: "", status: "AKTYWNY" };
  const d = { ...data({ form: { 2026: "ryczalt12" } }), account: [{ company_data: { business_activity_code: "6210B" } }] };
  const s = yearEndOf(d, "2026-12-01" as any, facts({ now }));
  expect(s.steps[0]!.title).toBe("Dokumenty za 2026 w biurze");
  expect(step(s, "Kody").lines).toEqual(["W CEIDG (dziś): główny kod 62.10.B.", "To już kody PKD 2025: nic do zmiany.",
    "Sprawdzisz to w kalkulatorze PKD gofin, który poleca biuro: kod PKD 2007 daje jego odpowiednik w PKD 2025 (62.01.Z daje 62.10.A i 62.10.B)."]);
  expect(step(s, "Kody").links).toEqual([{ label: "Kalkulator PKD (gofin)", url: "https://kalkulatory.gofin.pl/kalkulatory/kalkulator-pkd" }]);
  expect(step(s, "Skrzynka").state).toBe("todo");
  const down = yearEndOf(data({ form: { 2027: "liniowy" } }), "2026-12-01" as any, facts({ nowError: "CEIDG 500", key: true }));
  expect(down.warnings).toEqual(["CEIDG: CEIDG 500"]);
  expect(down.steps.find((x) => x.title === "Kody PKD")).toBeUndefined();
  expect(step(down, "Skrzynka").lines).toEqual(["CEIDG nie odpowiedział (CEIDG 500); poniżej to, co wiadomo bez niego.",
    "Każda firma z CEIDG musi mieć adres do e-Doręczeń od 1 października 2026. Sprawdź na edoreczenia.gov.pl albo w mObywatelu."]);
  expect(step(down, "Skrzynka").action).toBeUndefined();
  expect(step(down, "Forma").lines[0]).toStartWith("W 2027: podatek liniowy 19%");
  expect(step(down, "Forma").guide).toBeUndefined();
  expect(step(yearEndOf(data({ form: { 2027: "skala", 2026: "liniowy" } }), "2026-12-01" as any, facts()), "Forma").lines[0])
    .toStartWith("W 2027: skala");
  const bare = yearEndOf({ ...data(), account: {} }, "2026-12-01" as any, facts({ form: { ...FORM, adeAsked: false } }));
  expect(step(bare, "Kody").lines).toHaveLength(3);
  expect(step(bare, "Skrzynka").lines[0]).toStartWith("Każda firma");
  expect(yearEndOf({ ...data(), account: [] }, "2026-12-01" as any, facts({ form: FORM })).steps).toHaveLength(6);
});

function app(over: any = {}) {
  const home = mkdtempSync(join(tmpdir(), "ye-")), config = join(home, "conf"), manual = join(home, "manual"), documents = join(home, "docs");
  mkdirSync(config);
  mkdirSync(join(manual, "Potwierdzenia przelewów"), { recursive: true });
  writeFileSync(join(manual, "Potwierdzenia przelewów", "autopay_zus_26m06.pdf"), "");
  const printed: string[] = [], pit11: number[] = [];
  const h = new Hono();
  yearEndRoute(h, { load: async () => data(), today: () => "2026-12-12" as any, config, manual, documents,
    pdf: (html, out) => (printed.push(html), writeFileSync(out, "%PDF")), pit11: () => void pit11.push(1), ...over });
  return { h, config, documents, printed, pit11, manual };
}

test("GET /api/year-end: no store, reads a new PIT-11 first, the proofs from disk; the spis made by POST", async () => {
  const a = app();
  const r = await a.h.request("/api/year-end");
  expect(r.headers.get("cache-control")).toBe("no-store");
  const j: any = await r.json();
  expect(a.pit11).toEqual([1]);
  expect(j.steps[1].lines[3]).toStartWith("Potwierdzenia przelewów 2026 w kopii z biura: 1 (ZUS");
  expect([j.steps[0].lines.at(-1), a.printed.length]).toEqual(["Szkic gotowy (spis-z-natury-2026-12-31.pdf); podpiszesz go od 31 grudnia w mObywatelu.", 1]);
  expect(await (await a.h.request("/api/year-end/remanent", { method: "POST" })).json())
    .toEqual({ said: "Gotowy: spis-z-natury-2026-12-31.pdf w Dokumentach firmy. Podpisz go i dodaj w biurze do 5 stycznia." });
  expect(existsSync(join(a.documents, "spis-z-natury-2026-12-31.pdf"))).toBe(true);
  expect(a.printed[0]).toContain("Jan Kowalski Software");
  expect(a.printed[0]).toContain("Prosta 1, 00-001 Warszawa");
  const drafted = ((await (await a.h.request("/api/year-end")).json()) as any).steps[0];
  expect([drafted.state, drafted.lines.at(-1), drafted.action])
    .toEqual(["todo", "Szkic gotowy (spis-z-natury-2026-12-31.pdf); podpiszesz go od 31 grudnia w mObywatelu.", undefined]);
  // In December the app drafts it by itself, once (above); from 31 December you sign it; a ryczałt year needs none.
  const eve = app({ today: () => "2026-12-31" as any });
  expect(((await (await eve.h.request("/api/year-end")).json()) as any).steps[0].action.label).toBe("Podpisz w mObywatelu");
  await eve.h.request("/api/year-end");
  expect([eve.printed.length, existsSync(join(eve.documents, "spis-z-natury-2026-12-31.pdf"))]).toEqual([1, true]);
  // Signed but not sent yet: the step is not done and the same key sends it.
  writeFileSync(join(eve.documents, "spis-z-natury-2026-12-31-podpisany.pdf"), "%PDF");
  expect(((await (await eve.h.request("/api/year-end")).json()) as any).steps[0])
    .toMatchObject({ state: "todo", action: { label: "Wyślij do księgowej", path: "/api/year-end/remanent/send" } });
  const rycz = app({ today: () => "2026-12-31" as any, load: async () => ({ ...data(), settings: { form: { 2026: "ryczalt12" } } as any }) });
  await rycz.h.request("/api/year-end");
  expect(rycz.printed).toEqual([]);
  const bare = app({ manual: "/nowhere", pit11: undefined, load: async () => ({ ...data(), account: [{ company_data: {} }] }) });
  expect(((await (await bare.h.request("/api/year-end")).json()) as any).steps[1].lines[3]).toStartWith("Potwierdzenia przelewów 2026 w kopii z biura: 0.");
  expect((await bare.h.request("/api/year-end/remanent", { method: "POST" })).status).toBe(200);
  expect(bare.printed[0]).toContain("<b>NIP:</b> <br>");
  const none = app({ load: async () => ({ ...data(), account: undefined }) });
  expect((await none.h.request("/api/year-end/remanent", { method: "POST" })).status).toBe(200);
});

test("POST /api/year-end/pit11 reads new files, then says what the year holds", async () => {
  const a = app();
  const r = await a.h.request("/api/year-end/pit11", { method: "POST" });
  expect(await r.json()).toEqual({ said: "Nie ma jeszcze PIT-11 za 2026: ani w Pobranych, ani z telefonu." });
  expect(a.pit11).toEqual([1]);
});
