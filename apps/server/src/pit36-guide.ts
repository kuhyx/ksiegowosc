// "Krok po kroku" for sending our PIT-36 (pit36-file.ts): Twój e-PIT in e-Urząd Skarbowy, each sum to copy. The provider's
// plan has no yearly PIT (its terms of service v2, § 4 ust. 3, read 13.12.2026), so ours is the one filed.
// The MF (podatki.gov.pl "PIT-36 za 2025 rok", read 13.12.2026): in Twój e-PIT you type the firm's revenue and costs
// yourself and PIT/B is added by itself; the PIT-11 sums and the advances paid come filled in by the KAS. The wizard
// is behind a login, so its screens are drawn (SCHEMAT), and the sums are named by what they are, not by box
// numbers: those move with each version of the form. On paper, the filled MF form (pit36-pdf.ts) does it too.
import type { IsoDate } from "@ksiegowosc/domain";
import type { DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { zl } from "./pit36-route";
import { type Guide, type MockPart, type StepCopy, plDate } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const EUS = "https://www.podatki.gov.pl/e-urzad-skarbowy/";
export const MF_PIT36 = "https://www.podatki.gov.pl/twoj-e-pit/pit-36-za-2025-rok/";
const SCHEMAT = "Schemat (to nie zrzut ekranu): wygląd w e-Urzędzie może być inny.";
const MONTHS = ["", "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });
const field = (c: StepCopy, mark = false): MockPart => ({ kind: "field", label: c.label, value: c.value, ...(mark ? { mark } : {}) });

/** The PDF in Dokumenty firmy: PIT-36-YYYY.pdf once it is the one to file, else PIT-36-YYYY-podglad.pdf. */
export const pit36PdfName = (year: number, ready = false) => `PIT-36-${year}${ready ? "" : "-podglad"}.pdf`;

/** What the year's PIT-36 still waits for (none: ready to file): December closed in the books (its PIT-5 is due on
 * 20 January, so from the 21st), no month guessed, and the PIT-11 of another payer (tax.json pit11From) read. */
export function pit36Missing(d: Pick<DryRun, "year" | "guessed" | "running" | "closedTo">, s: Pick<Settings, "pit11From" | "jobs">, today: IsoDate): string[] {
  const y = d.year, m: string[] = [], from = s.pit11From?.[y];
  if (today < `${y + 1}-01-21` || d.guessed || d.running || d.closedTo < `${y}-12`) m.push(`zamknięty grudzień ${y} (od 21 stycznia ${y + 1})`);
  if (from && !(s.jobs?.[y] ?? []).length) m.push(`PIT-11 od ${from} (płatnik wysyła go do końca lutego ${y + 1})`);
  return m;
}

/** The firm's micro account for PIT (the provider's account: accounting_settings.individual_tax_account_number), spaced. */
export function microAccount(account: any): string {
  const a = (Array.isArray(account) ? account[0] : account)?.accounting_settings?.individual_tax_account_number;
  const n = String(a ?? "").replace(/\D/g, "");
  return n.length === 26 ? `${n.slice(0, 2)} ${n.slice(2).replace(/(\d{4})(?=\d)/g, "$1 ")}` : "";
}

export function sendGuide(d: DryRun, opts: { pdf?: string; office?: string; account?: any }): Guide {
  const year = d.year, r = d.result, f = d.firm, due = `30 kwietnia ${year + 1}`, micro = microAccount(opts.account);
  const firm: StepCopy[] = [{ label: "Przychód z działalności", value: zl(f.income) }, { label: "Koszty uzyskania przychodu", value: zl(f.costs) },
    { label: "Dochód z działalności", value: zl(f.income - f.costs) }];
  const months: StepCopy[] = d.months.map((m) => ({ label: `Zaliczka należna: ${MONTHS[Number(m.period.slice(5, 7))]}`, value: zl(m.advance) }));
  const jobZus = d.jobs.reduce((t, j) => t + j.socialZus, 0);
  const cuts: StepCopy[] = [{ label: "Składki społeczne z firmy", value: zl(f.socialZus) },
    ...(jobZus ? [{ label: "Składki społeczne z PIT-11", value: zl(jobZus) }] : []),
    { label: "Składki społeczne razem (odliczenie)", value: zl(r.socialZus) }, ...(r.ikze ? [{ label: "Wpłaty na IKZE", value: zl(r.ikze) }] : [])];
  const result: StepCopy[] = [{ label: "Podstawa opodatkowania", value: zl(r.base) }, { label: "Podatek należny", value: zl(r.tax) },
    { label: "Zaliczki razem", value: zl(r.advances) },
    r.balance < 0 ? { label: "Nadpłata (zwrot)", value: zl(-r.balance) } : { label: "Do zapłaty", value: zl(r.balance) }];
  const jobs = d.jobs.flatMap((j): StepCopy[] => [{ label: `${j.payer}: przychód`, value: zl(j.pay) }, { label: `${j.payer}: koszty`, value: zl(j.costs) },
    { label: `${j.payer}: składki społeczne`, value: zl(j.socialZus) }, { label: `${j.payer}: zaliczka pobrana`, value: zl(j.advance) }]);
  return { label: "Krok po kroku", pages: [
    { title: "Zaloguj się do e-Urzędu Skarbowego", shot: "eus-start", links: [{ label: "Otwórz e-Urząd Skarbowy", url: EUS }], lines: [
      `Od 15 lutego do ${due}. Wysyłasz sam: biuro nie robi rocznego PIT w Twoim planie.`,
      "Zaloguj się przez login.gov.pl: mObywatel, profil zaufany albo bank.",
      "Na stronie głównej e-Urzędu wybierz kafelek „Twój e-PIT”."] },
    { title: "Wybierz PIT-36", lines: [SCHEMAT,
      `W Twoim e-PIT wybierz PIT-36 za ${year} (masz firmę na skali, więc nie PIT-37).`,
      "Rozliczenie: indywidualnie. Cel: złożenie zeznania."],
      mock: mock("e-Urząd Skarbowy > Twój e-PIT", { kind: "title", label: `Zeznania za ${year}` }, { kind: "button", label: "PIT-36", mark: true },
        { kind: "choice", label: "indywidualnie", on: true }) },
    ...(jobs.length ? [{ title: "PIT-11: sprawdź, co wpisał urząd", copies: jobs, lines: [
      "Urząd wpisał sam przychód z PIT-11 (umowa zlecenia). Porównaj go z naszym, który aplikacja wczytała z PIT-11.",
      "Gdy coś się różni, popraw na kwotę z PIT-11 od płatnika (to on jest źródłem)."],
      mock: mock("Twój e-PIT > Przychody", ...jobs.slice(0, 4).map((c, i) => field(c, i === 0))) }] : []),
    { title: "Działalność gospodarcza", copies: firm, lines: [
      "Tę część wpisujesz sam: urząd nie zna przychodów firmy.",
      "Dodaj pozarolniczą działalność gospodarczą (skala, KPiR) i wpisz przychód i koszty. Załącznik PIT/B doda się sam; udział: 100%.",
      `Kwoty są z KPiR za ${year} (${d.firstPeriod} do ${d.closedTo}).`],
      mock: mock("Twój e-PIT > Działalność gospodarcza", ...firm.map((c, i) => field(c, i < 2))) },
    { title: "Zaliczki z firmy", copies: [...months, { label: "Zaliczki z firmy razem", value: zl(f.advances) }], lines: [
      "Wpisz należną zaliczkę PIT-5 za każdy miesiąc (tyle, ile wyszło, nie ile przelałeś).",
      "Wpłaty urząd zna sam z mikrorachunku: gdy pokazuje inne, sprawdź przelewy."],
      mock: mock("Twój e-PIT > Zaliczki", ...months.slice(0, 6).map((c) => field(c))) },
    { title: "Odliczenia", copies: cuts, lines: [
      "Wpisz składki społeczne ZUS, które firma zapłaciła w roku. Te z PIT-11 urząd wpisał sam. Zdrowotna na skali nic nie odlicza.",
      ...(f.socialZus === 0 ? ["Z firmy 0 zł: przez ulgę na start nie płaciłeś składek społecznych."] : []),
      ...(r.ikze ? ["IKZE: wpisz wpłatę; e-PIT sam doda załącznik PIT/O."] : []),
      "1,5% podatku możesz przekazać organizacji pożytku publicznego (numer KRS). To nic nie kosztuje."],
      mock: mock("Twój e-PIT > Odliczenia", ...cuts.map((c, i) => field(c, i === 0))) },
    { title: "Sprawdź wynik", copies: result, lines: [
      "Na podglądzie zeznania znajdź te kwoty. Muszą być takie same jak tu.",
      "Inne? Nie wysyłaj: otwórz „Zobacz PIT-36 (podgląd)” w aplikacji i znajdź wiersz, który się różni."],
      mock: mock("Twój e-PIT > Podgląd", ...result.map((c, i) => field(c, i === result.length - 1))) },
    { title: "Wyślij", lines: [SCHEMAT,
      "Dotknij „Wyślij”. Po chwili dostaniesz UPO: pobierz je i zapisz (to dowód złożenia).",
      "Potem w aplikacji dotknij „Wysłałem PIT-36”: aplikacja zapisze dzień i przestanie przypominać."],
      mock: mock("Twój e-PIT", { kind: "button", label: "Wyślij", mark: true }, { kind: "text", label: "UPO: pobierz" }) },
    r.balance > 0
      ? { title: "Zapłać", copies: [{ label: "Kwota", value: zl(r.balance) }, ...(micro ? [{ label: "Mikrorachunek podatkowy", value: micro }] : []),
        { label: "Symbol formularza", value: "PIT36" }, { label: "Okres", value: `${String(year).slice(2)}R` }], lines: [
        `Dopłata ${zl(r.balance)} do ${due}, przelewem na mikrorachunek podatkowy (ten sam, co dla PIT-5).`,
        "Jako przelew podatkowy (w banku: „Przelew do US”): symbol PIT36, okres roczny."] }
      : { title: r.balance < 0 ? "Zwrot" : "Nic do zapłaty", lines: r.balance < 0 ? [
        `Urząd odda ${zl(-r.balance)} zwykle w 45 dni od wysłania przez Twój e-PIT.`,
        "W e-PIT sprawdź numer konta do zwrotu (konto osobiste)."] : ["Podatek równa się zaliczkom: nic nie płacisz i nic nie wraca."] },
    { title: "Bez e-Urzędu: na papierze", lines: [
      opts.pdf ? `PIT-36 z PIT/B na drukach MF jest gotowy: Dokumenty firmy > ${opts.pdf}.` : "PIT-36 na drukach MF: „Zobacz PIT-36 (podgląd)” > PDF.",
      `Wydrukuj, podpisz i zanieś albo wyślij poleconym do ${opts.office ?? "swojego urzędu skarbowego"} do ${due} (liczy się data nadania).`,
      "Prościej i szybciej jest jednak przez Twój e-PIT."] },
  ] };
}

/** The line of a sent PIT-36. */
export const filedLine = (year: number, day: string) => `PIT-36 za ${year} wysłany ${plDate(day)}.`;
