// The KSeF numbers of our cost invoices, which the provider's list leaves out: since 2027-01-01 a transfer for a KSeF
// invoice between two VAT payers must carry it (art. 108g of the VAT act). Read from the real KSeF with the read key,
// nothing sent; kept in the snapshot as ksef-costs.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { liveCosts, tokenFacts } from "@ksiegowosc/xml/ksef-live";

export interface CostNumber { nip: string; number: string; ksef: string }
export const COST_NUMBERS = "ksef-costs.json";
const STEP = 89 * 86400e3; // KSeF takes less than 100 days a query

/** Writes the numbers of each cost KSeF holds since [firmStart]; no key or no answer writes none and says so. */
export async function saveCostNumbers(dir: string, token: string | null, firmStart: () => string, now: Date, log: (m: string) => void, list: typeof liveCosts = liveCosts): Promise<void> {
  const nip = token && tokenFacts(token)?.nip;
  if (!token || !nip) return log("KSeF cost numbers: skipped (no read key)");
  try {
    const rows: CostNumber[] = [];
    for (let at = Date.parse(firmStart()); at < now.getTime(); at += STEP) {
      const to = new Date(Math.min(at + STEP, now.getTime())).toISOString();
      for (const m of await list(nip, token, new Date(at).toISOString(), to)) rows.push({ nip: m.seller.nip, number: m.invoiceNumber, ksef: m.ksefNumber });
    }
    writeFileSync(join(dir, COST_NUMBERS), JSON.stringify(rows, null, 1), { mode: 0o600 });
    log(`KSeF cost numbers: ${rows.length}`);
  } catch (e) {
    log(`KSeF cost numbers: skipped (${(e as Error).message.slice(0, 120)})`);
  }
}

/** Cost number -> KSeF number, for the [costs] whose seller's NIP agrees too. */
export function costNumbers(dir: string, costs: { number: string; vendorTaxNo?: string | null }[]): Record<string, string> {
  const f = join(dir, COST_NUMBERS);
  const rows: CostNumber[] = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : [];
  return Object.fromEntries(costs.flatMap((c) => {
    const nip = String(c.vendorTaxNo ?? "").replace(/\D/g, ""), r = rows.find((x) => x.number === c.number && x.nip === nip);
    return r ? [[c.number, r.ksef]] : [];
  }));
}
