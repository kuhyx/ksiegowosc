import { expect, test } from "bun:test";
import { Hono } from "hono";
import { fakeIo } from "../../../tools/bank/src/fake-io";
import { bankSwitchOf, bankSwitchRoute, nrbSpaced } from "./bank-switch-route";
import { SHOTS } from "./guide-pictures";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made up: a checksum-valid NIP and an mBank account number (switch.test.ts); 9999 is no bank we know.
const NIP = "1234563218", MB = "73114020040000300201350000", XX = "47999900000000000000000000";
const COMPANY = ".config/ksiegowosc/company.json";
const wl = (v: string) => (async () => Response.json({ result: { accountAssigned: v } })) as never;
const post = (value?: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value }) });

test("nrbSpaced groups the 26 digits as banks print them", () => {
  expect(nrbSpaced(MB)).toBe("73 1140 2004 0000 3002 0135 0000");
});

test("bankSwitchOf: nothing yet, every later step waits for the number", () => {
  const s = bankSwitchOf({}, "");
  expect(s.intro).toBe("Przenosiny pieniędzy firmy na Twoje konto w mBanku: zrobione 0 z 5. Aplikacja sprawdza każdy krok sama.");
  expect(s.steps.map((x) => x.state)).toEqual(["todo", "todo", "todo", "todo", "todo", "info"]);
  expect(s.steps[0]!.action).toMatchObject({ label: "Wpisz numer nowego konta", path: "/api/bank-switch" });
  expect(s.steps[1]!.lines[0]).toBe("Najpierw krok 1: konto i jego numer.");
  expect(s.steps[2]!.action).toBeUndefined();
  expect(s.steps[3]!.title).toBe("Aplikacja czyta nowy bank");
  expect(s.steps[4]!.lines.at(-2)).toBe("Ten krok odhacza się sam, gdy najnowsza faktura pokaże nowe konto.");
  expect(s.steps[0]!.guide!.pages[0]!.title).toBe("Opłaty");
  expect(s.steps[1]!.guide!.pages.map((p) => p.title)).toContain("Rachunek firmowy");
});

test("bankSwitchOf: before ryczałt the account waits for it, from 1 January; once open, no day", () => {
  const wait = bankSwitchOf({}, "", { ryczaltFrom: "2027-01-01" as any }).steps[0]!;
  expect([wait.from, wait.lines[0]]).toEqual(["2027-01-01", "Załóż je, gdy firma jest już na ryczałcie (od 1 stycznia 2027, po oświadczeniu w CEIDG): "
    + "wniosek pyta o formę opodatkowania i księgi, więc potem nic nie zmieniasz."]);
  expect(bankSwitchOf({ account: MB, bankName: "mBank S.A." }, "", { ryczaltFrom: "2027-01-01" as any }).steps[0]!.from).toBeUndefined();
  expect(bankSwitchOf({}, "").steps[0]!.from).toBeUndefined();
});

test("bankSwitchOf: the account known, the list down; then all done", () => {
  const half = bankSwitchOf({ account: MB, bankName: "mBank S.A.", lastInvoice: { number: "1/11/2026", named: false } }, "Hello");
  expect(half.steps[0]!.lines).toEqual(["Twoje konto: 73 1140 2004 0000 3002 0135 0000 (mBank S.A.)."]);
  expect(half.steps[0]!.action!.label).toBe("Zmień numer konta");
  expect(half.steps[1]!.lines.at(-1)).toBe("Wykaz nie odpowiedział teraz: spróbuj za chwilę.");
  expect(half.steps[2]!.copies).toEqual([{ label: "Wiadomość do klienta (po angielsku)", value: "Hello" }]);
  expect(half.steps[2]!.action!.path).toBe("/api/bank-switch/told");
  expect(half.steps[3]!.copies![0]!.value).toBe("ksiegowosc bank unlink mBank && ksiegowosc bank link");
  expect(half.steps[4]!.lines).toContain("Najnowsza faktura (1/11/2026) podaje jeszcze stare konto.");
  const all = bankSwitchOf({ account: MB, bankName: "mBank S.A.", onWhiteList: true, clientTold: "2026-12-20", linked: true,
    lastInvoice: { number: "1/12/2026", named: true } }, "Hello");
  expect(all.steps.map((x) => x.state)).toEqual(["done", "done", "done", "done", "done", "info"]);
  expect(all.steps[0]!.guide).toBeUndefined();
  expect(all.steps[1]!.guide).toBeUndefined();
  for (const x of all.steps) expect(x.guide).toBeUndefined();
  expect(all.intro).toStartWith("Gotowe: faktury podają nowe konto.");
  expect(all.steps[1]!.lines.at(-1)).toBe("Biała lista już pokazuje to konto.");
  expect(all.steps[2]!.lines).toEqual(["Wysłane (2026-12-20). Kolejne faktury podają nowe konto."]);
  expect(all.steps[3]!.lines).toEqual(["Połączone: saldo i wpłaty przychodzą z nowego konta."]);
  expect(all.steps[4]!.lines.at(-1)).toBe("Najnowsza faktura (1/12/2026) podaje już nowe konto.");
});

test("the route: no deps, no route; the number checked and kept, the note ready; told", async () => {
  const none = new Hono();
  bankSwitchRoute(none, undefined);
  expect((await none.request("/api/bank-switch")).status).toBe(404);
  const x = fakeIo({ fetch: wl("TAK") });
  x.put(COMPANY, { name: "Firma", nip: NIP });
  const h = new Hono();
  bankSwitchRoute(h, { io: () => x.io, load: async () => ({ settings: { firmStart: "2026-06-02" } }) });
  const r = await h.request("/api/bank-switch");
  expect(r.headers.get("cache-control")).toBe("no-store");
  const first: any = await r.json();
  expect(first.steps[0].state).toBe("todo");
  expect(first.steps[0].guide.pages[0].title).toBe("Promocja do 31 marca 2027");
  expect(first.steps[0].guide.pages[2].copies).toEqual([{ label: "NIP", value: NIP }]);
  expect(first.steps[1].guide.pages[3].copies[0].value).toBe("09-12-2026");
  const nobooks = new Hono();
  bankSwitchRoute(nobooks, { io: () => x.io, load: async () => { throw new Error("no books"); } });
  expect(((await (await nobooks.request("/api/bank-switch")).json()) as any).steps[0].guide.pages[0].title).toBe("Opłaty");
  const facts = new Hono();
  bankSwitchRoute(facts, { io: () => x.io, contract: () => ({ client: "ACME Inc.", rates: [{ net: "9000" }, { net: "12000" }] }),
    load: async () => ({ settings: { firmStart: "2026-06-02", form: { "2026": "ryczalt12" as const } }, account: [{ company_data: { regon: "123456785", phone_number: "600100200" },
      current_subscription: { name: "Plan X", expired_on: "2027-01-10" } }],
      books: { sales: [{ issueDate: "2026-11-30", buyer: { country: "US" } }, { issueDate: "2026-07-31", buyer: { country: "DE" } }] } }) });
  const all: any = await (await facts.request("/api/bank-switch")).json(), firm = all.steps[0].guide.pages;
  expect(all.steps[4].guide.pages.find((p: any) => p.title === "Twoje konto").mock.parts)
    .toContainEqual({ kind: "card", label: "Plan X", value: "Plan opłacony do: 2027-01-10" });
  expect(firm[3].copies[1]).toEqual({ label: "REGON", value: "123456785" });
  expect(firm[2].copies[0]).toEqual({ label: "Numer telefonu komórkowego", value: "600-100-200" });
  expect(firm[3].lines[1]).toContain("„Ryczałt ewidencjonowany” (na ryczałcie prowadzisz ewidencję przychodów");
  expect(firm[4].lines[1]).toContain("„10 001 - 30 000 PLN”");
  expect(firm[4].lines[3]).toContain("i „Stany Zjednoczone”: stamtąd płaci klient (ACME Inc.).");
  expect(firm[4].mock.parts.filter((p: any) => p.label === "Kraj przelewów").map((p: any) => p.value)).toEqual(["Polska", "Stany Zjednoczone"]);
  expect(await (await h.request("/api/bank-switch", post("12"))).json()).toEqual({ error: "Numer konta ma 26 cyfr (bez PL albo z PL na początku)." });
  expect(await (await h.request("/api/bank-switch", { method: "POST", body: "x" })).json()).toMatchObject({ error: expect.any(String) });
  expect(await (await h.request("/api/bank-switch", post(MB.replace("73", "74")))).json()).toEqual({ error: "Ten numer nie przechodzi kontroli IBAN: literówka?" });
  expect(await (await h.request("/api/bank-switch", post(XX))).json()).toEqual({ error: "Nie znam banku o tym numerze: to konto w mBanku?" });
  expect(await (await h.request("/api/bank-switch", post(`PL ${MB}`))).json()).toEqual({ said: "Numer zapisany. Wiadomość do klienta jest gotowa w kroku 3." });
  expect(x.get(COMPANY)).toMatchObject({ bankAccount: MB, bankName: "mBank S.A." });
  const j: any = await (await h.request("/api/bank-switch")).json();
  expect(j.steps.map((s: any) => s.state)).toEqual(["done", "done", "todo", "todo", "todo", "info"]);
  expect(j.steps[2].copies[0].value).toContain("IBAN: PL73 1140");
  expect(await (await h.request("/api/bank-switch/told", { method: "POST" })).json()).toEqual({ said: "Zapisane: klient zna nowe konto." });
  expect(x.get(COMPANY).clientToldNewAccount).toBe("2026-12-09");
  x.done();
});

test("bankSwitchOf: every step still to do has its guide; the photos are ones the server can take", () => {
  const none = bankSwitchOf({}, "");
  for (const x of none.steps.slice(0, 5)) expect(x.guide?.pages.length).toBeGreaterThan(2);
  expect(none.steps[2]!.guide!.pages[1]!.mock!.parts[2]!.label).toBe("IBAN: nowe konto z kroku 1");
  const half = bankSwitchOf({ account: MB, bankName: "mBank S.A." }, "Hello");
  expect(half.steps[2]!.guide!.pages[1]!.mock!.parts[2]!.label).toBe(`IBAN: PL${MB}`);
  expect(half.steps[3]!.guide!.pages[0]!.copies).toEqual([{ label: "Polecenie", value: "ksiegowosc bank unlink mBank && ksiegowosc bank link" }]);
  const shots = half.steps.flatMap((x) => x.guide?.pages ?? []).flatMap((p) => (p.shot ? [p.shot] : []));
  const phone = half.steps[4]!.guide!.pages.filter((p) => p.mock?.look === "provider");
  expect(phone.map((p) => p.mock!.screen)).toEqual(["Biuro", "", "Ustawienia", "Konta bankowe", "Dane konta"]);
  expect(phone.map((p) => p.mock!.parts.find((x) => x.mark)!.label))
    .toEqual(["Twoje konto", "Ustawienia", "Numer konta na fakturze", "Dodaj nowe konto", "Ustaw jako konto domyślne"]);
  expect(phone[0]!.mock!.parts.map((x) => x.kind)).toEqual(["avatar", ...Array(4).fill("tile"), ...Array(5).fill("tab")]);
  expect(phone[0]!.mock!.parts.filter((x) => x.on).map((x) => x.label)).toEqual(["Start"]);
  expect(phone[1]!.mock!.parts.slice(0, 2)).toEqual([{ kind: "card", label: "Twój plan w biurze" }, { kind: "button", label: "Opłać plan" }]);
  expect(phone[2]!.mock!.parts.filter((x) => x.value)).toEqual([]);
  expect(phone[2]!.lines[0]).toBe("W części Faktury dotknij „Numer konta na fakturze”.");
  expect(phone[4]!.mock!.parts.find((x) => x.mark)).toMatchObject({ kind: "toggle" });
  expect(phone[4]!.copies![0]!.value).toBe(half.steps[4]!.copies![0]!.value);
  expect(none.steps[4]!.guide!.pages.find((p) => p.title === "Dane konta")!.copies).toBeUndefined();
  expect(phone[3]!.mock!.parts.at(-1)).toMatchObject({ label: "Provider usługi bankowe od UniCredit", value: "obecne konto z faktur" });
  const newest = { number: "1/11/2026", named: false, account: "35291000220000123456789012", bank: "Bank X", term: 14, method: "transfer" };
  const named = bankSwitchOf({ account: MB, lastInvoice: newest }, "",
    { name: "Jan Kowalski", address: "Prosta 1/2, 00-001 Warszawa", plan: { name: "Plan X", until: "2027-01-10" } });
  const way = named.steps[4]!.guide!.pages.filter((p) => p.mock?.look === "provider").map((p) => p.mock!);
  expect(way[3]!.parts.at(-1)).toMatchObject({ label: "Bank X", value: "PL35 2910 0022 0000 1234 5678 9012" });
  expect(way[1]!.parts.slice(0, 4)).toEqual([{ kind: "title", label: "Jan Kowalski" }, { kind: "text", label: "Prosta 1/2" },
    { kind: "text", label: "00-001 Warszawa" }, { kind: "card", label: "Plan X", value: "Plan opłacony do: 2027-01-10" }]);
  expect(way[2]!.parts.filter((x) => x.value).map((x) => x.value)).toEqual(["14 dni", "****9012", "Przelew"]);
  const cash = bankSwitchOf({ account: MB, lastInvoice: { ...newest, method: "barter" } }, "").steps[4]!.guide!.pages;
  expect(cash.find((p) => p.title === "Ustawienia")!.mock!.parts.find((x) => x.label === "Domyślny sposób zapłaty")!.value).toBe("barter");
  expect(cash.find((p) => p.title === "Ustawienia")!.lines[0]).toContain("(obok końcówka obecnego konta: ****9012)");
  expect(cash.find((p) => p.title === "Twoje konto")!.lines[0]).toBe("Na górze firma i jej adres, pod nimi plan biura.");
  expect(named.steps[4]!.guide!.pages.find((p) => p.title === "Twoje konto")!.lines[0]).toBe("Na górze Twoja firma i adres, pod nimi plan biura.");
  expect(shots).toContain("provider-bank-add");
  expect(shots).toContain("provider-bank-default");
  for (const n of shots) expect(Object.hasOwn(SHOTS, n)).toBe(true);
});
