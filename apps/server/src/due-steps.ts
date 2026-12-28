// GET /api/due/steps?kind=JPK_V7M&date=2026-12-28: one row of "Do zrobienia" as steps that hand you everything 
// the file, the page to send it on, the transfer with its fields and QR code, the e-mail to your accountant. A sum of 0 gets
// no payment step. GET /api/due lists the rows. The JPK file comes from the accountant's e-mail (jpk-mail.ts), the year's rows from Koniec roku's own steps.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Hono } from "hono";
import { type IsoDate, type Period, type Transfer, type ZusScheme, addDays, formatPln, transferFor } from "@ksiegowosc/domain";
import { type DueRow, dueRows, openRows, toPay } from "@ksiegowosc/provider-export/due";
import { type PayIds, payIds } from "@ksiegowosc/provider-export/pay";
import { SCHEME, readAccountant, zusChange } from "./accountant";
import type { Data } from "./app";
import { type JpkMail, type JpkMailDeps, type JpkUpo, askAgain, jpkMailFresh, jpkMailKnown, jpkSubject, jpkUpo } from "./jpk-mail";
import { pit11Step } from "./pit11-step";
import { withQr } from "./qr";
import { formStep } from "./year-end-route";
import { type Step, type Steps, plDate } from "./steps";

export const JPK_SEND = "https://e-mikrofirma.mf.gov.pl/jpk-client/send";
export const EZUS = "https://www.zus.pl/ezus/logowanie";

/** What the steps need beyond the row; found by the route. */
export interface DueFacts {
  today: IsoDate;
  /** Who and where to pay; the string: why not (payIds threw). */
  ids: PayIds | string;
  /** Draws the QR code (qr.ts withQr). */
  qr: (t: Transfer) => Transfer & { qr: string[] | null };
  /** The accountant sends the DRA; you only pay. */
  draByAccountant: boolean;
  email: string | null;
  jpk?: JpkMail | null;
  /** The month's DRA in Dokumenty firmy, once `ksiegowosc dra` wrote it. */
  dra?: { folder: string; file: string } | null;
  /** The UPO of this month's JPK, once it is among your files. */
  upo?: JpkUpo | null;
  /** accountant.ts zusChange, and the day the accountant agreed to send the forms. */
  zus?: { prev: ZusScheme; now: ZusScheme; by: IsoDate; text: string; agreed?: string } | null;
  form?: Step | null; pit11?: Step | null; pit36?: Step | null;
}

const MONTHS = ["", "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
/** 2026-11 as "listopad 2026". */
export const monthName = (p: string) => `${MONTHS[Number(p.slice(5, 7))]} ${p.slice(0, 4)}`;
const zl = (g: number) => `${formatPln(g as never).replace(".", ",")} zł`;

const MONTHLY = ["JPK_V7M", "PIT-5", "PIT-5L", "ryczałt", "ZUS"];

const jpkSent = (r: DueRow, m?: JpkMail | null) => r.provider?.status === "sent" || !!m?.answered;

/** What a row asks of you, in a few words for its line on the list. `jpk`: the accountant's e-mail with the month's
 *  file, null when it has not come yet; none: nobody looks for it. `upo`: its UPO is here, so the office has the file. */
export function dueNote(r: DueRow, jpk?: JpkMail | null, upo = false): string {
  const pay = toPay(r);
  if (r.provider?.done || !MONTHLY.includes(r.kind)) return "";
  if (pay === undefined) return "miesiąc jeszcze trwa";
  const send = r.kind === "JPK_V7M" && !jpkSent(r, jpk) ? [upo ? "odeślij UPO" : jpk === null ? "czeka na plik z biura" : "wyślij plik"] : [];
  return [...send, ...(pay > 0 ? ["zapłać"] : [])].join(", ");
}

/** What a row waits for before you can do anything about it: the accountant's JPK file, with none of your own. A sum to pay is yours to do now. */
export const jpkWaits = (r: DueRow, jpk?: JpkMail | null): string | undefined =>
  r.kind === "JPK_V7M" && !r.provider?.done && toPay(r) === 0 && jpk === null && !jpkSent(r) ? "plik JPK z biura" : undefined;

/** The payment as a step; none at 0. A month still running has no sum yet: it says when it comes. */
export function payStep(r: DueRow, f: DueFacts, tax: string): Step | null {
  const amount = toPay(r);
  if (amount === 0) return null;
  if (amount === undefined) {
    return { title: `Zapłać ${tax}`, state: "info", due: r.date,
      lines: ["Kwoty jeszcze nie ma: miesiąc trwa. Gdy się zamknie, tu pojawi się gotowy przelew, a przy 0 zł nie zapłacisz nic."] };
  }
  const title = `Zapłać ${tax}: ${zl(amount)}`;
  if (r.provider?.done) return { title, state: "done", lines: ["Zapłacone: tak pokazuje biuro."] };
  if (typeof f.ids === "string") return { title, state: "todo", due: r.date, lines: [`Nie mam pewnego numeru konta: ${f.ids}`] };
  const t = transferFor({ ...r, amount }, f.ids)!; // each kind that comes here has its account
  return {
    title, state: "todo", due: r.date, transfer: f.qr(t),
    lines: [t.to === "ZUS" ? "Zwykły przelew w aplikacji banku na Twój numer składkowy ZUS."
      : "W aplikacji banku wybierz „Przelew podatkowy” i przepisz pola poniżej (konto to Twój mikrorachunek podatkowy).",
      ...(r.provider?.status === "draft" ? ["To nasza kwota: biuro nie zamknęło jeszcze tego miesiąca. Jeśli termin nie goni, poczekaj na jego kwotę."]
        : r.check === "DIFF" ? [`Uwaga: nasza kwota to ${zl(r.amount!)}, a biura ${zl(amount)}. Zapytaj biuro, zanim zapłacisz.`] : [])],
  };
}

function jpkSteps(r: DueRow, f: DueFacts): Step[] {
  const p = r.period!, m = f.jpk, sent = jpkSent(r, m), name = monthName(p);
  // A UPO comes only once the office took the file: then just the way back to the accountant is left.
  const taken = sent || !!f.upo;
  if (r.amount === undefined) {
    return [{ title: `Plik JPK za ${name}`, state: "info",
      lines: ["Miesiąc jeszcze trwa. Po jego zamknięciu biuro przyśle Ci plik e-mailem, a aplikacja pokaże go tutaj."] }];
  }
  const file: Step = m
    ? { title: `Pobierz plik JPK za ${name}`, state: taken ? "done" : "todo", due: r.date, file: { label: "Pobierz plik JPK", ...m.file },
      lines: [m.own ? `Jest w Dokumentach firmy od ${plDate(m.day)}: ${m.file.file}. Nie przyszedł z biura: zrobiony z Twoich ksiąg.`
        : `Biuro przysłało go ${plDate(m.day)}: ${m.file.file}. Jest też w Dokumentach firmy i w Pobranych na komputerze.`] }
    : { title: `Plik JPK za ${name}`, state: taken ? "done" : "todo", due: r.date,
      lines: taken ? ["Ten JPK jest już wysłany."] : [`Robi go biuro i przysyła e-mailem „${jpkSubject(p)}”. Jeszcze go nie ma.`,
        "Nie musisz nic robić: aplikacja sprawdza pocztę co 15 minut, sama pobierze plik i da Ci znać."] };
  const send: Step = {
    title: "Wyślij plik do urzędu", state: taken ? "done" : "todo", due: r.date, links: [{ label: "Otwórz stronę MF do wysyłki JPK", url: JPK_SEND }],
    lines: ["1. Na stronie Ministerstwa Finansów wybierz pobrany plik.", "2. Podpisz Profilem Zaufanym i wyślij.",
      "3. Poczekaj na status 200, potem pobierz UPO (PDF i XML) i zapisz numer referencyjny."],
  };
  const back: Step = {
    title: "Odeślij UPO do biura", state: sent ? "done" : "todo", due: r.date,
    lines: [sent ? "Biuro ma już UPO." : f.upo ? `Mam UPO: ${f.upo.file}. Gotowy e-mail je dołączy.`
      : "Na telefonie: Dokumenty firmy > Wyślij plik i wybierz PDF z UPO. Na komputerze: wystarczy, że jest w Pobranych. Potem pojawi się tu gotowy e-mail."],
    ...(f.email && f.upo && !sent ? { action: { label: "Otwórz gotowy e-mail", path: "/api/due/mailed", mail: { to: f.email, subject: `Re: ${jpkSubject(p)}`,
      text: `Dzień dobry,\n\nJPK_V7M za ${name} jest wysłany. W załączniku UPO.\nNumer referencyjny: ${f.upo.ref}\n\nPozdrawiam`,
      attach: { folder: f.upo.folder, file: f.upo.file } } } } : {}),
  };
  return [file, send, back];
}

/** The DRA you send yourself: `ksiegowosc dra` writes it, eZUS takes it. */
function draStep(r: DueRow, f: DueFacts): Step {
  return { title: "Wyślij DRA", state: "todo", due: r.date, links: [{ label: "Otwórz eZUS", url: EZUS }],
    ...(f.dra ? { file: { label: "Pobierz plik DRA", ...f.dra } } : {}),
    lines: f.dra ? ["W eZUS wybierz Płatnik > Dokumenty > Importuj, wskaż pobrany plik, sprawdź kwoty i wyślij."]
      : [`Pliku jeszcze nie ma. Zrób go na komputerze: ksiegowosc dra ${r.period}. Potem pojawi się tutaj.`] };
}

function zusForms(r: DueRow, f: DueFacts): Step[] {
  const z = f.zus;
  if (!z) return [{ title: "Zgłoś zmianę w ZUS (ZWUA i ZUA)", state: "todo", due: r.date, links: [{ label: "Otwórz eZUS", url: EZUS }], lines: ["Wyślij oba formularze w eZUS."] }];
  if (z.agreed) return [{ title: "ZWUA i ZUA wysyła biuro", state: "done", lines: [`Ustalone z biurem ${plDate(z.agreed)}. Ty nic nie wysyłasz.`,
    `Teraz: ${SCHEME[z.prev]}. Od ${plDate(`${r.period}-01`)}: ${SCHEME[z.now]}.`] }];
  return [{ title: "Poproś biuro o ZWUA i ZUA", state: "todo", due: r.date, lines: ["Biuro wysyła Twoje DRA, więc może wysłać też te formularze."],
    ...(f.email ? { action: { label: "Otwórz gotowy e-mail", path: "/api/due/mailed", mail: { to: f.email, subject: "Zmiana składek ZUS", text: `Dzień dobry,\n\n${z.text}\n\nPozdrawiam` } } } : {}) }];
}

const KINDS: Record<string, string> = {
  "ZUS-forms": "Zgłoszenia ZUS", "tax-form": "Forma opodatkowania", "ZUS-health-year": "Roczna składka zdrowotna",
};

/** The steps of one row. */
export function dueSteps(r: DueRow, f: DueFacts): Steps {
  const p = r.period as Period | undefined, amount = toPay(r), one = (s: Step | null | undefined) => (s ? [s] : []);
  const steps: Step[] = r.kind === "JPK_V7M" ? [...jpkSteps(r, f), ...one(payStep(r, f, "VAT"))]
    : r.kind === "ZUS" ? [...(f.draByAccountant ? [] : [draStep(r, f)]),
      ...one(payStep(r, f, "ZUS"))]
    : r.kind === "ZUS-forms" ? zusForms(r, f)
    : r.kind === "tax-form" ? one(f.form) : r.kind === "PIT-11" ? one(f.pit11)
    : r.kind.startsWith("PIT-3") || r.kind === "PIT-28" ? one(f.pit36)
    : r.kind === "ZUS-health-year" ? [{ title: "Roczne rozliczenie składki zdrowotnej", state: "info", due: r.date,
      lines: [f.draByAccountant ? "Biuro rozliczy je w DRA za kwiecień. Ty nic nie wysyłasz." : "Rozliczasz je w DRA za kwiecień (blok XII)."] }]
    : one(payStep(r, f, r.kind === "ryczałt" ? "ryczałt" : "zaliczkę PIT"));
  if (!steps.length) steps.push({ title: "Nic do zrobienia", state: "done", lines: [amount === 0 ? "Wychodzi 0 zł: nic nie płacisz i nic nie wysyłasz." : "Nic nie musisz tu robić."] });
  const none = amount === 0 && r.kind === "JPK_V7M" ? " Podatku do zapłaty nie ma." : "";
  const kind = KINDS[r.kind] ?? r.kind;
  return { title: p ? `${kind}: ${monthName(p)}` : kind, intro: `Termin: ${plDate(r.date)}.${none}`, steps, warnings: [], source: "" };
}

export interface DueStepsDeps {
  load: () => Promise<Data>; today: () => IsoDate;
  /** Koniec roku's folders: accountant.json, your documents and the PC's Pobrane; none: no e-mail and no UPO. */
  yearEnd?: { config: string; documents: string; downloads?: string };
  jpk?: JpkMailDeps;
  /** pit36-file.ts pit36Stepper. */
  pit36?: (d: Data, year: number, today: IsoDate) => Step | null;
  /** A PDF's text (jpk-mail.ts jpkUpo). */
  text?: (pdf: string) => string;
}

export function dueStepsRoute(app: Hono, x: DueStepsDeps): void {
  app.get("/api/due", async (c) => {
    const d = await x.load(), today = x.today();
    const days = Number(c.req.query("days") ?? 90);
    if (!Number.isInteger(days) || days < 0 || days > 400) return c.json({ error: "days must be 0-400" }, 400);
    const rows = dueRows(d.books, d.inf, d.settings, today, days), acc = x.yearEnd && readAccountant(x.yearEnd.config), agreed = acc?.zusAgreed ?? {};
    // The ZUS forms your accountant agreed to send are not yours to do.
    const theirs = (r: DueRow) => r.kind === "ZUS-forms" && !!agreed[String(Number(r.date.slice(0, 4)) - 1)];
    const open = c.req.query("all") ? rows : openRows(rows, today).filter((r) => !theirs(r));
    // Only reads what is known: jpk-watch.ts asks Gmail.
    const mail = (r: DueRow) => (x.jpk && acc?.email && r.kind === "JPK_V7M" ? jpkMailKnown(x.jpk, r.period!) : undefined);
    const upo = (r: DueRow, m?: JpkMail | null) => !!x.yearEnd && !!m && r.amount !== undefined && !jpkSent(r, m) && !!jpkUpo(x.yearEnd, r.period!, x.text);
    return c.json({ today, snapshot: d.snapshot, rows: open.map((r) => {
      const m = mail(r);
      return { ...r, pay: toPay(r), waits: jpkWaits(r, m), note: theirs(r) ? "wysyła biuro" : dueNote(r, m, upo(r, m)) };
    }) });
  });
  // A row is its kind and its day, as /api/due lists it.
  app.get("/api/due/steps", async (c) => {
    const d = await x.load(), today = x.today(), kind = c.req.query("kind"), date = c.req.query("date");
    const r = dueRows(d.books, d.inf, d.settings, today, 400).find((o) => o.kind === kind && o.date === date);
    if (!r) return c.json({ error: "Nie ma już takiej pozycji. Odśwież listę." }, 404);
    // The year the February-May rows are about.
    const year = Number(r.date.slice(0, 4)) - 1, acc = x.yearEnd && readAccountant(x.yearEnd.config);
    const facts: DueFacts = { today, qr: withQr, draByAccountant: d.settings.draFiledBy === "accountant", email: acc?.email ?? null, ids: "" };
    try { facts.ids = payIds(d.account, d.settings); } catch (e) { facts.ids = (e as Error).message; }
    if (kind === "JPK_V7M" && r.amount !== undefined) {
      facts.jpk = x.jpk ? await jpkMailFresh(x.jpk, facts.email, r.period!) : null;
      facts.upo = x.yearEnd ? jpkUpo(x.yearEnd, r.period!, x.text) : null;
    } else if (kind === "ZUS") {
      const file = `${r.period}.xml`;
      facts.dra = x.yearEnd && existsSync(join(dirname(x.yearEnd.documents), "dra", file)) ? { folder: "dra", file } : null;
    } else if (kind === "ZUS-forms") {
      const agreed = acc?.zusAgreed?.[String(year)], z = zusChange(d.settings, year, agreed);
      facts.zus = z && { ...z, ...(agreed ? { agreed } : {}) };
    } else if (kind === "tax-form") facts.form = formStep(d, year);
    else if (kind === "PIT-11") facts.pit11 = pit11Step(d.settings, year);
    else if (kind!.startsWith("PIT-3") || kind === "PIT-28") facts.pit36 = x.pit36?.(d, year, today);
    return c.json(dueSteps(r, facts));
  });
  // The ready e-mail was opened: look for it in Gmail at the next look, not in an hour.
  app.post("/api/due/mailed", (c) => {
    askAgain();
    return c.json({ said: "Wyślij e-mail w aplikacji poczty. Aplikacja sama zauważy, że poszedł." });
  });
}
