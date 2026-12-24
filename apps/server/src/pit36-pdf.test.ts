import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { gr } from "@ksiegowosc/domain";
import { fakeTools, PAGE } from "./fake-druk";
import { pit36PdfName, pit36PdfRoute } from "./pit36-pdf";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up books: one invoice of 10,000 zł a month from February 2026, no costs; a PIT-11.
const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
const books = { sales: ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map(sale), buys: [] };
const settings: any = { taxOffice: "0202", taxOfficeName: "US", firmStart: "2026-02-01", sickness: false, cut: {}, pit11From: {},
  jobs: { 2026: [{ payer: "Z", pay: "1000.00", costs: "200.00", socialZus: "0", advance: "0", free: "5000.00" }, { payer: "Y", pay: "0", costs: "0", socialZus: "0", advance: "0" }] } };
const account = { firm: { tax_id: "5250000000", ownerFirst: "Jan", ownerLast: "Nowak" } };

function app(o: { today?: string; tools?: ReturnType<typeof fakeTools>; get?: any; pages?: (f: string) => number | null; s?: any; check?: boolean; contract?: any; books?: any } = {}) {
  const root = mkdtempSync(join(tmpdir(), "pit36pdf-")), documents = join(root, "docs"), druki = join(root, "druki");
  mkdirSync(documents);
  const tools = o.tools ?? fakeTools(), pit11: string[] = [];
  const h = new Hono();
  pit36PdfRoute(h, { load: async () => ({ books: o.books ?? books, settings: o.s ?? settings, account }), today: () => (o.today ?? "2026-12-05") as any,
    documents, druki, tools, pit11: () => pit11.push("synced"), pages: o.pages, contract: () => o.contract,
    ...(o.check ? { checkFile: join(druki, "check.json"), getPage: async () => ({ ok: true, status: 200, text: async () => PAGE }) } : {}),
    get: o.get ?? (async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.7").buffer as ArrayBuffer })) });
  const post = (q = "") => h.request(`/api/pit36/pdf${q}`, { method: "POST" });
  return { post, documents, druki, tools, pit11 };
}

test("the PIT-36 with its PIT/B as one PDF in Dokumenty firmy, the file as /api/files lists it, and what to know", async () => {
  const a = app({ pages: () => 12 });
  const r = await a.post();
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  const j: any = await r.json();
  expect(j.file).toMatchObject({ folder: "firma", label: "Dokumenty firmy", name: "PIT-36-2026-podglad.pdf", pages: 12 });
  expect(j.file.size).toBeGreaterThan(0);
  expect(j.file.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(j.notes[0]).toStartWith("Na formularzu PIT-36(32) i PIT/B(22) (za 2025)");
  expect(a.pit11).toEqual(["synced"]);
  expect(existsSync(join(a.druki, "PIT-36(32).pdf")) && existsSync(join(a.druki, "PIT-B(22).pdf"))).toBe(true);
  // Two forms filled (bbox, print, stamp each), then joined into the file.
  expect(a.tools.calls.map((c) => c[0])).toEqual(["bbox", "pdf", "pdftk", "bbox", "pdf", "pdftk", "pdftk"]);
  expect(a.tools.calls[6]!.slice(-3)).toEqual(["cat", "output", join(a.documents, pit36PdfName(2026))]);
  expect(readFileSync(join(a.documents, "PIT-36-2026-podglad.pdf"), "utf8")).toStartWith("%PDF");
});

test("the year asked for; no form for it, no books for it, or a form that fails: an error", async () => {
  const a = app({ today: "2027-01-05" });
  const r = await a.post("?year=2026");
  expect(r.status).toBe(200);
  expect(((await r.json()) as any).file.pages).toBeNull(); // the real pdfinfo on a file that is no PDF
  expect(await (await a.post("?year=2024")).json()).toEqual({ error: "Brak druku PIT-36 za 2024: formularz jest dla lat 2025, 2026." });
  const early = await app({ s: { ...settings, firmStart: "2027-06-01" } }).post("?year=2025");
  expect(early.status).toBe(400);
  expect(((await early.json()) as any).error).toStartWith("PIT-36 za 2025 jeszcze się nie da: ");
  const down = await app({ get: async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) }) }).post();
  expect(down.status).toBe(502);
  expect(await down.json()).toEqual({ error: "Nie udało się wypełnić druku: podatki.gov.pl gave 503 for the form PIT-36(32).pdf" });
  // No jobs for the year: no free pay.
  expect((await app({ s: { ...settings, jobs: {} } }).post()).status).toBe(200);
});

test("a file already there is written over", async () => {
  const a = app();
  writeFileSync(join(a.documents, pit36PdfName(2026)), "old");
  await a.post();
  expect(readFileSync(join(a.documents, pit36PdfName(2026)), "utf8")).not.toBe("old");
});

test("with the check of podatki.gov.pl: a newer PIT-36 for the year is told", async () => {
  const j: any = await (await app({ check: true }).post()).json();
  expect(j.notes[0]).toStartWith("MF wydało już PIT-36(33) za 2026 (sprawdzone na podatki.gov.pl 2026-12-05)");
});

test("with the contract: December's revenue is its rate, and the notes say so", async () => {
  const contract = { client: "C", rates: [{ from: "2026-09", net: "12000", source: "contract" }] };
  const j: any = await (await app({ contract }).post()).json();
  expect(j.notes[1]).toContain("(grudzień: przychód 12 000,00 zł z umowy (contract), koszty tak jak listopad)");
});

test("once nothing is missing it is PIT-36-YYYY.pdf, the one to file, and the preview's file goes", async () => {
  const full = { sales: [...books.sales, sale("2026-12")], buys: [] };
  const a = app({ today: "2027-02-20", books: full });
  writeFileSync(join(a.documents, pit36PdfName(2026)), "old preview");
  const j: any = await (await a.post()).json();
  expect(j.file.name).toBe("PIT-36-2026.pdf");
  expect(existsSync(join(a.documents, "PIT-36-2026.pdf"))).toBe(true);
  expect(existsSync(join(a.documents, pit36PdfName(2026)))).toBe(false);
});
