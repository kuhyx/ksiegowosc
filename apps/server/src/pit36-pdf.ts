// POST /api/pit36/pdf?year=YYYY: the PIT-36 of the year as the books stand, on the MF's own print forms (PIT-36 and
// its PIT/B, pit36-form.ts), as one PDF in "Dokumenty firmy" (PIT-36-YYYY-podglad.pdf, written over each time; once
// nothing is missing, pit36-guide.ts pit36Missing, PIT-36-YYYY.pdf, which pit36-file.ts also makes by itself). The
// answer is that file as /api/files lists it (folder "firma"), so the app shows it page by page and saves it, plus
// what to know about it. The forms come from podatki.gov.pl once and stay in `druki`. Nothing is filed.
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import type { IsoDate, Purchase, Sale } from "@ksiegowosc/domain";
import { gr, parsePln } from "@ksiegowosc/domain";
import type { Contract } from "@ksiegowosc/provider-export/contract";
import { pit36DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type DrukTools, druk, fillDruk, joinPdfs } from "./druk";
import { drukCheck } from "./druk-check";
import { pdfPages } from "./files-route";
import { DRUKI_PAGE, FORMS, formNotes, personOf, pit36Fills } from "./pit36-form";
import { pit36Missing, pit36PdfName } from "./pit36-guide";
import { pit36Year } from "./pit36-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Pit36PdfDeps {
  load: () => Promise<{ books: { sales: Sale[]; buys: Purchase[] }; settings: Settings; account: any }>;
  today: () => IsoDate;
  /** Dokumenty firmy (the folder "firma" of /api/files). */
  documents: string;
  /** Where the MF's forms are kept. */
  druki: string;
  /** provider-manual: the CEIDG-1 with your home address. */
  manual?: string;
  tools: DrukTools;
  get?: Parameters<typeof druk>[3];
  pit11?: () => void;
  pages?: (pdf: string) => number | null;
  /** The contract with the client (contract.json): a month with no invoice yet takes its rate (pit36-dry.ts). */
  contract?: () => Contract | undefined;
  /** Where today's check for a newer print form waits (druk-check.ts); none: not asked. */
  checkFile?: string;
  /** Fetches podatki.gov.pl's list of print forms for that check. */
  getPage?: Parameters<typeof drukCheck>[3];
}

export { pit36PdfName };

export type Pit36Pdf = { file: { folder: string; label: string; name: string; size: number; date: string; pages: number | null }; notes: string[]; ready: boolean }
  | { error: string; status: 400 | 502 };

/** Fills the forms with the year as the books stand. Ready to file (pit36Missing: none), it is PIT-36-YYYY.pdf and the
 * preview's file goes; else PIT-36-YYYY-podglad.pdf. */
export async function makePit36Pdf(d: Pit36PdfDeps, year: number): Promise<Pit36Pdf> {
  const today = d.today(), set = FORMS[year];
  if (!set) return { error: `Brak druku PIT-36 za ${year}: formularz jest dla lat ${Object.keys(FORMS).join(", ")}.`, status: 400 };
  d.pit11?.();
  const data = await d.load();
  let dry: ReturnType<typeof pit36DryRun>;
  try {
    dry = pit36DryRun(data.books, data.settings, year, today, d.contract?.());
  } catch (e) {
    return { error: `PIT-36 za ${year} jeszcze się nie da: ${(e as Error).message}`, status: 400 };
  }
  const free = (data.settings.jobs[year] ?? []).reduce((t: number, j: any) => t + parsePln(String(j.free ?? "0")), 0);
  const person = personOf(data.account, data.settings, d.manual), fills = pit36Fills(dry, person, gr(free));
  const ready = pit36Missing(dry, data.settings, today).length === 0, name = pit36PdfName(year, ready);
  const tmp = mkdtempSync(join(tmpdir(), "pit36-")), out = join(d.documents, name);
  try {
    const [a, b] = [await druk(d.druki, set.pit36.name, set.pit36.url, d.get), await druk(d.druki, set.pitb.name, set.pitb.url, d.get)];
    fillDruk(d.tools, a, fills.pit36, join(tmp, "a.pdf"));
    fillDruk(d.tools, b, fills.pitb, join(tmp, "b.pdf"));
    joinPdfs(d.tools, [join(tmp, "a.pdf"), join(tmp, "b.pdf")], out);
  } catch (e) {
    return { error: `Nie udało się wypełnić druku: ${(e as Error).message}`, status: 502 };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (ready) rmSync(join(d.documents, pit36PdfName(year)), { force: true });
  const s = statSync(out);
  return {
    file: { folder: "firma", label: "Dokumenty firmy", name, size: s.size, date: s.mtime.toISOString().slice(0, 10), pages: (d.pages ?? pdfPages)(out) },
    notes: formNotes(year, set, dry, person, d.checkFile ? await drukCheck(d.checkFile, DRUKI_PAGE, today, d.getPage) : undefined),
    ready,
  };
}

export function pit36PdfRoute(app: Hono, d: Pit36PdfDeps): void {
  app.post("/api/pit36/pdf", async (c) => {
    c.header("Cache-Control", "no-store");
    const q = c.req.query("year"), year = q === undefined ? pit36Year(d.today()) : Number(q);
    const r = await makePit36Pdf(d, year);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ file: r.file, notes: r.notes });
  });
}
