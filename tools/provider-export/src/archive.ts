// Full archive of the provider account before leaving it (docs/legal/archiwizacja.md): everything the API gives,
// all GET. On top of the daily snapshot: the KPiR month by month (JSON, CSV, PDF), the scans of each cost, the PDF
// of each issued invoice, the KSeF XML of each sale and purchase, the details of each tax and ZUS row, and a
// SHA-256 list. What the API does not give (JPK XML, UPO, the document folder) is one guided step: `manual`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { FetchFn, ProviderClient } from "./client";
import { exportAll } from "./export";

type Rec = Record<string, unknown>;
const KPIR_SUMS = ["income_cargo_services", "income_others", "income_summary", "expense_cargo_material", "expense_incidental",
  "expense_salary", "expense_others", "expense_sum", "expense_research"] as const;
const KPIR_HEAD = ["Lp.", "Data", "Nr dowodu", "Kontrahent", "Adres", "Opis", "Sprzedaż", "Pozostałe przychody", "Razem przychód",
  "Zakup towarów", "Koszty uboczne", "Wynagrodzenia", "Pozostałe wydatki", "Razem wydatki", "B+R"];

const zl = (g: unknown) => (typeof g === "number" ? (g / 100).toFixed(2).replace(".", ",") : "");
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const csvCell = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const safeName = (s: string) => s.replace(/[^\w.-]+/g, "_");

function kpirRows(book: Rec): string[][] {
  const lines = (book.lines ?? []) as Rec[];
  return lines.map((l) => [txt(l.ordinal), txt(l.date), txt(l.number), txt(l.client_name), txt(l.client_address), txt(l.description),
    ...KPIR_SUMS.map((k) => zl(l[k]))]);
}

/** One KPiR month as CSV (semicolons, Polish decimal comma), with the sums carried from earlier months. */
export function kpirCsv(book: Rec): string {
  const carried = (book.transfered ?? {}) as Rec;
  const rows = [KPIR_HEAD, ...kpirRows(book), ["", "", "", "", "", "Z przeniesienia", ...KPIR_SUMS.map((k) => zl(carried[k]))]];
  return rows.map((r) => r.map(csvCell).join(";")).join("\n") + "\n";
}

/** One KPiR month as printable HTML (landscape). */
export function kpirHtml(book: Rec): string {
  const company = (book.company ?? {}) as Rec, carried = (book.transfered ?? {}) as Rec;
  const tr = (cells: string[], tag = "td") => `<tr>${cells.map((c) => `<${tag}>${esc(c)}</${tag}>`).join("")}</tr>`;
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>KPiR ${esc(txt(book.period_name))}</title><style>
@page{size:A4 landscape;margin:8mm}body{font:7.5pt sans-serif}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #999;padding:1mm}th{background:#eee}</style></head><body>
<h2>Podatkowa księga przychodów i rozchodów: ${esc(txt(book.period_name))}</h2>
<p>${esc(txt(company.name))}, NIP ${esc(txt(company.taxid))}, ${esc(txt(company.full_address))}<br>
Kopia z biura (API, GET /books/${esc(txt(book.id))}.json).</p>
<table>${tr(KPIR_HEAD, "th")}${kpirRows(book).map((r) => tr(r)).join("")}
${tr(["", "", "", "", "", "Z przeniesienia", ...KPIR_SUMS.map((k) => zl(carried[k]))])}</table></body></html>`;
}

/** Issued invoices whose PDF is safe to fetch: the first PDF download turns a draft into "printed", so never drafts. */
export const pdfTargets = (invoices: Rec[]) =>
  invoices.filter((i) => i.uuid && i.status && i.status !== "draft").map((i) => ({ uuid: String(i.uuid), number: txt(i.number ?? i.uuid) }));

/** Month ranges from the firm's start to `today` (KSeF refuses dates in the future), for the KSeF lists. */
export function months(from: string, today: string): { from: string; to: string }[] {
  const out = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); `${y}-${String(m).padStart(2, "0")}` <= today.slice(0, 7); m === 12 ? (y++, m = 1) : m++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate(), mm = String(m).padStart(2, "0");
    const to = `${y}-${mm}-${last}`;
    out.push({ from: `${y}-${mm}-01`, to: to > today ? today : to });
  }
  return out;
}

/** What the API can't give: one line per item, ticked when a file in the manual folder names its month. */
export function manualChecklist(safFiles: Rec[], manualFiles: string[]): { item: string; done: boolean }[] {
  const has = (period: string) => {
    const [y, m] = [period.slice(0, 4), period.slice(5, 7)];
    const keys = [`${y}-${m}`, `${y}_${m}`, `${y}${m}`, `${m}-${y}`, `${m}_${y}`, `${m}.${y}`];
    return manualFiles.filter((f) => keys.some((k) => f.includes(k)));
  };
  const items = safFiles.filter((s) => s.status && s.status !== "draft").map((s) => {
    const p = txt(s.period), hits = has(p);
    return { item: `JPK_V7M ${p.slice(0, 7)}: XML and UPO`, done: hits.length >= 2 };
  });
  items.push({ item: "Dokumenty: each file of the folder (Urzędowe, UPO, Startowe, Pozostałe)", done: manualFiles.length > items.length * 2 });
  return items;
}

export function sha256List(root: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== "SHA256SUMS") out.push(`${createHash("sha256").update(readFileSync(p)).digest("hex")}  ${relative(root, p)}`);
    }
  };
  walk(root);
  return out.join("\n") + "\n";
}

const put = (dir: string, name: string, data: string | Uint8Array) => {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, name), data, { mode: 0o600 });
};

/** A temporary file link from the API (5 minutes). GET, https only, no API key sent to that host. */
async function fetchLink(url: string, f: FetchFn): Promise<Uint8Array> {
  if (new URL(url).protocol !== "https:") throw new Error("not https");
  const r = await f(url, { method: "GET" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

export interface ArchiveDeps { pdf?: (html: string, out: string) => void; today: string; firmStart: string; fetch?: FetchFn }

export async function archiveAll(c: ProviderClient, out: string, d: ArchiveDeps, log: (m: string) => void): Promise<string[]> {
  const problems: string[] = [];
  const tryStep = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { problems.push(`${what}: ${(e as Error).message.slice(0, 160)}`); log(`! ${what}`); }
  };
  const snap = join(out, "snapshot");
  await exportAll(c, snap, log);
  const read = (n: string) => (existsSync(join(snap, `${n}.json`)) ? JSON.parse(readFileSync(join(snap, `${n}.json`), "utf8")) as Rec[] : []);

  for (const b of read("books")) {
    await tryStep(`KPiR ${b.period}`, async () => {
      const book = await c.getJson<Rec>(`/books/${b.id}.json`), name = `kpir-${txt(b.period).slice(0, 7)}`;
      put(join(out, "kpir"), `${name}.json`, JSON.stringify(book, null, 1));
      put(join(out, "kpir"), `${name}.csv`, kpirCsv(book));
      put(join(out, "kpir"), `${name}.html`, kpirHtml(book));
      d.pdf?.(kpirHtml(book), join(out, "kpir", `${name}.pdf`));
    });
  }
  log(`KPiR: ${read("books").length} months`);

  let scans = 0;
  for (const k of read("costs")) {
    await tryStep(`cost ${k.number}`, async () => {
      const cost = await c.getJson<Rec>(`/documents/costs/${k.uuid}.json`), dir = join(out, "costs", safeName(`${k.issue_date}_${k.number}`));
      put(dir, "cost.json", JSON.stringify(cost, null, 1));
      for (const a of (cost.attachments ?? []) as Rec[]) (put(dir, safeName(txt(a.file_name) || "scan"), await fetchLink(txt(a.download_url), d.fetch ?? fetch)), scans++);
    });
  }
  log(`costs: ${read("costs").length}, scans: ${scans}`);

  for (const [list, path] of [["invoices", "invoices"], ["corrective_invoices", "corrective_invoices"]] as const) {
    for (const t of pdfTargets(read(list))) {
      await tryStep(`PDF ${t.number}`, async () => put(join(out, "pdf", list), `${safeName(t.number)}.pdf`,
        await c.getBytes(`/${path}/${t.uuid}/pdf.json`, { document_type: "original" })));
    }
  }

  for (const kind of ["costs", "incomes"] as const) {
    let n = 0;
    for (const m of months(d.firmStart, d.today)) {
      if (problems.some((p) => p.includes("rate limit"))) break; // KSeF lists: a limit per hour, so stop asking
      await tryStep(`KSeF ${kind} ${m.from}`, async () => {
        const rows = await c.list<Rec>(`/ksef2/import/${kind}.json`, { "q[invoice_date_gteq]": m.from, "q[invoice_date_lteq]": m.to, order: "Asc" });
        for (const r of rows) {
          const num = txt(r.ksef_number ?? r.ksef_reference_number);
          if (!num) continue;
          put(join(out, "ksef", kind), `${safeName(num)}.xml`, await c.getBytes(`/ksef2/import/${encodeURIComponent(num)}.json`, { file_format: "xml" }));
          put(join(out, "ksef", kind), `${safeName(num)}.json`, JSON.stringify(r, null, 1)), n++;
        }
      });
    }
    log(`KSeF ${kind}: ${n} XML`);
  }

  for (const [list, path] of [["saf_v7_files", "saf_v7_files"], ["income_taxes", "income_taxes"], ["insurance_fees", "insurance_fees"], ["vat_taxes", "vat_taxes"]] as const) {
    for (const r of read(list).filter((x) => x.status !== "draft")) await tryStep(`${list} ${r.id}`, async () => put(join(out, "details", list), `${safeName(txt(r.period ?? r.id))}.json`, JSON.stringify(await c.getJson(`/${path}/${r.id}.json`), null, 1)));
  }
  for (const extra of ["unified_vat_taxes", "vat_eu_taxes", "bank_accounts"]) {
    await tryStep(extra, async () => put(out, `${extra}.json`, JSON.stringify(await c.list(`/${extra}.json`), null, 1)));
  }
  writeFileSync(join(out, "SHA256SUMS"), sha256List(out), { mode: 0o600 });
  return problems;
}

/** Move each finished download that appeared since `before` into the manual folder. Returns the moved names. */
export function sweepDownloads(downloads: string, before: Set<string>, manual: string): string[] {
  const moved: string[] = [];
  for (const n of readdirSync(downloads)) {
    if (before.has(n) || /\.(crdownload|part|tmp)$/.test(n) || statSync(join(downloads, n)).isDirectory()) continue;
    mkdirSync(manual, { recursive: true, mode: 0o700 });
    let target = n;
    for (let i = 1; existsSync(join(manual, target)); i++) target = n.replace(/(\.[^.]*)?$/, `-${i}$1`);
    renameSync(join(downloads, n), join(manual, target));
    before.add(n), moved.push(target);
  }
  return moved;
}
