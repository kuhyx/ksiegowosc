// Snapshot of the provider account, read-only, into a private local folder (never the repo).
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderClient } from "./client";

/** Lists we copy, file name → API path. All are plain GET lists. */
export const LISTS: Record<string, string> = {
  clients: "/clients.json",
  invoices: "/invoices.json",
  corrective_invoices: "/corrective_invoices.json",
  costs: "/documents/costs.json",
  income_taxes: "/income_taxes.json", // PIT-5 advances
  vat_taxes: "/vat_taxes.json",
  insurance_fees: "/insurance_fees.json", // ZUS
  saf_v7_files: "/saf_v7_files.json", // JPK_V7M
  books: "/books.json", // KPiR months
};

interface InvoiceLike {
  uuid?: string;
  number?: string;
  status?: string;
  ksef_number?: string | null;
}

/**
 * Invoices whose KSeF XML we may fetch: only ones that are already in KSeF.
 * Fetching the XML or PDF of an unsent invoice can make the provider issue it (the
 * endpoints take `allow_correction`), so drafts are never touched. PDFs are never fetched.
 */
export function xmlTargets(invoices: InvoiceLike[]): { uuid: string; number: string }[] {
  return invoices
    .filter((i) => i.uuid && i.ksef_number && i.status !== "draft")
    .map((i) => ({ uuid: i.uuid!, number: i.number ?? i.uuid! }));
}

const safeName = (s: string) => s.replace(/[^\w.-]+/g, "_");

function writePrivate(path: string, data: string | Uint8Array) {
  writeFileSync(path, data, { mode: 0o600 });
}

export async function exportAll(c: ProviderClient, outDir: string, log: (m: string) => void): Promise<void> {
  mkdirSync(join(outDir, "ksef-xml"), { recursive: true, mode: 0o700 });
  chmodSync(outDir, 0o700);

  writePrivate(join(outDir, "account.json"), JSON.stringify(await c.getJson("/account/details.json"), null, 1));
  const lists: Record<string, unknown[]> = {};
  for (const [name, path] of Object.entries(LISTS)) {
    try {
      lists[name] = await c.list(path);
      writePrivate(join(outDir, `${name}.json`), JSON.stringify(lists[name], null, 1));
      log(`${name}: ${lists[name].length}`);
    } catch (e) {
      log(`${name}: skipped (${(e as Error).message.slice(0, 120)})`);
    }
  }

  // The list may omit ksef_number; read each invoice on its own to be sure.
  const full: InvoiceLike[] = [];
  for (const i of (lists.invoices ?? []) as InvoiceLike[]) {
    if (i.uuid) full.push(await c.getJson<InvoiceLike>(`/invoices/${i.uuid}.json`));
  }
  writePrivate(join(outDir, "invoices-full.json"), JSON.stringify(full, null, 1));
  const targets = xmlTargets(full);
  for (const t of targets) {
    const xml = await c.getBytes(`/invoices/${t.uuid}/download_xml.json`);
    writePrivate(join(outDir, "ksef-xml", `${safeName(t.number)}.xml`), xml);
  }
  log(`KSeF XML: ${targets.length} of ${full.length} invoices (only those already in KSeF)`);
}

/** One cheap GET per read scope (the API docs on rights). */
export const READ_PROBES: { scope: string; path: string; needed: boolean }[] = [
  { scope: "api:invoices:read", path: "/invoices.json", needed: true },
  { scope: "api:costs:read", path: "/documents/costs.json", needed: true },
  { scope: "api:accounting:read", path: "/income_taxes.json", needed: true },
  { scope: "api:account:read", path: "/account/details.json", needed: true },
  { scope: "api:sensitive:bank_accounts:read", path: "/bank_accounts.json", needed: false },
];

/**
 * Which read scopes does the key have? Only GETs are sent. Write scopes cannot be
 * tested without trying a write, which this tool never does: the owner confirms
 * in the provider (Ustawienia → API) that no `:write` scope is ticked.
 */
export async function scopeCheck(c: ProviderClient): Promise<{ scope: string; ok: boolean; needed: boolean }[]> {
  const out = [];
  for (const p of READ_PROBES) {
    const res = await c.get(p.path, p.path === "/account/details.json" ? {} : { offset: 0, limit: 10 });
    out.push({ scope: p.scope, ok: res.ok, needed: p.needed });
  }
  return out;
}
