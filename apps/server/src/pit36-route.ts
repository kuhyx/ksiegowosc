// GET /api/pit36?year=YYYY: the PIT-36 of a year as the books stand (the dry run of `cli.ts pit36`,
// tools/provider-export/src/pit36-dry.ts), for the app's "PIT-36 (podgląd)" screen. Ready-made Polish lines in the
// shape of /api/firm (sections of label and value, warnings, source), so the app shows them with the same screen.
// Months not closed yet are guessed: their revenue from the contract's rate (contract.json), else as a repeat of the
// last closed one; the costs always as a repeat. The PIT-11 of another payer counts only
// once its sums are in tax.json ("jobs"), which a PIT-11 file in Downloads or from the phone fills by itself.
// The default year: this one in December, else the last one, as the CLI.
// A preview, not a return: nothing is filed. Session only, never cached.
import { basename } from "node:path";
import type { Hono } from "hono";
import type { Grosze, IsoDate, Purchase, Sale } from "@ksiegowosc/domain";
import { pit36DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import type { Contract } from "@ksiegowosc/provider-export/contract";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import type { Firm, FirmRow, FirmSection } from "./firm-route";

export interface Pit36Deps {
  load: () => Promise<{ snapshot: string; books: { sales: Sale[]; buys: Purchase[] }; settings: Settings }>;
  today: () => IsoDate;
  /** Reads each new PIT-11 (Downloads, the phone's folder) into tax.json first (pit11-sync.ts). */
  pit11?: () => void;
  /** The contract with the client (contract.json): a month with no invoice yet takes its rate. */
  contract?: () => Contract | undefined;
}

/** 3600 zł as "3 600,00 zł"; a minus for less than 0. */
export function zl(g: Grosze | number): string {
  const a = Math.abs(Math.round(g)), whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${g < 0 ? "−" : ""}${whole},${String(a % 100).padStart(2, "0")} zł`;
}

const MONTHS = ["", "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const OF = ["", "stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const r = (label: string, g: Grosze | number): FirmRow => ({ label, value: zl(g) });

/** The year the app shows first: this one in December, else the last one (the one you file now). */
export function pit36Year(today: IsoDate): number {
  const y = Number(today.slice(0, 4));
  return today.slice(5, 7) === "12" ? y : y - 1;
}

/**
 * The guessed months in groups that read the same, in order: "listopad, grudzień: tak jak wrzesień", or with the
 * contract "grudzień: przychód 12 000,00 zł z umowy (Amendment One), koszty tak jak listopad".
 */
export function guessGroups(d: { closedTo: string; guesses: { period: string; income: Grosze; source?: string }[] }): string[] {
  const last = MONTHS[Number(d.closedTo.slice(5, 7))];
  const groups: { months: string[]; how: string }[] = [];
  for (const g of d.guesses) {
    const how = g.source ? `przychód ${zl(g.income)} z umowy (${g.source}), koszty tak jak ${last}` : `tak jak ${last}`;
    const at = groups.at(-1);
    if (at?.how === how) at.months.push(MONTHS[Number(g.period.slice(5, 7))]!);
    else groups.push({ months: [MONTHS[Number(g.period.slice(5, 7))]!], how });
  }
  return groups.map((g) => `${g.months.join(", ")}: ${g.how}`);
}

export function pit36Of(data: { snapshot: string; books: { sales: Sale[]; buys: Purchase[] }; settings: Settings }, year: number, today: IsoDate,
  contract?: Contract): Firm {
  const source = `księgi z biura (kopia ${basename(data.snapshot)}) i tax.json; to podgląd, nic nie jest wysyłane`;
  let d: ReturnType<typeof pit36DryRun>;
  try {
    d = pit36DryRun(data.books, data.settings, year, today, contract);
  } catch (e) {
    const m = (e as Error).message;
    const why = /^no closed month/.test(m) ? `Brak jeszcze zamkniętego miesiąca ${year}.`
      : /is on (\w+)/.test(m) ? `W ${year} nie jesteś na skali (${/is on (\w+)/.exec(m)![1]}): PIT-36 Cię nie dotyczy.` : m;
    return { sections: [], warnings: [why], source };
  }
  const x = d.result, f = d.firm, warnings: string[] = [];
  const name = (p: string) => `${MONTHS[Number(p.slice(5, 7))]} ${p.slice(0, 4)}`;
  const first = d.firstPeriod, groups = guessGroups(d);
  if (d.guessed) {
    const later = d.guesses.map((g) => MONTHS[Number(g.period.slice(5, 7))]).join(", ");
    warnings.push(d.guesses.some((g) => g.source)
      ? `Jeszcze bez ksiąg ${year}: ${groups.join("; ")}. Kwoty zmienią się, gdy pojawią się faktury.`
      : `Jeszcze bez ksiąg: ${later} ${year}, ${d.guessed === 1 ? "przyjęty" : "przyjęte"} tak jak ${MONTHS[Number(d.closedTo.slice(5, 7))]}. `
        + "Kwoty zmienią się, gdy pojawią się faktury.");
  }
  if (!d.jobs.length && data.settings.pit11From?.[year]) {
    warnings.push(`Brak jeszcze PIT-11 za ${year} od drugiego płatnika (umowa zlecenie). Jego dochód doda się do podstawy, a pobrane `
      + `zaliczki do zapłaconych, więc wynik się zmieni. Płatnik wysyła go do końca lutego ${year + 1}; jest też w e-Urzędzie Skarbowym. `
      + "Pobierz go (XML albo PDF) do Pobranych na komputerze albo wyślij plik z telefonu (Dokumenty firmy): aplikacja wczyta go sama.");
  }
  const due = `do 30 kwietnia ${year + 1}`;
  const sections: FirmSection[] = [
    { title: `Wynik PIT-36 za ${year}`, rows: [
      x.balance > 0 ? r(`Do dopłaty ${due}`, x.balance) : x.balance < 0 ? r("Zwrot z urzędu skarbowego", -x.balance) : { label: "Wynik", value: "0,00 zł: nic do dopłaty ani zwrotu" },
      { label: "Termin złożenia", value: `${due} (e-Urząd Skarbowy lub Twój e-PIT)` },
    ] },
    { title: "Miesiące", rows: [
      { label: "Zamknięte", value: first === d.closedTo ? name(first) : `${MONTHS[Number(first.slice(5, 7))]} – ${name(d.closedTo)}` },
      ...(d.running ? [{ label: `W toku: ${name(d.running)}`, value: `z ksiąg, jak są dziś (faktura już jest). Zamknie się `
        + `${new Date(Date.UTC(year, Number(d.running.slice(5, 7)), 0)).getUTCDate()} ${OF[Number(d.running.slice(5, 7))]}: `
        + "potem nic nowego nie wpadnie w ten miesiąc, a biuro rozliczy go w następnym." }] : []),
      ...(d.guessed ? [{ label: "Przyjęte", value: groups.join("; ") }] : []),
    ] },
    { title: "Firma (KPiR)", rows: [
      r("Przychód", f.income), r("Koszty", f.costs), r("Dochód", f.income - f.costs),
      r("Składki społeczne ZUS (odliczone od dochodu)", f.socialZus), r("Zaliczki PIT-5 za rok", f.advances),
    ] },
    ...d.jobs.map((j): FirmSection => ({ title: `PIT-11: ${j.payer}`, rows: [
      r("Przychód", j.pay), r("Koszty uzyskania", j.costs), r("Składki społeczne ZUS", j.socialZus), r("Zaliczka pobrana", j.advance),
    ] })),
    { title: "Rozliczenie", rows: [
      r("Dochód razem", x.gains), r("Minus składki społeczne ZUS", x.socialZus), ...(x.ikze ? [r("Minus wpłaty na IKZE", x.ikze)] : []),
      r("Podstawa opodatkowania (zaokrąglona)", x.base), r("Podatek: 12% do 120 000 zł, 32% ponad, minus 3 600 zł", x.tax),
      r("Minus zaliczki zapłacone w roku", x.advances),
      x.balance >= 0 ? r("Do dopłaty", x.balance) : r("Do zwrotu", -x.balance),
      { label: "Składka zdrowotna", value: "na skali nie zmniejsza podatku (od 2022)" },
    ] },
    ...(d.fullIkze && today <= `${year}-12-31` ? [{ title: "Jak zapłacić mniej", rows: [{
      label: `Pełny limit IKZE (${zl(d.fullIkze.ikze)}) wpłacony do 31 grudnia ${year}`,
      value: `podatek mniejszy o ${zl(x.tax - d.fullIkze.tax)}`,
    }] }] : []),
  ];
  return { sections, warnings, source };
}

export function pit36Route(app: Hono, d: Pit36Deps): void {
  app.get("/api/pit36", async (c) => {
    c.header("Cache-Control", "no-store");
    const q = c.req.query("year"), today = d.today(), year = q === undefined ? pit36Year(today) : Number(q);
    if (!Number.isInteger(year) || year < 2024 || year > 2100) return c.json({ error: "year must be 2024-2100" }, 400);
    d.pit11?.();
    return c.json(pit36Of(await d.load(), year, today, d.contract?.()));
  });
}
