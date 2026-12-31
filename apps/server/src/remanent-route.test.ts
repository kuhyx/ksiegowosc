import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { type RemanentSignDeps, remanentSignRoute } from "./remanent-route";

const PADES = Buffer.from("%PDF-1.7 /ByteRange [0 42 46 0] /Contents <ab>").toString("base64");

function app(today: string, more: Partial<RemanentSignDeps> = {}) {
  const documents = join(mkdtempSync(join(tmpdir(), "rem-")), "docs"), printed: string[] = [];
  const h = new Hono();
  remanentSignRoute(h, {
    load: async () => ({ snapshot: "s", books: { sales: [], buys: [] }, settings: {} as any,
      account: { firm: { company_name: "Jan & Co", first_name: "Jan", last_name: "Nowak", tax_id: "525-000-00-00" } } }),
    today: () => today as any, documents, pdf: (html) => void printed.push(html), ...more,
  });
  const signed = (body: unknown) => h.request("/api/year-end/remanent/signed",
    { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { signed, documents, printed };
}

test("signed: a PDF signed in mObywatel (PAdES) from 31 December becomes the signed spis; else a plain error", async () => {
  const early = app("2026-12-30");
  expect(await (await early.signed({ pdf: PADES })).json()).toEqual({ error: "Spis na 31.12.2026 podpiszesz od 31 grudnia." });
  const a = app("2026-12-31");
  expect(await (await a.signed({ pdf: Buffer.from("%PDF-1.7 plain").toString("base64") })).json())
    .toEqual({ error: "Ten plik nie ma całego podpisu elektronicznego: wybierz PDF z mObywatela, z „_podpisany” na końcu nazwy." });
  for (const bad of [{}, "not json"]) expect((await a.signed(bad)).status).toBe(400);
  expect(await (await a.signed({ pdf: "A".repeat(6_700_000) })).json()).toEqual({ error: "Plik ma ponad 5 MB." });
  expect(await (await a.signed({ pdf: PADES })).json()).toEqual({ said: "Podpisany w mObywatelu: spis-z-natury-2026-12-31-podpisany.pdf w Dokumentach firmy." });
  expect(readFileSync(join(a.documents, "spis-z-natury-2026-12-31-podpisany.pdf"), "utf8")).toContain("/ByteRange");
  expect(a.printed).toEqual([]);
  // In January the spis is still the one of the year before.
  const jan = app("2027-01-04");
  expect((await jan.signed({ pdf: PADES })).status).toBe(200);
  expect(existsSync(join(jan.documents, "spis-z-natury-2026-12-31-podpisany.pdf"))).toBe(true);
});

test("signed in mObywatel, on the phone alone: it goes to the accountant at once, or the answer says why", async () => {
  const config = mkdtempSync(join(tmpdir(), "rem-conf-")), sent: string[] = [];
  writeFileSync(join(config, "accountant.json"), JSON.stringify({ email: "k@example.com" }));
  const a = app("2026-12-31", { config, send: async (m) => void sent.push(m.attach!.name) });
  expect(await (await a.signed({ pdf: PADES })).json()).toEqual({ said: "Podpisany w mObywatelu: spis-z-natury-2026-12-31-podpisany.pdf w Dokumentach firmy. "
    + "Spis z natury 2026 podpisany i wysłany do k@example.com." });
  expect(sent).toEqual(["spis-z-natury-2026-12-31-podpisany.pdf"]);
  const off = mkdtempSync(join(tmpdir(), "rem-conf-"));
  writeFileSync(join(off, "accountant.json"), JSON.stringify({ email: "k@example.com" }));
  const b = app("2026-12-31", { config: off, send: async () => { throw new Error("Gmail nie przyjął (logowanie): 535."); } });
  expect(await (await b.signed({ pdf: PADES })).json()).toEqual({ said: "Podpisany w mObywatelu: spis-z-natury-2026-12-31-podpisany.pdf w Dokumentach firmy. "
    + "Nie wysłany do biura: Gmail nie przyjął (logowanie): 535. „Wyślij” w tym kroku spróbuje jeszcze raz." });
});
