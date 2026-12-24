import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { gr } from "@ksiegowosc/domain";
import { guessGroups, pit36Of, pit36Route, pit36Year, zl } from "./pit36-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up books: one invoice of 10,000 zł a month from February 2026, no costs.
const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
const books = { sales: ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map(sale), buys: [] };
const settings: any = { taxOffice: "0202", firmStart: "2026-02-01", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const data = (s: any = settings, b: any = books) => ({ snapshot: "/x/2026-12-05T08-00-00", books: b, settings: s });
const rows = (f: ReturnType<typeof pit36Of>, title: string) =>
  Object.fromEntries(f.sections.find((s) => s.title === title)!.rows.map((r) => [r.label, r.value]));

test("zl writes Polish sums", () => {
  expect(zl(gr(360_000))).toBe("3 600,00 zł");
  expect(zl(gr(-1_234_567_89))).toBe("−1 234 567,89 zł");
  expect(zl(5)).toBe("0,05 zł");
});

test("pit36Year: this year in December, else the last one", () => {
  expect(pit36Year("2026-12-05" as any)).toBe(2026);
  expect(pit36Year("2027-01-05" as any)).toBe(2026);
});

describe("pit36Of", () => {
  test("a refund: the firm's sums, the sum up, December guessed, a source that says it is a preview", () => {
    const f = pit36Of(data(), 2026, "2026-12-05" as any);
    expect(rows(f, "Wynik PIT-36 za 2026")).toEqual({
      "Zwrot z urzędu skarbowego": "3 600,00 zł", "Termin złożenia": "do 30 kwietnia 2027 (e-Urząd Skarbowy lub Twój e-PIT)",
    });
    const firm = rows(f, "Firma (KPiR)");
    expect(firm.Przychód).toBe("110 000,00 zł");
    expect(firm.Koszty).toBe("0,00 zł");
    const sum = rows(f, "Rozliczenie");
    expect(sum["Podstawa opodatkowania (zaokrąglona)"]).toBe("108 317,00 zł");
    expect(sum["Podatek: 12% do 120 000 zł, 32% ponad, minus 3 600 zł"]).toBe("9 398,00 zł");
    expect(sum["Do zwrotu"]).toBe("3 600,00 zł");
    expect(sum["Składka zdrowotna"]).toContain("nie zmniejsza");
    expect(f.warnings).toEqual(["Jeszcze bez ksiąg: grudzień 2026, przyjęty tak jak listopad. Kwoty zmienią się, gdy pojawią się faktury."]);
    expect(rows(f, "Miesiące")).toEqual({ Zamknięte: "luty – listopad 2026", Przyjęte: "grudzień: tak jak listopad" });
    expect(f.source).toBe("księgi z biura (kopia 2026-12-05T08-00-00) i tax.json; to podgląd, nic nie jest wysyłane");
    const less = f.sections.find((x) => x.title === "Jak zapłacić mniej")!.rows[0]!;
    expect(less.label).toStartWith("Pełny limit IKZE (");
    expect(less.label).toEndWith(") wpłacony do 31 grudnia 2026");
    expect(less.value).toStartWith("podatek mniejszy o ");
    // You said no IKZE ("0"), or the year is over: no hint.
    const titles = (f: ReturnType<typeof pit36Of>) => f.sections.map((s) => s.title);
    expect(titles(pit36Of(data({ ...settings, ikze: { 2026: "0" } }), 2026, "2026-12-05" as any))).not.toContain("Jak zapłacić mniej");
    expect(titles(pit36Of(data(), 2026, "2027-01-05" as any))).not.toContain("Jak zapłacić mniej");
  });

  test("more months guessed, a PIT-11 still to come", () => {
    const f = pit36Of(data({ ...settings, pit11From: { 2026: "the other payer" } }), 2026, "2026-10-03" as any);
    // October is running and has its invoice: from the books; November and December are guessed.
    expect(f.warnings[0]).toBe("Jeszcze bez ksiąg: listopad, grudzień 2026, przyjęte tak jak wrzesień. Kwoty zmienią się, gdy pojawią się faktury.");
    const m = rows(f, "Miesiące");
    expect(m["W toku: październik 2026"]).toStartWith("z ksiąg, jak są dziś (faktura już jest). Zamknie się 31 października:");
    expect(m.Przyjęte).toBe("listopad, grudzień: tak jak wrzesień");
    expect(f.warnings[1]).toStartWith("Brak jeszcze PIT-11 za 2026 od drugiego płatnika");
  });

  test("the contract's rate for a month with no invoice: December at 12 000 zł, the costs as November", () => {
    const contract = { client: "Client Ltd", rates: [{ from: "2026-02", net: "10000", source: "contract" }, { from: "2026-09", net: "12000", source: "contract" }] };
    const f = pit36Of(data(), 2026, "2026-12-05" as any, contract);
    expect(f.warnings).toEqual(["Jeszcze bez ksiąg 2026: grudzień: przychód 12 000,00 zł z umowy (contract), koszty tak jak listopad. "
      + "Kwoty zmienią się, gdy pojawią się faktury."]);
    expect(rows(f, "Miesiące").Przyjęte).toBe("grudzień: przychód 12 000,00 zł z umowy (contract), koszty tak jak listopad");
    expect(rows(f, "Firma (KPiR)").Przychód).toBe("112 000,00 zł");
    // A contract that starts later: the months before it repeat the last closed one; same months read as one group.
    const later = pit36Of(data(), 2026, "2026-08-03" as any, { client: "C", rates: [{ from: "2026-10", net: "12000", source: "contract" }] });
    expect(rows(later, "Miesiące").Przyjęte).toBe("wrzesień: tak jak lipiec; październik, listopad, grudzień: przychód 12 000,00 zł z umowy (contract), koszty tak jak lipiec");
    expect(guessGroups({ closedTo: "2026-09", guesses: [{ period: "2026-11", income: gr(1) }, { period: "2026-12", income: gr(1) }] }))
      .toEqual(["listopad, grudzień: tak jak wrzesień"]);
  });

  test("December running with its invoice: nothing guessed; one closed month", () => {
    const b = { sales: [...books.sales, sale("2026-12")], buys: [] };
    const f = pit36Of(data(settings, b), 2026, "2026-12-05" as any);
    expect(f.warnings).toEqual([]);
    expect(Object.keys(rows(f, "Miesiące"))).toEqual(["Zamknięte", "W toku: grudzień 2026"]);
    expect(rows(f, "Firma (KPiR)").Przychód).toBe("110 000,00 zł");
    const one = pit36Of(data({ ...settings, firmStart: "2026-11-01" }), 2026, "2026-12-01" as any);
    expect(rows(one, "Miesiące").Zamknięte).toBe("listopad 2026");
  });

  test("a PIT-11 in: its own section, and the rest to pay; the IKZE paid", () => {
    const s = { ...settings, pit11From: { 2026: "X" }, jobs: { 2026: [{ payer: "Payer sp. z o.o.", pay: "100000.00", costs: "20000.00", socialZus: "0", advance: "0" }] }, ikze: { 2026: "1000.00" } };
    const f = pit36Of(data(s), 2026, "2027-01-05" as any);
    expect(f.warnings).toEqual([]); // the books are closed, the PIT-11 is in
    expect(rows(f, "PIT-11: Payer sp. z o.o.")).toEqual({
      Przychód: "100 000,00 zł", "Koszty uzyskania": "20 000,00 zł", "Składki społeczne ZUS": "0,00 zł", "Zaliczka pobrana": "0,00 zł",
    });
    const res = rows(f, "Wynik PIT-36 za 2026");
    expect(Object.keys(res)[0]).toBe("Do dopłaty do 30 kwietnia 2027");
    expect(rows(f, "Rozliczenie")["Minus wpłaty na IKZE"]).toBe("1 000,00 zł");
    expect(rows(f, "Rozliczenie")["Do dopłaty"]).toBe(res["Do dopłaty do 30 kwietnia 2027"]);
  });

  test("nothing earned: nothing to pay or get back", () => {
    const f = pit36Of(data(settings, { sales: [], buys: [] }), 2026, "2027-01-05" as any);
    expect(rows(f, "Wynik PIT-36 za 2026").Wynik).toBe("0,00 zł: nic do dopłaty ani zwrotu");
  });

  test("no closed month yet, another form, a bad tax.json: a warning, no sums", () => {
    expect(pit36Of(data(), 2026, "2026-02-10" as any)).toMatchObject({ sections: [], warnings: ["Brak jeszcze zamkniętego miesiąca 2026."] });
    expect(pit36Of(data({ ...settings, form: { 2026: "ryczalt12" } }), 2026, "2027-01-05" as any).warnings[0])
      .toBe("W 2026 nie jesteś na skali (ryczalt12): PIT-36 Cię nie dotyczy.");
    expect(pit36Of(data({ ...settings, ikze: { 2026: "999999.00" } }), 2026, "2027-01-05" as any).warnings[0]).toContain("above the cap");
  });
});

test("GET /api/pit36: the default year, a year you pick, a bad year, never cached", async () => {
  const app = new Hono();
  let today = "2026-12-05";
  let read = 0;
  let contract: any;
  pit36Route(app, { load: async () => data(), today: () => today as any, pit11: () => void read++, contract: () => contract });
  const r = await app.request("/api/pit36");
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(read).toBe(1); // a new PIT-11 file is read before the preview
  expect(((await r.json()) as any).sections[0].title).toBe("Wynik PIT-36 za 2026");
  today = "2027-02-01";
  expect(((await (await app.request("/api/pit36")).json()) as any).sections[0].title).toBe("Wynik PIT-36 za 2026");
  expect(((await (await app.request("/api/pit36?year=2025")).json()) as any).warnings[0]).toBe("Brak jeszcze zamkniętego miesiąca 2025.");
  contract = { client: "C", rates: [{ from: "2026-09", net: "12000", source: "contract" }] };
  today = "2026-12-05";
  expect(((await (await app.request("/api/pit36")).json()) as any).warnings[0]).toContain("z umowy (contract)");
  expect((await app.request("/api/pit36?year=abc")).status).toBe(400);
  expect((await app.request("/api/pit36?year=1999")).status).toBe(400);
});
