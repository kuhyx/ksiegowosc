// The rows of "Do zrobienia" as steps: the file, the page, the transfer; nothing to pay at 0. Made-up books only.
import { expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gr, taxMicroAccount } from "@ksiegowosc/domain";
import type { DueRow } from "@ksiegowosc/provider-export/due";
import { type DueFacts, EZUS, JPK_SEND, dueSteps, payStep } from "./due-steps";
import { NIP, REF, biuro, data, facts, home, row, serve } from "./fake-due";

/* eslint-disable @typescript-eslint/no-explicit-any */

const all = (r: DueRow, f: DueFacts) => dueSteps(r, f).steps;
const text = (r: DueRow, f: DueFacts) => JSON.stringify(dueSteps(r, f));

test("payStep: the ready transfer; none at 0, no sum while the month runs, paid is done", () => {
  const f = facts();
  expect(payStep(row("PIT-5"), f, "zaliczkę PIT")).toBeNull();
  expect(payStep(row("ZUS", { amount: undefined }), f, "ZUS")).toMatchObject({ title: "Zapłać ZUS", state: "info" });
  const pit = payStep(row("PIT-5", { amount: gr(10000), ...biuro(12345) }), f, "zaliczkę PIT")!;
  expect(pit).toMatchObject({ title: "Zapłać zaliczkę PIT: 123,45 zł", state: "todo", due: "2026-12-28", transfer: { to: "mikrorachunek", account: taxMicroAccount(NIP), amount: 12345, qr: null } });
  expect(pit.lines).toHaveLength(1);
  expect(payStep(row("ZUS", { amount: gr(43254), ...biuro(43254, "paid", true) }), f, "ZUS")).toEqual({ title: "Zapłać ZUS: 432,54 zł", state: "done", lines: ["Zapłacone: tak pokazuje biuro."] });
  const zus = payStep(row("ZUS", { amount: gr(43254), ...biuro(0, "draft") }), f, "ZUS")!;
  expect(zus.transfer).toMatchObject({ to: "ZUS", amount: 43254 });
  expect(zus.lines[1]).toContain("biuro nie zamknęło jeszcze tego miesiąca");
  expect(payStep(row("PIT-5", { amount: gr(10000), check: "DIFF", ...biuro(12345) }), f, "zaliczkę PIT")!.lines[1])
    .toBe("Uwaga: nasza kwota to 100,00 zł, a biura 123,45 zł. Zapytaj biuro, zanim zapłacisz.");
  // An account number we do not trust is never shown.
  const bad = payStep(row("ZUS", { amount: gr(43254) }), facts({ ids: "the ZUS account fails the IBAN check" }), "ZUS")!;
  expect([bad.transfer, bad.lines[0]]).toEqual([undefined, "Nie mam pewnego numeru konta: the ZUS account fails the IBAN check"]);
});

test("JPK with 0 zł: the file, the page, the UPO back to the accountant; no payment anywhere", () => {
  const file = { folder: "firma", file: "jpk_v7m_2026-11-01.xml" }, upo = { folder: "telefon", file: "upo.pdf", ref: REF };
  const s = dueSteps(row("JPK_V7M"), facts({ jpk: { id: "7", day: "2026-12-03", file }, upo }));
  expect([s.title, s.intro]).toEqual(["JPK_V7M: listopad 2026", "Termin: 28 grudnia 2026. Podatku do zapłaty nie ma."]);
  expect(s.steps.map((x) => [x.title, x.state])).toEqual([["Pobierz plik JPK za listopad 2026", "done"], ["Wyślij plik do urzędu", "done"], ["Odeślij UPO do biura", "todo"]]);
  expect(s.steps[0]!.file).toEqual({ label: "Pobierz plik JPK", ...file });
  expect(s.steps[1]!.links![0]!.url).toBe(JPK_SEND);
  expect(s.steps[2]!.action!.mail).toMatchObject({ to: "biuro@example.com", subject: "Re: JPK 1126", attach: { folder: "telefon", file: "upo.pdf" }, text: expect.stringContaining(REF) });
  expect(JSON.stringify(s)).not.toContain("Zapłać");
  // No UPO: the office does not have the file yet.
  expect(all(row("JPK_V7M"), facts({ jpk: { id: "7", day: "2026-12-03", file } })).map((x) => x.state)).toEqual(["todo", "todo", "todo"]);
});

test("JPK: no file yet asks nothing of you (it comes by itself); with VAT the transfer comes last; once sent all is done", () => {
  const ask = all(row("JPK_V7M", biuro(12300)), facts());
  expect(ask[0]!.action).toBeUndefined();
  expect(ask[0]!.lines[1]).toContain("sama pobierze plik i da Ci znać");
  expect(ask[2]!.action).toBeUndefined(); // no UPO yet: nothing to attach
  expect(ask.at(-1)!).toMatchObject({ title: "Zapłać VAT: 123,00 zł", transfer: { amount: 12300 } });
  expect(all(row("JPK_V7M", biuro(0, "sent")), facts()).map((x) => x.state)).toEqual(["done", "done", "done"]);
  expect(all(row("JPK_V7M"), facts({ jpk: { id: "7", day: "2026-12-03", file: { folder: "firma", file: "x.xml" }, answered: "2026-12-04" } })).map((x) => x.state)).toEqual(["done", "done", "done"]);
  const running = all(row("JPK_V7M", { amount: undefined }), facts());
  expect(running.map((x) => x.state)).toEqual(["info", "info"]);
});

test("ZUS and the tax advances: pay only when there is a sum; DRA yours only without the accountant", () => {
  const zus = row("ZUS", { amount: gr(43254) });
  expect(all(zus, facts()).map((x) => x.title)).toEqual(["Zapłać ZUS: 432,54 zł"]);
  const own = all(zus, facts({ draByAccountant: false }));
  expect([own[0]!.title, own[0]!.links![0]!.url]).toEqual(["Wyślij DRA", EZUS]);
  expect([own[0]!.file, own[0]!.lines[0]]).toEqual([undefined, expect.stringContaining("ksiegowosc dra 2026-11")]);
  expect(all(zus, facts({ draByAccountant: false, dra: { folder: "dra", file: "2026-11.xml" } }))[0]!.file).toEqual({ label: "Pobierz plik DRA", folder: "dra", file: "2026-11.xml" });
  expect(all(row("PIT-5"), facts())).toEqual([{ title: "Nic do zrobienia", state: "done", lines: ["Wychodzi 0 zł: nic nie płacisz i nic nie wysyłasz."] }]);
  expect(all(row("ryczałt", { amount: gr(12000) }), facts())[0]!.title).toBe("Zapłać ryczałt: 120,00 zł");
});

test("ZUS forms: agreed with the accountant, asked of them, or your own in eZUS", () => {
  const r = row("ZUS-forms", { period: "2027-01", amount: undefined, date: "2027-01-08" });
  const zus = { prev: "ulgaNaStart" as const, now: "preferential" as const, by: "2027-01-08" as any, text: "Od 1 stycznia..." };
  expect(all(r, facts({ zus: { ...zus, agreed: "2026-12-03" } }))[0]).toEqual({ title: "ZWUA i ZUA wysyła biuro", state: "done",
    lines: ["Ustalone z biurem 3 grudnia 2026. Ty nic nie wysyłasz.", "Teraz: ulga na start. Od 1 stycznia 2027: preferencyjne składki."] });
  expect(all(r, facts({ zus }))[0]!.action!.mail).toMatchObject({ to: "biuro@example.com", text: "Dzień dobry,\n\nOd 1 stycznia...\n\nPozdrawiam" });
  expect(all(r, facts({ zus, email: null }))[0]!.action).toBeUndefined();
  expect(all(r, facts({ zus: null }))[0]!.links![0]!.url).toBe(EZUS);
  expect(dueSteps(r, facts()).title).toBe("Zgłoszenia ZUS: styczeń 2027");
});

test("the year's rows take Koniec roku's own steps; the health settlement says who does it", () => {
  const step = { title: "S", state: "todo" as const, lines: [] }, y = (kind: string) => row(kind, { period: undefined, amount: undefined });
  expect(all(y("tax-form"), facts({ form: step }))).toEqual([step]);
  expect(all(y("PIT-11"), facts({ pit11: step }))).toEqual([step]);
  expect(all(y("PIT-36"), facts({ pit36: step }))).toEqual([step]);
  expect(all(y("PIT-28"), facts())[0]!.lines).toEqual(["Nic nie musisz tu robić."]);
  expect(text(y("ZUS-health-year"), facts())).toContain("Biuro rozliczy je");
  expect(text(y("ZUS-health-year"), facts({ draByAccountant: false }))).toContain("blok XII");
});

test("GET /api/due/steps: a row by its kind and day, with what the app knows about it", async () => {
  const yearEnd = home({ email: "biuro@example.com", zusAgreed: { 2027: "2027-12-03" } });
  writeFileSync(join(yearEnd.documents, "upo.pdf"), "x");
  // Only a file newer than the month it confirms counts, whatever the real clock says.
  utimesSync(join(yearEnd.documents, "upo.pdf"), new Date("2027-12-03"), new Date("2027-12-03"));
  const jpk = { file: join(yearEnd.config, "jpk-mail.json"), documents: yearEnd.documents, gmail: async () => "no messages\n" };
  writeFileSync(jpk.file, JSON.stringify({ "2027-11": { id: "7", day: "2027-12-03", file: { folder: "firma", file: "jpk.xml" } } }));
  const get = serve({ yearEnd, jpk, text: () => `Identyfikator dokumentu ${REF}\nCzęść deklaracyjna: 11/2027`, pit36: (_d, y) => ({ title: `PIT-36 za ${y}`, state: "todo", lines: [] }) });
  const rows = (await get("/api/due?days=400")).body.rows as any[];
  const open = async (kind: string, f = get) => {
    const r = rows.find((x) => x.kind === kind && (kind !== "JPK_V7M" || x.period === "2027-11"));
    return (await f(`/api/due/steps?kind=${encodeURIComponent(kind)}&date=${r.date}`)).body.steps as any[];
  };
  const j = await open("JPK_V7M");
  expect(j[0].file).toEqual({ label: "Pobierz plik JPK", folder: "firma", file: "jpk.xml" });
  expect(j[2].action.mail.attach).toEqual({ folder: "firma", file: "upo.pdf" });
  const forms = rows.find((r) => r.kind === "tax-form")!;
  expect(forms.date).toStartWith("2028-02");
  expect((await open("tax-form"))[0].title).not.toBe("Nic do zrobienia");
  expect((await open("PIT-11"))[0].title).toBe("PIT-11 za 2027");
  expect((await open("PIT-36"))[0].title).toBe("PIT-36 za 2027");
  expect((await open("ZUS"))[0].transfer).toMatchObject({ to: "ZUS", account: taxMicroAccount(NIP) });
  expect((await get("/api/due/steps?kind=ZUS-forms&date=2028-01-10")).body.steps[0].title).toBe("ZWUA i ZUA wysyła biuro");
  // Without Koniec roku and Gmail: the same rows, no file, no e-mail; a broken account number says why.
  const bare = serve({}, { ...data(), account: { firm: { tax_id: NIP }, taxSetup: { zusAccountNo: "12" } } as any });
  expect((await open("JPK_V7M", bare))[0].file).toBeUndefined();
  expect((await open("ZUS", bare))[0].lines[0]).toContain("fails the IBAN check");
  expect((await open("PIT-36", bare))[0].title).toBe("Nic do zrobienia");
  expect((await bare("/api/due/steps?kind=ZUS-forms&date=2028-01-10")).body.steps[0].action).toBeUndefined();
  // A scheme that stays the same, and your own DRA: the forms are yours in eZUS.
  expect((await serve({}, data({ draFiledBy: undefined }))("/api/due/steps?kind=ZUS-forms&date=2028-01-10")).body.steps[0].links[0].url).toBe(EZUS);
  const mine = serve({ yearEnd }, data({ draFiledBy: undefined })), z = rows.find((r) => r.kind === "ZUS" && r.period === "2027-11")!;
  const dra = async () => (await mine(`/api/due/steps?kind=ZUS&date=${z.date}`)).body.steps[0].file;
  expect(await dra()).toBeUndefined();
  mkdirSync(join(yearEnd.config, "dra"));
  writeFileSync(join(yearEnd.config, "dra", "2027-11.xml"), "<KEDU/>");
  expect(await dra()).toEqual({ label: "Pobierz plik DRA", folder: "dra", file: "2027-11.xml" });
  expect(await get("/api/due/steps?kind=ZUS&date=2020-01-01")).toEqual({ status: 404, body: { error: "Nie ma już takiej pozycji. Odśwież listę." } });
});

test("POST /api/due/mailed says what happens next", async () => {
  expect((await serve()("/api/due/mailed", { method: "POST" })).body.said).toContain("Aplikacja sama zauważy");
});
