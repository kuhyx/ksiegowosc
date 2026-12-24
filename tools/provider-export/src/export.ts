// Snapshot of the provider account, read-only, into a private local folder (never the repo).
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderClient } from "./client";
import { apiPath, type MADE_UP_PATHS, PROVIDER } from "./provider";

/** Lists we copy, file name → the path's name in provider.ts. All are plain GET lists. */
export const LISTS: Record<string, keyof typeof MADE_UP_PATHS> = {
  clients: "clients",
  invoices: "invoices",
  corrections: "corrections",
  costs: "costs",
  pit_rows: "pit", // PIT advances
  vat_rows: "vat",
  zus_rows: "zus",
  jpk_files: "jpk", // JPK_V7M
  books: "books", // KPiR months
};

interface InvoiceLike {
  uuid?: string;
  number?: string;
  status?: string;
  ksef_number?: string | null;
}

/**
 * Invoices whose KSeF XML we may fetch: only ones that are already in KSeF.
 * Fetching the XML or PDF of an unsent invoice could make a provider issue it, so drafts
 * are never touched. PDFs are never fetched here.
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

  writePrivate(join(outDir, "account.json"), JSON.stringify(await c.getJson(apiPath("account")), null, 1));
  const lists: Record<string, unknown[]> = {};
  for (const [name, path] of Object.entries(LISTS)) {
    try {
      lists[name] = await c.list(apiPath(path));
      writePrivate(join(outDir, `${name}.json`), JSON.stringify(lists[name], null, 1));
      log(`${name}: ${lists[name].length}`);
    } catch (e) {
      log(`${name}: skipped (${(e as Error).message.slice(0, 120)})`);
    }
  }

  // The list may omit ksef_number; read each invoice on its own to be sure.
  const full: InvoiceLike[] = [];
  for (const i of (lists.invoices ?? []) as InvoiceLike[]) {
    if (i.uuid) full.push(await c.getJson<InvoiceLike>(apiPath("invoice", { id: i.uuid })));
  }
  writePrivate(join(outDir, "invoices-full.json"), JSON.stringify(full, null, 1));
  const targets = xmlTargets(full);
  for (const t of targets) {
    const xml = await c.getBytes(apiPath("invoiceXml", { id: t.uuid }));
    writePrivate(join(outDir, "ksef-xml", `${safeName(t.number)}.xml`), xml);
  }
  log(`KSeF XML: ${targets.length} of ${full.length} invoices (only those already in KSeF)`);
}

/**
 * Which read scopes does the key have (one cheap GET each, provider.json "probes")? Only GETs are sent.
 * Write scopes cannot be tested without trying a write, which this tool never does: check in the
 * provider's API settings that no write scope is ticked.
 */
export async function scopeCheck(c: ProviderClient): Promise<{ scope: string; ok: boolean; needed: boolean }[]> {
  const out = [];
  for (const p of PROVIDER.probes) {
    const res = await c.get(apiPath(p.path), p.paged ? { offset: 0, limit: 10 } : {});
    out.push({ scope: p.scope, ok: res.ok, needed: p.needed });
  }
  return out;
}
