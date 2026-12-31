// The "Spis z natury" step: one way to sign, "Podpisz" (podpis zaufany on the PC), and GET
// /api/year-end taking in a spis signed on the PC (Downloads) and sending it at once.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { remanentStep } from "./remanent";
import { yearEndRoute } from "./year-end-route";
import type { Mail } from "./smtp";

/* eslint-disable @typescript-eslint/no-explicit-any */

test("before 31 December: the draft only, and the day you sign it in mObywatel; from 31 December: „Podpisz”", () => {
  const early = remanentStep(2026, "2026-12-05" as any, { remanent: true });
  expect([early.action, early.lines.at(-1)]).toEqual([undefined, "Szkic gotowy (spis-z-natury-2026-12-31.pdf); podpiszesz go od 31 grudnia w mObywatelu."]);
  expect(remanentStep(2026, "2026-12-05" as any, { remanent: false }).action!.label).toBe("Przygotuj");
  const toSign = remanentStep(2026, "2027-01-04" as any, { remanent: true });
  expect([toSign.state, toSign.lines.at(-1), toSign.action]).toEqual(["todo", "Gotowy do podpisu: spis-z-natury-2026-12-31.pdf. „PDF” go pokazuje; „Podpisz”, potem „mObywatel” zapisuje go w Pobranych na telefonie. Podpisany ma na końcu nazwy „_podpisany”: ten wyślij.",
    { label: "Podpisz", path: "/api/year-end/remanent/signed", esign: { folder: "firma", file: "spis-z-natury-2026-12-31.pdf",
      open: "mobywatel://", web: "https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNATURE" } }]);
  expect(toSign.lines.join(" ")).toMatch(/podpisem osobistym .*Nie kwalifikowanym/);
  expect(toSign.lines.join(" ")).not.toMatch(/palcem|myszą|Narysuj|Sprawdź/); // the PC's key, not on the phone
  expect(toSign.links).toBeUndefined(); // nothing to do in the office's own app
});

test("signed but not sent: „Wyślij”; done only once it went", () => {
  const unsent = remanentStep(2026, "2027-01-04" as any, { remanent: true, signed: true });
  expect([unsent.state, unsent.lines.slice(-2), unsent.action]).toEqual(["todo", ["Podpisany: Firma > spis-z-natury-2026-12-31-podpisany.pdf.",
    "Jeszcze nie wysłany do biura: „Wyślij” wyśle go teraz."], { label: "Wyślij", path: "/api/year-end/remanent/send" }]);
  const sent = remanentStep(2026, "2027-01-04" as any, { remanent: true, signed: true, sent: "2027-01-03" });
  expect([sent.state, sent.lines.at(-1), sent.action]).toEqual(["done", "Wysłany do biura 03.01.2027.", undefined]);
});

const account = { firm: { tax_id: "525-000-00-00", company_name: "Jan Kowalski Software", first_name: "Jan", last_name: "Kowalski" } };

function app(today: string, send: (m: Mail) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "ye-send-")), config = join(root, "conf"), documents = join(root, "docs"), downloads = join(root, "dl");
  mkdirSync(config);
  mkdirSync(downloads);
  writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: "k@example.com" }));
  const h = new Hono();
  yearEndRoute(h, { load: async () => ({ snapshot: "/x/s", books: { sales: [], buys: [] }, account, settings: { pit11From: {}, jobs: {} } as any }),
    today: () => today as any, config, manual: join(root, "manual"), documents, downloads, pdf: (_h, out) => writeFileSync(out, "%PDF-1.7 draft"), send });
  const get = async () => (await (await h.request("/api/year-end")).json()) as any;
  const signOnPc = () => writeFileSync(join(downloads, "spis-z-natury-2026-12-31 (1).pdf"), "%PDF-1.7 /ByteRange [0 42 46 0] /Contents <ab>");
  return { get, config, documents, signOnPc };
}

test("GET /api/year-end („Sprawdź” on the PC): the spis signed with podpis zaufany in Downloads goes to the office at once; why not, when it cannot", async () => {
  const sent: Mail[] = [];
  const a = app("2026-12-31", async (m) => void sent.push(m));
  expect([(await a.get()).steps[0].action.label, sent.length]).toEqual(["Podpisz", 0]);
  a.signOnPc();
  const j = await a.get();
  expect([j.steps[0].state, j.warnings, sent.map((m) => [m.to, m.attach!.name])])
    .toEqual(["done", [], [["k@example.com", "spis-z-natury-2026-12-31-podpisany.pdf"]]]);
  expect(JSON.parse(readFileSync(join(a.config, "accountant.json"), "utf8")).spis).toEqual({ 2026: "2026-12-31" });
  expect(readFileSync(join(a.documents, "spis-z-natury-2026-12-31.pdf"), "utf8")).toBe("%PDF-1.7 draft");
  const bad = app("2026-12-31", async () => { throw new Error("Gmail nie przyjął (logowanie): 535"); });
  bad.signOnPc();
  const b = await bad.get();
  expect([b.warnings, b.steps[0].action.label]).toEqual([["Spis z natury nie wysłany: Gmail nie przyjął (logowanie): 535"], "Wyślij"]);
  // Before 31 December nothing is taken in or sent.
  const early = app("2026-12-05", async (m) => void sent.push(m));
  early.signOnPc();
  expect([(await early.get()).steps[0].action, sent.length]).toEqual([undefined, 1]);
});
