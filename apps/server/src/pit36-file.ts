// The step "PIT-36 za YYYY" (Koniec roku, and step 2 of Odejście od biura): our PIT-36 is the one you file.
// It waits for December's books and the PIT-11 of another payer (pit36-guide.ts pit36Missing);
// once both are in, the app fills PIT-36 with PIT/B on the MF's forms by itself (PIT-36-YYYY.pdf in Dokumenty firmy,
// made again when a sum moves) and the step's "Krok po kroku" gives each sum to type in Twój e-PIT.
// Koniec roku has it in three parts of a quarter of an hour (pit36Parts): Twój e-PIT keeps a "kopia robocza" of a return
// you have not sent. POST /api/pit36/part/<year>/<1|2> notes the day of a part in pit36-parts.json (config).
// POST /api/pit36/filed/<year>: "Wysłałem PIT-36" notes the day in pit36-filed.json (config), and, for the firm's
// first year, as point 2 of the gate in gate.json (`gate-cli.ts confirm pit36`).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { type IsoDate, type Purchase, type Sale, deadline } from "@ksiegowosc/domain";
import type { Contract } from "@ksiegowosc/provider-export/contract";
import { type DryRun, pit36DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { EUS, filedLine, pit36Missing, pit36PdfName, sendGuide } from "./pit36-guide";
import { type Pit36PdfDeps, makePit36Pdf } from "./pit36-pdf";
import { zl } from "./pit36-route";
import { type GuidePage, type Step, plDate } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const FILED = "pit36-filed.json", PARTS = "pit36-parts.json";

const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {});
/** The day each year's PIT-36 went, by year. */
export const readFiled = (config: string): Record<string, IsoDate> => read(join(config, FILED));
/** The days of the parts done, by year and part. */
export const readParts = (config: string): Record<string, Record<string, IsoDate>> => read(join(config, PARTS));

export interface Pit36Facts {
  year: number; today: IsoDate; dry: DryRun; settings: Settings; account?: any;
  /** The day you said it went. */
  filed?: IsoDate;
  /** PIT-36-YYYY.pdf, when it is in Dokumenty firmy. */
  pdf?: string;
}

export function pit36Step(x: Pit36Facts): Step {
  const { year, dry: d } = x, r = d.result, title = `PIT-36 za ${year}`;
  const open = { label: "Zobacz PIT-36 (podgląd)", path: "/api/pit36", title: "PIT-36 (podgląd)" };
  if (x.filed) return { title, state: "done", lines: [filedLine(year, x.filed)], open };
  const from = `${year + 1}-02-15` as IsoDate, due = deadline(`${year + 1}-04-30`), missing = pit36Missing(d, x.settings, x.today);
  const result = r.balance > 0 ? `dopłata ${zl(r.balance)}` : r.balance < 0 ? `zwrot ${zl(-r.balance)}` : "nic do dopłaty ani zwrotu";
  if (missing.length) {
    return { title, state: "todo", from, due, open, lines: [
      `Wypełni się sam, gdy będzie: ${missing.join("; ")}.`,
      "Wtedy aplikacja zrobi PIT-36 z PIT/B, przypomni o nim i pokaże każdą kwotę do wpisania w Twoim e-PIT.",
      `Na dziś: ${result}. To się jeszcze zmieni.`] };
  }
  return { title, state: "todo", from, due, open, links: [{ label: "Otwórz e-Urząd Skarbowy", url: EUS }],
    action: { label: "Wysłałem PIT-36", path: `/api/pit36/filed/${year}` },
    guide: sendGuide(d, { pdf: x.pdf, office: x.settings.taxOfficeName, account: x.account }),
    lines: [`Gotowy do wysłania: ${result}.`,
      `Wypełniony z ksiąg (${d.firstPeriod} do ${d.closedTo})${d.jobs.length ? ` i z PIT-11 (${d.jobs.map((j) => j.payer).join(", ")})` : ""}.`,
      `Wyślij go w Twoim e-PIT (e-Urząd Skarbowy)${x.today < `${year + 1}-02-15` ? ", który działa od 15 lutego" : ""}: Krok po kroku ma każdą kwotę do skopiowania.`,
      ...(x.pdf ? [`Na drukach MF: Dokumenty firmy > ${x.pdf}.`] : [])] };
}

/** The parts: a name, what to do, and the page of the whole guide each starts at. */
const CUT = [
  { name: "początek i przychody", first: "", what: "Zaloguj się, wybierz PIT-36 i wpisz przychód i koszty firmy. Potem zapisz zmiany, nie wysyłaj jeszcze." },
  { name: "zaliczki i odliczenia", first: "Zaliczki z firmy", what: "Otwórz zapisaną kopię roboczą, wpisz zaliczki i odliczenia i znów zapisz zmiany." },
  { name: "sprawdź i wyślij", first: "Sprawdź wynik", what: "Otwórz zapisaną kopię roboczą, porównaj wynik, wyślij i pobierz UPO." },
];
const LATER: GuidePage = { title: "Zapisz na później", lines: ["Zapisz zmiany: Twój e-PIT trzyma kopię roboczą zeznania. Nie wysyłaj go jeszcze.",
  "Wróć tutaj i dotknij „Zrobione”. Masz jeszcze czas? Zrób od razu następną część."] };
const BACK: GuidePage = { title: "Otwórz kopię roboczą", shot: "eus-start", links: [{ label: "Otwórz e-Urząd Skarbowy", url: EUS }],
  lines: ["Zaloguj się do e-Urzędu Skarbowego, wybierz „Twój e-PIT” i otwórz zapisany PIT-36."] };

/** The step of pit36Step cut into parts of a quarter of an hour, each with its own tick. Sending is the last one, and
 *  ends them all: a PIT-36 that went is one step again. */
export function pit36Parts(whole: Step, year: number, did: Record<string, IsoDate>): Step[] {
  if (whole.state === "done") return [whole];
  const pages = whole.guide?.pages, at = CUT.map((c) => Math.max(0, pages?.findIndex((p) => p.title === c.first) ?? 0));
  return CUT.map(({ name, what }, i) => {
    const n = i + 1, last = n === CUT.length, title = `${whole.title}, część ${n} z ${CUT.length}: ${name}`, day = did[n];
    if (day && !last) return { title, state: "done", lines: [`Zrobione ${plDate(day)}.`] };
    return { ...whole, title, minutes: 15, lines: [what, ...whole.lines],
      ...(pages ? { guide: { label: whole.guide!.label, pages: [...(i ? [BACK] : []), ...pages.slice(at[i], at[n]), ...(last ? [] : [LATER])] } } : {}),
      ...(whole.action && !last ? { action: { label: "Zrobione", path: `/api/pit36/part/${year}/${n}` } } : {}) };
  });
}

export interface Pit36StepDeps {
  config: string; documents: string;
  contract?: () => Contract | undefined;
  /** How to fill the MF's forms (pit36-pdf.ts); none: no PDF by itself. */
  pdf?: Pit36PdfDeps;
}
type Data = { books: { sales: Sale[]; buys: Purchase[] }; settings: Settings; account?: any };

/** The step of a year (none: no PIT-36 that year, not on the scale or no month of the firm closed). Ready to file,
 * it fills the PDF in the background whenever its sums are new to this server. */
export function pit36Stepper(x: Pit36StepDeps): (data: Data, year: number, today: IsoDate) => Step | null {
  const made = new Map<number, string>();
  return (data, year, today) => {
    let dry: DryRun;
    try {
      dry = pit36DryRun(data.books, data.settings, year, today, x.contract?.());
    } catch {
      return null;
    }
    const filed = readFiled(x.config)[year], name = pit36PdfName(year, true);
    const key = JSON.stringify([dry.result, dry.firm, dry.jobs, dry.months]);
    if (x.pdf && !filed && !pit36Missing(dry, data.settings, today).length && made.get(year) !== key) {
      made.set(year, key);
      void makePit36Pdf(x.pdf, year).then((r) => { if ("error" in r) made.delete(year); }, () => made.delete(year));
    }
    return pit36Step({ year, today, dry, settings: data.settings, account: data.account, filed,
      ...(existsSync(join(x.documents, name)) ? { pdf: name } : {}) });
  };
}

export interface Pit36FiledDeps {
  config: string; today: () => IsoDate;
  /** gate.json and the firm's first year: its PIT-36 is point 2 of the gate. */
  gate?: { file: string; firstYear: () => Promise<number> };
}

export function pit36FiledRoute(app: Hono, x: Pit36FiledDeps): void {
  app.post("/api/pit36/part/:year/:n", (c) => {
    const year = Number(c.req.param("year")), n = Number(c.req.param("n")), was = readParts(x.config);
    if (!Number.isInteger(year) || year < 2024 || year > 2100 || !(n in CUT) || n < 1) return c.json({ error: "Nie ma takiej części." }, 400);
    writeFileSync(join(x.config, PARTS), JSON.stringify({ ...was, [year]: { ...was[year], [n]: x.today() } }, null, 2), { mode: 0o600 });
    return c.json({ said: `Zapisane: część ${n} z ${CUT.length} zrobiona.` });
  });
  app.post("/api/pit36/filed/:year", async (c) => {
    const year = Number(c.req.param("year")), day = x.today();
    if (!Number.isInteger(year) || year < 2024 || year > 2100) return c.json({ error: "Rok musi być 2024–2100." }, 400);
    writeFileSync(join(x.config, FILED), JSON.stringify({ ...readFiled(x.config), [year]: day }, null, 2), { mode: 0o600 });
    if (x.gate && year === await x.gate.firstYear()) {
      const g = existsSync(x.gate.file) ? JSON.parse(readFileSync(x.gate.file, "utf8")) : {};
      writeFileSync(x.gate.file, JSON.stringify({ ...g, pit36: day }, null, 2), { mode: 0o600 });
    }
    return c.json({ said: `Zapisane: ${filedLine(year, day)}` });
  });
}
