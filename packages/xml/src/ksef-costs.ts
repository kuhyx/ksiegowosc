// Cost invoices from KSeF: the invoices where we are the buyer (Podmiot2, "Subject2"). Steps follow
// ksef-docs pobieranie-faktur/pobieranie-faktur.md: POST /invoices/query/metadata, then
// GET /invoices/ksef/{ksefNumber} for each. TEST host only until the cutover (ksef-gate.ts holds the lock).
import type { Purchase } from "@ksiegowosc/domain";
import { type Fa3Facts, grosze, purchaseFromFa3 } from "./fa3-read";
import { sha256b64 } from "./ksef-crypto";
import type { KsefTestClient } from "./ksef-gate";

export interface InvoiceQueryFilters {
  subjectType: "Subject1" | "Subject2" | "Subject3" | "SubjectAuthorized";
  dateRange: { dateType: "Issue" | "Invoicing" | "PermanentStorage"; from: string; to?: string };
}
export interface InvoiceMetadata {
  ksefNumber: string; invoiceNumber: string; issueDate: string; invoicingDate: string; permanentStorageDate: string;
  seller: { nip: string; name?: string }; buyer: { identifier: { type: string; value?: string }; name?: string };
  netAmount: number; vatAmount: number; grossAmount: number; currency: string; invoiceType: string;
  formCode: { systemCode: string; schemaVersion: string; value: string }; invoiceHash: string;
}
export interface MetadataPage { hasMore: boolean; isTruncated: boolean; permanentStorageHwmDate?: string; invoices: InvoiceMetadata[] }

/** KSeF takes at most 100 days per query (api-changelog.md); we ask for less. */
export const MAX_DAYS = 90;

/** Metadata of every invoice where we are the buyer, stored in KSeF between from and to (ISO date-times).
 *  Pages per the documented scheme: next page while hasMore; on isTruncated restart from the last date. */
export const listCostInvoices = (c: KsefTestClient, token: string, from: string, to: string) => listInvoices(c, token, from, to, "Subject2");

/** The same for any side: Subject1 lists the invoices where we are the seller. */
export async function listInvoices(c: KsefTestClient, token: string, from: string, to: string, subjectType: InvoiceQueryFilters["subjectType"]): Promise<InvoiceMetadata[]> {
  if (Date.parse(to) - Date.parse(from) > MAX_DAYS * 86400e3) throw new Error(`ask for at most ${MAX_DAYS} days at a time`);
  const seen = new Map<string, InvoiceMetadata>();
  let start = from;
  for (let offset = 0, guard = 0; guard < 1000; guard++) {
    const page = await c.queryMetadata(token, {
      subjectType, dateRange: { dateType: "PermanentStorage", from: start, to },
    }, offset);
    for (const m of page.invoices) seen.set(m.ksefNumber, m);
    if (!page.hasMore) return [...seen.values()];
    if (page.isTruncated) {
      const last = page.invoices.at(-1)?.permanentStorageDate;
      if (!last || last === start) throw new Error("KSeF truncated the list but the date did not move");
      start = last; offset = 0;
    } else offset++;
  }
  throw new Error("too many pages");
}

export interface CostResult { meta: InvoiceMetadata; xml: string; purchase?: Purchase; facts?: Fa3Facts; problem?: string }

/** The sums and names in the XML must match what KSeF lists for it. */
function crossCheck(m: InvoiceMetadata, f: Fa3Facts): string[] {
  const bad: string[] = [];
  if (f.number !== m.invoiceNumber) bad.push(`number ${f.number} vs ${m.invoiceNumber}`);
  if (f.sellerNip !== m.seller.nip) bad.push("seller NIP differs");
  if (f.issueDate !== m.issueDate) bad.push(`issue date ${f.issueDate} vs ${m.issueDate}`);
  const g = (x: number) => grosze(x.toFixed(2));
  if (f.net !== g(m.netAmount) || f.vat !== g(m.vatAmount) || f.gross !== g(m.grossAmount))
    bad.push(`sums ${f.net}/${f.vat}/${f.gross} gr vs ${m.netAmount}/${m.vatAmount}/${m.grossAmount}`);
  return bad;
}

/** Downloads each invoice, checks its SHA-256 against KSeF's list, reads it into a Purchase.
 *  An invoice we cannot book safely gets a `problem` instead of a purchase: a person books it by hand. */
export async function fetchCosts(c: KsefTestClient, token: string, ourNip: string, metas: InvoiceMetadata[]): Promise<CostResult[]> {
  const out: CostResult[] = [];
  for (const meta of metas) {
    const bytes = await c.getInvoice(token, meta.ksefNumber);
    if (sha256b64(bytes) !== meta.invoiceHash) throw new Error(`${meta.ksefNumber}: the file's SHA-256 is not the one KSeF lists`);
    const xml = new TextDecoder().decode(bytes);
    try {
      const { purchase, facts } = purchaseFromFa3(xml, meta.ksefNumber, ourNip);
      const bad = crossCheck(meta, facts);
      out.push(bad.length ? { meta, xml, facts, problem: `the XML and KSeF's list differ: ${bad.join("; ")}` } : { meta, xml, purchase, facts });
    } catch (e) {
      out.push({ meta, xml, problem: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
