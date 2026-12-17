// The signed spis z natury goes to the accountant at once, from your Gmail (smtp.ts), with no mail app. One way to
// sign it: a qualified signature in mObywatel on the phone, or podpis zaufany on moj.gov.pl at the PC.
//   POST /api/year-end/remanent/signed (remanent-route.ts): the phone sends the signed PDF; it goes at once;
//   autoSend (GET /api/year-end, "Sprawdź" on the PC): a signed spis in ~/Downloads (or Dokumenty firmy > Z telefonu)
//     is taken in and goes at once;
//   POST /api/year-end/remanent/send: "Wyślij do księgowej", for a spis signed but not sent.
// accountant.json keeps the day it went (spis[year]), so it goes once.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { readAccountant, saveAccountant, spisMail } from "./accountant";
import { adoptSigned, signedName } from "./remanent";
import { type YearEndDeps, yearEndYear } from "./year-end-route";

export type SendDeps = Pick<YearEndDeps, "load" | "today" | "config" | "documents" | "send">;

/** The sends under way, by config dir and year: the app's key, the phone's upload and the PC's check can meet in the
 *  same seconds (the mail takes a few), and the accountant must get one mail, not two. */
const going = new Map<string, Promise<string>>();

/** The signed spis of `year` to the accountant, once. The answer to show; throws when it cannot go. */
export function sendSigned(x: SendDeps, year: number): Promise<string> {
  const k = `${x.config}\n${year}`, run = going.get(k);
  if (run) return run;
  const p = sendOnce(x, year).finally(() => going.delete(k));
  going.set(k, p);
  return p;
}

async function sendOnce(x: SendDeps, year: number): Promise<string> {
  const acc = readAccountant(x.config), sent = acc.spis[String(year)];
  if (sent) return `Spis z natury ${year} już wysłany ${sent}.`;
  if (!acc.email) throw new Error("Brak e-maila księgowej: wpisz go w kroku „E-mail do księgowej biura”.");
  if (!x.send) throw new Error("Wysyłka z Gmaila jest wyłączona.");
  const file = signedName(year);
  if (!existsSync(join(x.documents, file))) throw new Error("Spis nie jest jeszcze podpisany: „Podpisz w mObywatelu”.");
  const m = spisMail(await x.load(), year);
  await x.send({ to: acc.email, ...m, attach: { name: file, data: readFileSync(join(x.documents, file)) } });
  saveAccountant(x.config, { ...acc, spis: { ...acc.spis, [year]: x.today() } });
  return `Spis z natury ${year} podpisany i wysłany do ${acc.email}.`;
}

/** GET /api/year-end: from 31 December, a spis signed with podpis zaufany and saved to Downloads (or sent from the
 *  phone to Z telefonu) is taken in and goes to the accountant. Null when there is nothing to send or it went; else
 *  why it did not go (the screen shows it). */
export async function autoSend(x: SendDeps, year: number, downloads?: string): Promise<string | null> {
  if (x.today() < `${year}-12-31` || readAccountant(x.config).spis[String(year)] || !x.send) return null;
  if (!adoptSigned(x.documents, [join(x.documents, "z-telefonu"), ...(downloads ? [downloads] : [])], year)) return null;
  return sendSigned(x, year).then(() => null, (e: Error) => `Spis z natury nie wysłany: ${e.message}`);
}

/** After the session guard: "Wyślij do księgowej". */
export function spisSendRoute(app: Hono, x: SendDeps): void {
  app.post("/api/year-end/remanent/send", async (c) => {
    try {
      return c.json({ said: await sendSigned(x, yearEndYear(x.today())) });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
}
