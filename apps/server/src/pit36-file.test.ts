import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { gr } from "@ksiegowosc/domain";
import { pit36DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import { fakeTools } from "./fake-druk";
import { FILED, PARTS, pit36FiledRoute, pit36Parts, pit36Step, pit36Stepper, readFiled } from "./pit36-file";
import { microAccount, pit36Missing, pit36PdfName, sendGuide } from "./pit36-guide";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up books: 10,000 zł a month from February 2026, no costs; a PIT-11 for January from another payer.
const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
const books = { sales: ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map(sale), buys: [] };
const job = { payer: "Firma Płatnik", pay: "20000.00", costs: "4000.00", socialZus: "2742.00", advance: "1200.00" };
const settings = (o: any = {}): any => ({ taxOffice: "0202", taxOfficeName: "Urząd Skarbowy w Bolesławcu", firmStart: "2026-02-01",
  sickness: false, cut: {}, pit11From: { 2026: "Firma Płatnik" }, jobs: { 2026: [job] }, ...o });
const account = { firm: { tax_id: "5250000000" }, taxSetup: { taxAccount: "56101000712222777000000500" } };
const dry = (today = "2027-02-20", s = settings()) => pit36DryRun(books, s, 2026, today);

test("the PIT-36 waits for a closed December and the PIT-11, then is ready", () => {
  expect(pit36Missing(dry("2026-12-13"), settings(), "2026-12-13")).toEqual(["zamknięty grudzień 2026 (od 21 stycznia 2027)"]);
  expect(pit36Missing(dry("2027-01-10"), settings(), "2027-01-10")).toEqual(["zamknięty grudzień 2026 (od 21 stycznia 2027)"]);
  const noJob = settings({ jobs: {} });
  expect(pit36Missing(dry("2027-02-01", noJob), noJob, "2027-02-01")).toEqual(["PIT-11 od Firma Płatnik (płatnik wysyła go do końca lutego 2027)"]);
  expect(pit36Missing(dry(), settings(), "2027-02-20")).toEqual([]);
  const none = settings({ pit11From: {}, jobs: {} });
  expect(pit36Missing(dry("2027-01-21", none), none, "2027-01-21")).toEqual([]);
  expect(pit36PdfName(2026)).toBe("PIT-36-2026-podglad.pdf");
  expect(pit36PdfName(2026, true)).toBe("PIT-36-2026.pdf");
});

test("waiting: what it waits for and today's result; ready: the key, e-Urząd and the guide; sent: the day", () => {
  const s = settings({ jobs: {} }), wait = pit36Step({ year: 2026, today: "2027-02-01", dry: dry("2027-02-01", s), settings: s });
  expect(wait).toMatchObject({ title: "PIT-36 za 2026", state: "todo", due: "2027-04-30", open: { path: "/api/pit36" } });
  expect(wait.lines[0]).toBe("Wypełni się sam, gdy będzie: PIT-11 od Firma Płatnik (płatnik wysyła go do końca lutego 2027).");
  expect(wait.lines[2]).toMatch(/^Na dziś: (dopłata|zwrot) .* zł\. To się jeszcze zmieni\.$/);
  expect(wait.action).toBeUndefined();
  const ready = pit36Step({ year: 2026, today: "2027-02-01", dry: dry("2027-02-01"), settings: settings(), account, pdf: "PIT-36-2026.pdf" });
  expect(ready.action).toEqual({ label: "Wysłałem PIT-36", path: "/api/pit36/filed/2026" });
  expect(ready.lines[1]).toBe("Wypełniony z ksiąg (2026-02 do 2026-12) i z PIT-11 (Firma Płatnik).");
  expect(ready.lines[2]).toContain("który działa od 15 lutego");
  expect(ready.lines[3]).toBe("Na drukach MF: Dokumenty firmy > PIT-36-2026.pdf.");
  const none = settings({ pit11From: {}, jobs: {} });
  const later = pit36Step({ year: 2026, today: "2027-02-20", dry: dry("2027-02-20", none), settings: none });
  expect(later.lines.slice(1)).toEqual(["Wypełniony z ksiąg (2026-02 do 2026-12).",
    "Wyślij go w Twoim e-PIT (e-Urząd Skarbowy): Krok po kroku ma każdą kwotę do skopiowania."]);
  const sent = pit36Step({ year: 2026, today: "2027-03-02", dry: dry(), settings: settings(), filed: "2027-03-01" });
  expect(sent).toMatchObject({ state: "done", lines: ["PIT-36 za 2026 wysłany 1 marca 2027."] });
  expect(sent.guide).toBeUndefined();
});

test("the guide: each sum to type in Twój e-PIT, the payment or the refund, and paper", () => {
  const d = dry(), g = sendGuide(d, { pdf: "PIT-36-2026.pdf", office: "US Bolesławiec", account });
  const page = (t: string) => g.pages.find((p) => p.title === t)!;
  expect(g.pages[0]!.shot).toBe("eus-start");
  expect(page("PIT-11: sprawdź, co wpisał urząd").copies![0]).toEqual({ label: "Firma Płatnik: przychód", value: "20 000,00 zł" });
  expect(page("Działalność gospodarcza").copies!.slice(0, 2)).toEqual([{ label: "Przychód z działalności", value: "110 000,00 zł" },
    { label: "Koszty uzyskania przychodu", value: "0,00 zł" }]);
  expect(page("Zaliczki z firmy").copies![0]!.label).toBe("Zaliczka należna: luty");
  const relief = "Z firmy 0 zł: przez ulgę na start nie płaciłeś składek społecznych.";
  expect(page("Odliczenia").lines).not.toContain(relief);
  expect(sendGuide({ ...d, firm: { ...d.firm, socialZus: gr(0) } }, {}).pages.find((p) => p.title === "Odliczenia")!.lines).toContain(relief);
  expect(page("Odliczenia").copies!.map((c) => c.label)).toEqual(["Składki społeczne z firmy", "Składki społeczne z PIT-11", "Składki społeczne razem (odliczenie)"]);
  const r = d.result, last = page("Sprawdź wynik").copies!.at(-1)!;
  expect(last.label).toBe(r.balance < 0 ? "Nadpłata (zwrot)" : "Do zapłaty");
  expect(page("Bez e-Urzędu: na papierze").lines[0]).toBe("PIT-36 z PIT/B na drukach MF jest gotowy: Dokumenty firmy > PIT-36-2026.pdf.");
  // A sum to pay goes to the micro account; a refund needs the personal account; even, nothing.
  const pay = sendGuide({ ...d, result: { ...r, balance: gr(50_000) } }, { account });
  expect(pay.pages.find((p) => p.title === "Zapłać")!.copies).toEqual([{ label: "Kwota", value: "500,00 zł" },
    { label: "Mikrorachunek podatkowy", value: "56 1010 0071 2222 7770 0000 0500" }, { label: "Symbol formularza", value: "PIT36" }, { label: "Okres", value: "26R" }]);
  expect(sendGuide({ ...d, result: { ...r, balance: gr(50_000) } }, {}).pages.find((p) => p.title === "Zapłać")!.copies!.length).toBe(3);
  expect(sendGuide({ ...d, result: { ...r, balance: gr(-1000) } }, {}).pages.find((p) => p.title === "Zwrot")!.lines[0]).toContain("10,00 zł");
  expect(sendGuide({ ...d, result: { ...r, balance: gr(0) } }, {}).pages.find((p) => p.title === "Nic do zapłaty")).toBeDefined();
  // No PIT-11, IKZE and social ZUS paid, no PDF yet, no office.
  const other = sendGuide({ ...d, jobs: [], firm: { ...d.firm, socialZus: gr(5000) }, result: { ...r, ikze: gr(100_000), socialZus: gr(5000) } }, {});
  expect(other.pages.find((p) => p.title === "Odliczenia")!.copies!.length).toBe(3);
  expect(other.pages.some((p) => p.title.startsWith("PIT-11"))).toBe(false);
  expect(other.pages.find((p) => p.title === "Odliczenia")!.lines).toContain("IKZE: wpisz wpłatę; e-PIT sam doda załącznik PIT/O.");
  expect(other.pages.at(-1)!.lines.slice(0, 2)).toEqual(["PIT-36 na drukach MF: „Zobacz PIT-36 (podgląd)” > PDF.",
    "Wydrukuj, podpisz i zanieś albo wyślij poleconym do swojego urzędu skarbowego do 30 kwietnia 2027 (liczy się data nadania)."]);
  expect(microAccount([{ taxSetup: {} }])).toBe("");
});

test("the stepper: none off the scale; ready, it fills the PDF once per set of sums; a failed fill is tried again", async () => {
  const root = mkdtempSync(join(tmpdir(), "pit36file-")), documents = join(root, "docs"), config = join(root, "cfg");
  mkdirSync(documents);
  mkdirSync(config);
  let fail = true;
  const tools = fakeTools(), made: string[] = [];
  const pdf: any = { load: async () => ({ books, settings: settings(), account }), today: () => "2027-02-20", documents, druki: join(root, "druki"),
    tools, pages: () => 2, get: async () => {
      made.push("get");
      if (fail) throw new Error("offline");
      return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.7").buffer };
    } };
  const step = pit36Stepper({ config, documents, contract: () => undefined, pdf }), data = { books, settings: settings(), account };
  expect(step({ ...data, settings: settings({ form: { 2026: "ryczalt12" } }) }, 2026, "2027-02-20")).toBeNull();
  expect(step(data, 2026, "2027-02-20")!.lines[3]).toBeUndefined();
  await Bun.sleep(20);
  fail = false;
  step(data, 2026, "2027-02-20"); // the failed one again
  await Bun.sleep(50);
  expect(existsSync(join(documents, "PIT-36-2026.pdf"))).toBe(true);
  const n = made.length;
  expect(step(data, 2026, "2027-02-20")!.lines[3]).toBe("Na drukach MF: Dokumenty firmy > PIT-36-2026.pdf.");
  expect(made.length).toBe(n); // same sums: not again
  // A throwing fill is tried again too; waiting or sent: no fill.
  const boom = pit36Stepper({ config, documents, pdf: { ...pdf, load: async () => { throw new Error("x"); } } });
  boom(data, 2026, "2027-02-20");
  await Bun.sleep(20);
  pit36Stepper({ config, documents })(data, 2026, "2027-02-20");
  writeFileSync(join(config, FILED), JSON.stringify({ 2026: "2027-03-01" }));
  expect(step(data, 2026, "2027-03-02")!.state).toBe("done");
});

test("POST /api/pit36/filed/<year>: notes the day, and for the first year point 2 of the gate", async () => {
  const config = mkdtempSync(join(tmpdir(), "pit36filed-")), gate = join(config, "gate.json"), app = new Hono();
  writeFileSync(gate, JSON.stringify({ bank: "2027-01-02" }));
  pit36FiledRoute(app, { config, today: () => "2027-03-01", gate: { file: gate, firstYear: async () => 2026 } });
  const r = await app.request("/api/pit36/filed/2026", { method: "POST" });
  expect(await r.json()).toEqual({ said: "Zapisane: PIT-36 za 2026 wysłany 1 marca 2027." });
  expect(readFiled(config)).toEqual({ 2026: "2027-03-01" });
  expect(JSON.parse(readFileSync(gate, "utf8"))).toEqual({ bank: "2027-01-02", pit36: "2027-03-01" });
  await app.request("/api/pit36/filed/2027", { method: "POST" });
  expect(JSON.parse(readFileSync(gate, "utf8")).pit36).toBe("2027-03-01");
  expect(Object.keys(readFiled(config))).toEqual(["2026", "2027"]);
  expect((await app.request("/api/pit36/filed/abc", { method: "POST" })).status).toBe(400);
  // No gate.json yet; no gate at all.
  const c2 = mkdtempSync(join(tmpdir(), "pit36filed-")), a2 = new Hono(), g2 = join(c2, "gate.json");
  pit36FiledRoute(a2, { config: c2, today: () => "2027-03-01", gate: { file: g2, firstYear: async () => 2026 } });
  await a2.request("/api/pit36/filed/2026", { method: "POST" });
  expect(JSON.parse(readFileSync(g2, "utf8"))).toEqual({ pit36: "2027-03-01" });
  const a3 = new Hono();
  pit36FiledRoute(a3, { config: c2, today: () => "2027-03-02" });
  expect((await a3.request("/api/pit36/filed/2026", { method: "POST" })).status).toBe(200);
  expect(readFiled(join(c2, "none"))).toEqual({});
});

test("in three parts of a quarter of an hour: each has its pages and its own tick, sending is the last; sent, all are done", () => {
  const x = { year: 2026, today: "2027-02-20" as const, dry: dry(), settings: settings(), account }, whole = pit36Step(x), parts = pit36Parts(whole, 2026, {});
  expect(parts.map((s) => [s.title, s.state, s.minutes, s.action?.path])).toEqual([
    ["PIT-36 za 2026, część 1 z 3: początek i przychody", "todo", 15, "/api/pit36/part/2026/1"],
    ["PIT-36 za 2026, część 2 z 3: zaliczki i odliczenia", "todo", 15, "/api/pit36/part/2026/2"],
    ["PIT-36 za 2026, część 3 z 3: sprawdź i wyślij", "todo", 15, "/api/pit36/filed/2026"]]);
  for (const p of parts) expect([p.from, p.due]).toEqual(["2027-02-15", "2027-04-30"]);
  // Every page of the whole guide is in one part; the parts save the return and open it again.
  const own = parts.map((s) => s.guide!.pages.map((p) => p.title)), added = ["Zapisz na później", "Otwórz kopię roboczą"];
  expect(own.flat().filter((t) => !added.includes(t))).toEqual(whole.guide!.pages.map((p) => p.title));
  expect(own.map((t) => [t[0], t.at(-1)])).toEqual([["Zaloguj się do e-Urzędu Skarbowego", "Zapisz na później"],
    ["Otwórz kopię roboczą", "Zapisz na później"], ["Otwórz kopię roboczą", "Bez e-Urzędu: na papierze"]]);
  expect(parts[1]!.guide!.pages[1]!.title).toBe("Zaliczki z firmy");
  expect(pit36Parts(whole, 2026, { 1: "2027-02-21" }).map((s) => s.state)).toEqual(["done", "todo", "todo"]);
  expect(pit36Parts(whole, 2026, { 1: "2027-02-21" })[0]!.lines).toEqual(["Zrobione 21 lutego 2027."]);
  // Still waiting for the PIT-11: the parts are planned, with nothing to tick yet.
  const s = settings({ jobs: {} }), wait = pit36Parts(pit36Step({ year: 2026, today: "2027-02-01", dry: dry("2027-02-01", s), settings: s }), 2026, {});
  expect(wait.map((p) => [p.minutes, p.action, p.guide])).toEqual([1, 2, 3].map(() => [15, undefined, undefined]));
  for (const p of wait) expect(p.lines[1]).toStartWith("Wypełni się sam, gdy będzie: PIT-11");
  const sent = pit36Step({ ...x, filed: "2027-03-01" });
  expect(pit36Parts(sent, 2026, { 1: "2027-02-21" })).toEqual([sent]);
});

test("POST /api/pit36/part/<year>/<n>: notes the day of a part; the last one is the PIT-36 sent", async () => {
  const config = mkdtempSync(join(tmpdir(), "pit36part-")), app = new Hono(), post = (p: string) => app.request(`/api/pit36/part/${p}`, { method: "POST" });
  pit36FiledRoute(app, { config, today: () => "2027-02-21" });
  expect(await (await post("2026/1")).json()).toEqual({ said: "Zapisane: część 1 z 3 zrobiona." });
  await post("2026/2");
  expect(JSON.parse(readFileSync(join(config, PARTS), "utf8"))).toEqual({ 2026: { 1: "2027-02-21", 2: "2027-02-21" } });
  for (const bad of ["2026/3", "2026/x", "1999/1"]) expect((await post(bad)).status).toBe(400);
});
