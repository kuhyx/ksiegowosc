// The "Krok po kroku" guides of "Odejście od biura" (leave-route.ts), one for each step still to do: photos of public
// pages (guide-pictures.ts SHOTS: the provider's help, e-Urząd Skarbowy, eZUS, KSeF) and schematic screens for what is
// behind a login. The names of the provider's menus come from the private provider.json ("menus").
import { type IsoDate, type Period, addMonths, periodOf } from "@ksiegowosc/domain";
import type { Confirms, GatePoint, MonthCheck } from "@ksiegowosc/test-month/gate";
import { type Guide, type MockPart, type Step, plDate } from "./steps";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";
import { article } from "./guide-pictures";

export interface LeaveFacts {
  points: GatePoint[]; months: MonthCheck[]; confirms: Confirms; today: IsoDate; firstYear: number;
  /** The step "PIT-36 za <first year>" (pit36-file.ts; none: no books or not on the scale). */
  pit36?: Step;
  /** tax.json "draFiledBy": "accountant" when the provider sends the DRA (so it holds a ZUS-PEL). */
  draByAccountant?: boolean;
}

export const PROVIDER_APP = PROVIDER.app;
const EUS = "https://www.podatki.gov.pl/e-urzad-skarbowy/";
const EZUS = "https://www.zus.pl/portal/logowanie.npi";
const KSEF = "https://ap.ksef.mf.gov.pl/";
const HELP_CANCEL = article("notice", "1007");
const MENUS = (PROVIDER as typeof PROVIDER & { menus?: Record<string, string> }).menus ?? {};
const menu = (name: string, example: string) => MENUS[name] ?? example;
const SCHEMAT = (where: string) => `Schemat (to nie zrzut ekranu): wygląd w ${where} może być inny.`;
const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });
const MONTHS = ["", "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
export const monthName = (p: Period) => `${MONTHS[Number(p.slice(5, 7))]} ${p.slice(0, 4)}`;
export const lastDay = (p: Period) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const term = (cmd: string, end: string) => mock("Terminal na komputerze", { kind: "text", label: `$ ${cmd}` }, { kind: "text", label: end, mark: true });

export function monthsGuide(): Guide {
  return { label: "Krok po kroku", pages: [
    { title: "Co sprawdza aplikacja", lines: [
      "Codziennie aplikacja bierze kopię danych z biura i liczy każdy zamknięty miesiąc po swojemu.",
      "Porównuje FA(3) każdej faktury, JPK, PIT-5, ZUS, DRA i KPiR z tym, co zrobiło biuro.",
      "Miesiąc jest czysty, gdy wszystko się zgadza. Potrzeba trzech czystych miesięcy z rzędu."],
      mock: mock("Kontrola > Odejście od biura", { kind: "title", label: "Miesiące obok biura" },
        { kind: "check", label: "2026-10: zgodny", on: true }, { kind: "check", label: "2026-11: RÓŻNICA", on: false, mark: true }) },
    { title: "Gdy miesiąc ma RÓŻNICĘ", lines: [
      "Dotknij ten miesiąc na dole ekranu Kontrola > Odejście od biura.",
      "Każdy wiersz pokazuje naszą kwotę i kwotę biura. Krzyżyk to wiersz, który się różni.",
      "Zapytaj biuro o ten wiersz albo popraw dane w aplikacji. Następna kopia z biura sprawdzi go znowu."] },
    { title: "Gdy miesiąc czeka na Ciebie", lines: [
      "„Czeka na ciebie” znaczy, że aplikacji brakuje Twojej danej, np. numeru PESEL do DRA.",
      "Opis miesiąca mówi, co dopisać i gdzie (zwykle w ~/.config/ksiegowosc/tax.json na komputerze).",
      "„Brak w biurze” to nie błąd: biuro jeszcze nie złożyło albo nie zapłaciło tej pozycji."] },
  ] };
}

export function cancelGuide(f: LeaveFacts): Guide {
  const m = periodOf(f.today);
  return { label: "Krok po kroku", pages: [
    { title: "Najpierw", lines: [
      "Kroki 1–5 muszą być zrobione: wtedy aplikacja liczy wszystko jak biuro, a firma ma własne konto.",
      `PIT-36 za ${f.firstYear} (krok 2) wysyłasz sam, nie biuro: aplikacja wypełni go z ksiąg, gdy przyjdzie PIT-11.`,
      "Aplikacja musi wysyłać faktury do prawdziwego KSeF: na komputerze „ksiegowosc go-live ksef” (pyta dwa razy i bierze token KSeF).",
      "Aplikacja nie wysyła jeszcze prawdziwego JPK (tylko na bramkę testową) ani PIT rocznego. Bez tego po odejściu od biura JPK_V7M wyślesz sam w e-Urzędzie Skarbowym."],
      copies: [{ label: "Polecenie: prawdziwy KSeF", value: "ksiegowosc go-live ksef" }], mock: term("ksiegowosc go-live ksef", "KSeF: prawdziwy") },
    { title: "Kiedy wypowiedzieć", links: [{ label: "Pomoc biura: okres wypowiedzenia", url: HELP_CANCEL }],
      mock: mock("Kalendarz", { kind: "text", label: `${monthName(m)}: wypowiedzenie, ostatni miesiąc biura` },
        { kind: "text", label: `do ${plDate(lastDay(addMonths(m, 1)))}: dostęp do biura`, mark: true }), lines: [
      "Wypowiedzenie trwa miesiąc i kończy się z końcem miesiąca.",
      `Miesiąc, w którym je złożysz, jest ostatnim, który biuro księguje i za który płacisz. Np. teraz: ${monthName(m)}.`,
      `Zwykle masz dostęp do biura jeszcze przez następny miesiąc (sprawdź w warunkach biura), a biuro składa deklaracje za ostatni miesiąc (np. do ${plDate(lastDay(addMonths(m, 1)))}).`,
      "Od pierwszego dnia po ostatnim księgowanym miesiącu księgę, PIT-5, JPK i DRA robisz już w aplikacji."] },
    { title: "Pobierz wszystko", lines: [
      "Po zamknięciu konta biura dane znikają. Zanim minie dostęp, weź ostatnią kopię i archiwum na komputerze.",
      "Jeśli biuro pozwala wydrukować dokumenty miesiąca, zapisz też te PDF-y do archiwum."],
      copies: [{ label: "Polecenie: kopia i archiwum", value: "bun tools/provider-export/src/cli.ts export && bun tools/provider-export/src/cli.ts archive" }],
      mock: term("bun tools/provider-export/src/cli.ts export && … archive", "archiwum gotowe") },
    { title: "Złóż wypowiedzenie", shot: "provider-cancel", links: [{ label: "Otwórz biuro", url: PROVIDER_APP }], lines: [
      "Zaloguj się na stronie biura.",
      "W ustawieniach konta znajdź swoje usługi i wybierz rezygnację."] },
    { title: "Ustawienia w biurze", lines: [SCHEMAT("biurze"), "Potem wróć tutaj i dotknij „Złożyłem wypowiedzenie”."],
      mock: mock(menu("cancelPath", "Biuro > Ustawienia"), { kind: "title", label: menu("cancelTitle", "Usługi") },
        { kind: "button", label: menu("cancelChange", "Zmień") }, { kind: "button", label: menu("cancelButton", "Zrezygnuj"), mark: true }) },
  ] };
}

/** What is left once the office is gone, a guide for each part. */
export function cleanupGuides(): Record<"upl1" | "pel" | "ksef" | "officeBank" | "cleaned", Guide> {
  const guide = (...pages: Guide["pages"]): Guide => ({ label: "Krok po kroku", pages });
  return { upl1: guide(
    { title: "Pełnomocnictwo w urzędzie skarbowym", shot: "eus-start", links: [{ label: "e-Urząd Skarbowy", url: EUS }], lines: [
      "Biuro wysyła deklaracje na podstawie pełnomocnictwa UPL-1. Po końcu umowy je odwołaj.",
      "Zaloguj się do e-Urzędu Skarbowego (mObywatel, profil zaufany albo bank)."] },
    { title: "Formularz OPL-1", lines: [
      "Pełnomocnictwa > Pełnomocnicy: sprawdź NIP biura.",
      "Dokumenty > Złóż dokument > wpisz OPL-1 > „Odwołuję pełnomocnictwo”, dzisiejsza data, wybierz pełnomocnika.",
      "Dalej > Podpisz i wyślij. Zapisz UPP (potwierdzenie złożenia).", SCHEMAT("e-Urzędzie Skarbowym")],
      mock: mock("e-Urząd Skarbowy > Dokumenty > Złóż dokument", { kind: "field", label: "Szukaj formularza", value: "OPL-1" },
        { kind: "choice", label: "Odwołuję pełnomocnictwo", on: true, mark: true }, { kind: "button", label: "Podpisz i wyślij" }) },
    { title: "Instrukcja biura", shot: "provider-opl1", lines: ["To samo krok po kroku w pomocy biura."] },
    ), pel: guide(
      { title: "Pełnomocnictwo w ZUS", shot: "ezus-start", links: [{ label: "eZUS", url: EZUS }], lines: [
        "Biuro wysyła Twoje DRA na podstawie pełnomocnictwa ZUS-PEL. Odwołaj je po ostatniej DRA od biura.",
        "Zaloguj się do eZUS. Pełnomocnictwo widać na stronie spraw płatnika."] },
      { title: "Odwołaj ZUS-PEL", lines: [SCHEMAT("eZUS"),
        "Potem usuń z ~/.config/ksiegowosc/tax.json wiersz \"draFiledBy\": wtedy aplikacja sama przygotuje i wyśle DRA."],
        mock: mock("eZUS > Sprawy płatnika > Pełnomocnictwa", { kind: "text", label: "ZUS-PEL: biuro rachunkowe" },
          { kind: "button", label: "Odwołaj pełnomocnictwo", mark: true }) },
    ), ksef: guide(
    { title: "Certyfikat biura w KSeF", shot: "ksef-start", links: [{ label: "Aplikacja Podatnika KSeF", url: KSEF }], lines: [
      "Biuro łączy się z KSeF własnym certyfikatem, zrobionym przez profil zaufany. Po odejściu go unieważnij.",
      "Najpierw sprawdź, że aplikacja wysyła już faktury do prawdziwego KSeF (ksiegowosc go-live status)."] },
    { title: "Unieważnij certyfikat", lines: [SCHEMAT("KSeF")],
      mock: mock("KSeF > Certyfikaty", { kind: "text", label: "Certyfikat: biuro" }, { kind: "button", label: "Unieważnij", mark: true }) },
    ), officeBank: guide(
    { title: "Konto bankowe biura", shot: "provider-bank-close", lines: [
      "Sprawdź w pomocy biura, jak zamknąć to konto i na jakich warunkach.",
      "Przygotuj numer nowego konta na resztę pieniędzy i zamknij wszystko, co jest powiązane ze starym."] },
    ), cleaned: guide(
    { title: "Konto w biurze", shot: "provider-close", lines: [
      "Na końcu, gdy masz już wszystkie pliki: w ustawieniach biura zamknij konto.",
      "To usuwa dane w biurze. Aplikacja trzyma swoje archiwum i kopie zapasowe.",
      "Gdy wszystko zrobione, wróć tutaj i dotknij „Zrobione”."] },
  ) };
}
