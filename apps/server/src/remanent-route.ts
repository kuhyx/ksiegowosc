// POST /api/year-end/remanent/signed { pdf }: the spis z natury signed in mObywatel (a qualified signature) comes back
// from the phone (base64, at most 5 MB, like mObywatel's own limit); it must hold a PAdES signature, then it is kept as
// that same signed file, spis-z-natury-YYYY-12-31-podpisany.pdf in "Dokumenty firmy". A spis on 31 December is signed
// from that day on, not before. Session only. The signed spis then goes to the accountant at once from your Gmail
// (remanent-send.ts sendSigned), and the answer says so; if it cannot go, it says why, and "Wyślij do księgowej" in
// the step tries again. On the PC, the spis signed with podpis zaufany is picked up from Downloads (remanent-send.ts
// autoSend).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { hasPades, signedName } from "./remanent";
import { sendSigned } from "./remanent-send";
import { type YearEndDeps, yearEndYear } from "./year-end-route";

export type RemanentSignDeps = Pick<YearEndDeps, "load" | "today" | "documents" | "pdf"> & Partial<Pick<YearEndDeps, "config" | "send">>;

/** `said`, then the spis to the accountant when Gmail is set: sent, or why not (it is kept; the step's key tries again). */
async function andSend(x: RemanentSignDeps, year: number, said: string): Promise<string> {
  if (!x.send || !x.config) return said;
  try {
    return `${said} ${await sendSigned({ ...x, config: x.config }, year)}`;
  } catch (e) {
    return `${said} Nie wysłany do księgowej: ${(e as Error).message} „Wyślij do księgowej” w tym kroku spróbuje jeszcze raz.`;
  }
}

export function remanentSignRoute(app: Hono, x: RemanentSignDeps): void {
  app.post("/api/year-end/remanent/signed", async (c) => {
    const b64 = String(((await c.req.json().catch(() => ({}))) as { pdf?: unknown }).pdf ?? "");
    const pdf = Buffer.from(b64, "base64");
    if (b64.length > 5_000_000 * 4 / 3 + 4) return c.json({ error: "Plik ma ponad 5 MB." }, 400);
    if (!hasPades(pdf)) return c.json({ error: "Ten plik nie ma podpisu elektronicznego: wybierz PDF podpisany w mObywatelu." }, 400);
    const year = yearEndYear(x.today());
    if (x.today() < `${year}-12-31`) return c.json({ error: `Spis na 31.12.${year} podpiszesz od 31 grudnia.` }, 400);
    mkdirSync(x.documents, { recursive: true });
    writeFileSync(join(x.documents, signedName(year)), pdf);
    return c.json({ said: await andSend(x, year, `Podpisany w mObywatelu: ${signedName(year)} w Dokumentach firmy.`) });
  });
}
