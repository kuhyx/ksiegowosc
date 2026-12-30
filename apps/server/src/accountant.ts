// The reply to an accountant's year-end letter ("Koniec roku"). It covers the points such a letter asks about: the year's
// documents in the provider's app, the spis z natury, the PKD code from CEIDG, the e-Doręczenia box, the tax form of the
// next year. You can send it in December. The signed spis never rides on it: it goes on its own by "Podpisz i wyślij"
// in the spis step (remanent-send.ts, from 31 December), and the reply says so or names the day. The app asks for the
// office's address once (POST /api/year-end/accountant, kept in ~/.config/ksiegowosc/accountant.json); the phone then
// opens the e-mail all filled in (Opener.kt "mail"), and you only tap Send; the app notes the day it opened
// (POST /api/year-end/accountant/mailed). When the accountant sends your DRA (tax.json draFiledBy) and your ZUS scheme
// changes on 1 January (ulga na start to preferential, or preferential to full), the e-mail also asks to send the ZWUA
// and ZUA by the 7-day deadline (packages/domain zus-forms.ts), or to say you must. Session only.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { type IsoDate, deadline } from "@ksiegowosc/domain";
import { formOf } from "@ksiegowosc/provider-export/snapshot";
import { type Step, plDate } from "./steps";
import { type YearEndData, type YearEndDeps, yearEndYear } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The office's address and, by year, the day the reply was opened, and the day the signed spis went (remanent-send.ts). */
import { SCHEME, zusChange, accountantMail, type MailFacts } from "./accountant-mail";

export { SCHEME, zusChange, plural, PKD_NAMES, accountantMail, spisMail, type MailFacts } from "./accountant-mail";

/** zusAgreed: by year, the day the office agreed by e-mail to send the ZWUA and ZUA of 1 January itself. sent: by year, the
 *  day Gmail's Sent shows the reply (sent-mail.ts), however it went. */
export interface Accountant {
  email: string | null; mailed: Record<string, string>; spis: Record<string, string>; zusAgreed?: Record<string, string>; sent?: Record<string, string>;
}

const FILE = "accountant.json";

export function readAccountant(config: string): Accountant {
  const f = join(config, FILE);
  const j: any = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  return { email: typeof j.email === "string" && j.email ? j.email : null, mailed: j.mailed ?? {}, spis: j.spis ?? {},
    ...(j.zusAgreed ? { zusAgreed: j.zusAgreed } : {}), ...(j.sent ? { sent: j.sent } : {}) };
}

export function saveAccountant(config: string, a: Accountant): void {
  writeFileSync(join(config, FILE), `${JSON.stringify(a, null, 2)}\n`, { mode: 0o600 });
}

export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

const MAILED = "/api/year-end/accountant/mailed";

export function accountantStep(d: YearEndData, year: number, today: IsoDate, f: MailFacts, acc: Accountant): Step {
  const kpir = formOf(d.settings, year) !== "ryczalt12", replied = acc.mailed[String(year)], agreed = acc.zusAgreed?.[String(year)];
  const zus = zusChange(d.settings, year, agreed);
  const spisSent = acc.spis[String(year)], sent = acc.sent?.[String(year)];
  const lines = [`Odpowiedź na list „Koniec roku” z biura rachunkowego: dokumenty, ${kpir ? "spis z natury, " : ""}kod PKD, e-Doręczenia`
    + `, forma opodatkowania od ${year + 1}${zus ? `, ${agreed ? `potwierdzenie, że ZWUA i ZUA zgłasza biuro (ustalone ${plDate(agreed as IsoDate)}; ` : "prośba o ZWUA i ZUA ("}${SCHEME[zus.now]} ZUS od 1 stycznia, termin ${plDate(zus.by)})` : ""}. `
    + "Możesz ją wysłać od razu. Biuro wpisze to samo."];
  const due = kpir ? deadline(`${year + 1}-01-05`) : zus?.by;
  const base = { title: "Biuro", ...(due ? { due } : {}) };
  if (!acc.email) {
    return { ...base, state: "todo", lines: [...lines, "Aplikacja nie zna adresu biura: jest w e-mailach z biura albo w aplikacji biura. Wpisz go raz."],
      action: { label: "Wpisz", path: "/api/year-end/accountant", input: { label: "E-mail", hint: "imie.nazwisko@biuro.pl" } } };
  }
  const reply = accountantMail(d, year, today, { ...f, ...(kpir && spisSent ? { spisSent } : {}), ...(agreed ? { zusAgreed: agreed } : {}) });
  const spisLine = spisSent ? `Spis z natury jest już w biurze (wysłany ${plDate(spisSent as IsoDate)}).`
    : "Podpisany spis z natury idzie do biura osobno: „Wyślij” w kroku Spis (od 31 grudnia) podpisuje go i wysyła sam.";
  const check = `Punkt 1 mówi, że w ${year} nie miałeś dotacji, benefitów ani najmu prywatnego: jeśli miałeś, popraw go przed Wyślij.`;
  if (!replied && !sent) {
    return {
      ...base, state: "todo",
      lines: [...lines, `E-mail na ${acc.email} jest poniżej, słowo w słowo. Przycisk „E-mail” otworzy go w poczcie: tam naciśnij Wyślij.`,
        ...(kpir ? [spisLine] : []), check],
      copies: [{ label: "Treść", value: reply.text }],
      action: { label: "E-mail", path: MAILED, mail: { to: acc.email, ...reply } },
    };
  }
  // Done once it went: the spis is a step of its own (Spis z natury), so it does not hold this one back.
  const went = sent ? `Odpowiedź na ${acc.email} wysłana ${plDate(sent as IsoDate)} (Gmail, Wysłane)` : `Odpowiedź na ${acc.email} otwarta ${replied}`;
  return {
    ...base, state: "done",
    lines: [...lines, `${went}${kpir && spisSent && spisSent !== (sent ?? replied) ? `, spis z natury ${spisSent}` : ""}.`, ...(kpir && !spisSent ? [spisLine] : [])],
    copies: [{ label: "Treść", value: reply.text }],
    action: { label: "Ponownie", path: MAILED, mail: { to: acc.email, ...reply } },
  };
}

export function accountantRoute(app: Hono, x: Pick<YearEndDeps, "config" | "today">): void {
  app.post("/api/year-end/accountant", async (c) => {
    const value = String(((await c.req.json().catch(() => ({}))) as { value?: unknown }).value ?? "").trim();
    if (!looksLikeEmail(value)) return c.json({ error: "To nie wygląda na adres e-mail." }, 400);
    saveAccountant(x.config, { ...readAccountant(x.config), email: value });
    return c.json({ said: `Zapisany: ${value}.` });
  });
  app.post(MAILED, (c) => {
    const a = readAccountant(x.config), today = x.today(), year = yearEndYear(today);
    saveAccountant(x.config, { ...a, mailed: { ...a.mailed, [year]: today } });
    return c.json({ said: "Zapisane: e-mail do biura otwarty. Wyślij go w aplikacji poczty." });
  });
}
