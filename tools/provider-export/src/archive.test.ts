import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveAll, kpirCsv, kpirHtml, manualChecklist, months, pdfTargets, sha256List, sweepDownloads } from "./archive";
import { ProviderClient, type FetchFn } from "./client";

const book = { id: 7, period: "2026-10-01", period_name: "październik 2026", company: { name: "Firma", taxid: "x", full_address: "Kraków" },
  transfered: { income_summary: 100000, expense_sum: 25000 },
  lines: [{ ordinal: 10, date: "2026-10-01", number: "1/10", client_name: "A; B", client_address: "ul. X", description: "Usługi", expense_others: 25000, expense_sum: 25000 }] };

test("KPiR month as CSV: comma decimals, quoted cells, carried sums", () => {
  const csv = kpirCsv(book).split("\n");
  expect(csv[0]).toStartWith("Lp.;Data;Nr dowodu");
  expect(csv[1]).toBe('10;2026-10-01;1/10;"A; B";ul. X;Usługi;;;;;;;250,00;250,00;');
  expect(csv[2]).toContain("Z przeniesienia;;;1000,00;;;;;250,00;");
});

test("KPiR HTML escapes and names the month", () => {
  const h = kpirHtml({ ...book, company: { name: "<b>" } });
  expect(h).toContain("październik 2026");
  expect(h).toContain("&lt;b&gt;");
});

test("never a PDF of a draft: the first PDF would issue it", () => {
  expect(pdfTargets([{ uuid: "a", status: "draft" }, { uuid: "b", status: "sent", number: "1" }, { uuid: "c", status: "paid" }, { status: "paid" }]))
    .toEqual([{ uuid: "b", number: "1" }, { uuid: "c", number: "c" }]);
});

test("months run from the firm start and stop at today", () => {
  expect(months("2026-06-08", "2026-08-15")).toEqual([
    { from: "2026-06-01", to: "2026-06-30" }, { from: "2026-07-01", to: "2026-07-31" }, { from: "2026-08-01", to: "2026-08-15" }]);
  expect(months("2025-12-10", "2026-01-31").map((m) => m.from)).toEqual(["2025-12-01", "2026-01-01"]);
});

test("manual checklist: each sent JPK wants two files naming its month", () => {
  const saf = [{ period: "2026-10-01", status: "printed" }, { period: "2026-09-01", status: "paid" }, { period: "2026-11-01", status: "draft" }];
  const c = manualChecklist(saf, ["JPK_V7M_2026-10.xml", "UPO_10.2026.pdf", "upo-2026_09.pdf"]);
  expect(c.map((x) => [x.item.slice(0, 15), x.done])).toEqual([["JPK_V7M 2026-10", true], ["JPK_V7M 2026-09", false], ["Dokumenty: each", false]]);
});

test("sweep moves new finished downloads only, and never overwrites", () => {
  const d = mkdtempSync(join(tmpdir(), "arch-")), dl = join(d, "dl"), man = join(d, "man");
  mkdirSync(dl), mkdirSync(man);
  writeFileSync(join(dl, "old.pdf"), "x");
  const before = new Set(readdirSync(dl));
  writeFileSync(join(dl, "upo.pdf"), "1"), writeFileSync(join(dl, "big.zip.crdownload"), "2"), writeFileSync(join(man, "upo.pdf"), "0");
  expect(sweepDownloads(dl, before, man)).toEqual(["upo-1.pdf"]);
  expect(readdirSync(dl).sort()).toEqual(["big.zip.crdownload", "old.pdf"]);
  expect(sha256List(man)).toContain("  upo-1.pdf");
});

test("archive: everything the API gives, a failed step noted, KSeF stops at the rate limit, a SHA-256 list", async () => {
  const out = mkdtempSync(join(tmpdir(), "arch-all-"));
  const seen: string[] = [];
  const list = (entities: unknown[]) => () => Response.json({ entities });
  const routes: Record<string, (q: URLSearchParams) => Response> = {
    "/account/details.json": () => Response.json({}),
    "/books.json": list([{ id: 1, period: "2026-10-01" }, { id: 2, period: "2026-11-01" }]),
    "/books/1.json": () => Response.json(book),
    "/documents/costs.json": list([{ uuid: "c1", number: "F/1", issue_date: "2026-10-05" }, { uuid: "c2", number: "F/2", issue_date: "2026-10-06" },
      { uuid: "c3", number: "F/3", issue_date: "2026-10-07" }]),
    "/documents/costs/c1.json": () => Response.json({ attachments: [{ file_name: "scan 1.pdf", download_url: "https://files.example/1" }, { download_url: "https://files.example/2" }] }),
    "/documents/costs/c2.json": () => Response.json({ attachments: [{ file_name: "x.pdf", download_url: "http://files.example/3" }] }),
    "/documents/costs/c3.json": () => Response.json({ attachments: [{ file_name: "y.pdf", download_url: "https://files.example/gone" }] }),
    "/invoices.json": list([{ uuid: "i1", number: "1/10/2026", status: "sent" }, { uuid: "i2", status: "draft" }]),
    "/invoices/i1.json": () => Response.json({ uuid: "i1", number: "1/10/2026", status: "sent" }),
    "/invoices/i2.json": () => Response.json({ uuid: "i2", status: "draft" }),
    "/invoices/i1/pdf.json": () => new Response("%PDF-i1"),
    "/corrective_invoices.json": list([{ uuid: "k1", number: "K/1", status: "paid" }]),
    "/corrective_invoices/k1/pdf.json": () => new Response("%PDF-k1"),
    "/ksef2/import/costs.json": (q) => list(q.get("q[invoice_date_gteq]") === "2026-10-01" ? [{ ksef_number: "KS-1" }, { ksef_number: null }] : [])(),
    "/ksef2/import/KS-1.json": () => new Response("<Faktura/>"),
    "/ksef2/import/incomes.json": () => new Response("rate limit exceeded", { status: 429 }),
    "/saf_v7_files.json": list([{ id: 5, period: "2026-10-01", status: "sent" }, { id: 6, period: "2026-11-01", status: "draft" }]),
    "/saf_v7_files/5.json": () => Response.json({ id: 5 }),
    "/income_taxes.json": list([{ id: 7 }]),
    "/income_taxes/7.json": () => Response.json({ id: 7 }),
  };
  const api: FetchFn = async (url) => {
    const u = new URL(url), path = u.pathname.replace(/^\/v3/, "");
    seen.push(path);
    return routes[path]?.(u.searchParams) ?? (path.endsWith("s.json") ? list([])() : new Response("no", { status: 500 }));
  };
  const links: FetchFn = async (url) => (url.endsWith("gone") ? new Response("", { status: 404 }) : new Response(`scan ${url.at(-1)}`));
  const pdfs: string[] = [], log: string[] = [];
  const c = new ProviderClient({ apiKey: "k", fetch: api, sleep: async () => {}, log: () => {} });
  try {
    const problems = await archiveAll(c, out, { today: "2026-11-15", firmStart: "2026-10-01", fetch: links, pdf: (_h, f) => void pdfs.push(f) }, (m) => log.push(m));
    expect(problems.map((p) => p.split(":")[0])).toEqual(["KPiR 2026-11-01", "cost F/2", "cost F/3", "KSeF incomes 2026-10-01"]);
    expect(problems[1]).toBe("cost F/2: not https");
    expect(problems[2]).toBe("cost F/3: HTTP 404");
    expect(problems[3]).toContain("rate limit");
    expect(seen.filter((p) => p === "/ksef2/import/incomes.json")).toHaveLength(4); // 429 retried, then no more months
    expect(readdirSync(join(out, "kpir")).sort()).toEqual(["kpir-2026-10.csv", "kpir-2026-10.html", "kpir-2026-10.json"]);
    expect(pdfs).toEqual([join(out, "kpir", "kpir-2026-10.pdf")]);
    expect(readdirSync(join(out, "costs", "2026-10-05_F_1")).sort()).toEqual(["cost.json", "scan", "scan_1.pdf"]);
    expect(readFileSync(join(out, "pdf", "invoices", "1_10_2026.pdf"), "utf8")).toBe("%PDF-i1");
    expect(readdirSync(join(out, "pdf", "corrective_invoices"))).toEqual(["K_1.pdf"]);
    expect(readdirSync(join(out, "ksef", "costs")).sort()).toEqual(["KS-1.json", "KS-1.xml"]);
    expect(readdirSync(join(out, "details", "saf_v7_files"))).toEqual(["2026-10-01.json"]);
    expect(readdirSync(join(out, "details", "income_taxes"))).toEqual(["7.json"]);
    expect(existsSync(join(out, "bank_accounts.json"))).toBe(true);
    expect(readFileSync(join(out, "SHA256SUMS"), "utf8")).toContain("  snapshot/account.json");
    expect(log).toEqual(expect.arrayContaining(["! KPiR 2026-11-01", "KPiR: 2 months", "costs: 3, scans: 2", "KSeF costs: 1 XML", "KSeF incomes: 0 XML"]));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
