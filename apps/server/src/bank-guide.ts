// "Krok po kroku" for the first two steps of the move to a firm account (bank-switch-route.ts). mBank: an
// mBiznes konto Standard. A customer who already has a private account there takes the "Tak, jestem" path of mBank's
// form, then the usual login. With the promotion "Rozwijaj firmę z płatnościami od mBanku – edycja 2" while the
// firm may join it (its rules: applied for 1.12.2026–31.03.2027, a firm at most 12 months old from its CEIDG start
// day, no mBank account on its NIP yet, the contract signed within 30 days; then 24 months at 0 zł). CEIDG: the
// account in field 22.1 "Rachunek firmowy" of a change of the entry (the CEIDG-1 instruction of 22.10.2026; 7 days
// to report it, the day of the change not in the future). Screens behind a login are schematic.
import type { IsoDate } from "@ksiegowosc/domain";
import { type BankGuideFacts, SCHEMAT, formPages, mbankMock } from "./mbank-form-pages";
import { CEIDG_CHANGE } from "./ryczalt-guide";
import type { Guide, GuidePage, MockPart } from "./steps";
import { plDate } from "./steps";

export { type BankGuideFacts, turnoverRange } from "./mbank-form-pages";

export const MBANK_FORM = "https://form.mbank.pl/app/f_rachunki/index.htm?startupProm=S&option=mbank&sprzedawca=www_button1";
export const PROMO_RULES = "https://www.mbank.pl/pdf/firmy/promocje/rozwijaj-firme-z-platnosciami-od-mBanku-edycja-2-01-12-26-31-03-27.pdf";
const PROMO = { from: "2026-12-01", to: "2027-03-31" };
const SCHEMAT_CEIDG = "Schemat (to nie zrzut ekranu): nazwy pól jak we wniosku CEIDG-1, wygląd może być inny.";

const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });

/** The last day you may still apply in the promotion, or none: it runs from 1.12.2026 to 31.03.2027, for a firm
 * at most 12 months old (counted from its start day in CEIDG). */
export function promoUntil(today: IsoDate, firmStart?: string): IsoDate | undefined {
  if (!firmStart || today < PROMO.from || today > PROMO.to) return undefined;
  const d = new Date(`${firmStart}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  d.setUTCDate(d.getUTCDate() - 1);
  const old = d.toISOString().slice(0, 10) as IsoDate;
  if (today > old) return undefined;
  return old < PROMO.to ? old : PROMO.to as IsoDate;
}

function pricePage(o: BankGuideFacts): GuidePage {
  const until = o.today && promoUntil(o.today, o.firmStart);
  if (!until) return { title: "Opłaty", lines: [
    "Konto: 0 zł w miesiącu z przelewem do ZUS, inaczej 19 zł. Przelewy do ZUS i US: 0 zł.",
    "Inne przelewy przez internet: 1,5 zł. Karta: 5 zł miesięcznie (także nieużywana).",
    "Zajrzyj na stronę mBanku: może jest nowa promocja dla firm."] };
  return { title: "Promocja do " + plDate(until), links: [{ label: "Regulamin promocji (PDF)", url: PROMO_RULES }], lines: [
    `Firma działa od ${plDate(o.firmStart!)}, więc łapie się na promocję „Rozwijaj firmę z płatnościami od mBanku – edycja 2”.`,
    "Przez 24 miesiące: konto za 0 zł bez warunków, przelewy przez internet (także SEPA) za 0 zł, pierwsza karta za 0 zł.",
    "Potem konto za 0 zł w miesiącu z przelewem do ZUS albo z wpływami od 1000 zł, inaczej 19 zł.",
    `Złóż wniosek do ${plDate(until)} przyciskiem z następnej strony, a umowę podpisz w ciągu 30 dni.`,
    "Warunek: w mBanku nie ma jeszcze konta na NIP firmy. Prywatne konto w mBanku nie przeszkadza."] };
}

/** Step 1: open the mBiznes konto Standard (here: the path for someone who is an mBank customer), then give the app its number. */
export function mbankGuide(o: BankGuideFacts = {}): Guide {
  return {
    label: "Krok po kroku",
    pages: [
      pricePage(o),
      { title: "Otwórz wniosek", shot: "mbank-start", links: [{ label: "Wniosek o konto firmowe (mBank)", url: MBANK_FORM }], lines: [
        "Otwórz wniosek przyciskiem poniżej. Jeśli masz już konto w mBanku, na pytanie „Czy jesteś już w mBanku?” zaznacz „Tak, jestem”.",
        "Kliknij wtedy „zaloguj się” (w czerwonej ramce), zaloguj się i potwierdź w aplikacji mBanku.",
        "Wygodniej na komputerze: wniosek ma kilka stron."] },
      ...formPages(o),
      { title: "Karta i dodatki", lines: [
        "Karta: wystarczy jedna (w promocji pierwsza jest za 0 zł). Nie chcesz karty? Też możesz.",
        "Nie zaznaczaj kredytu, debetu ani zmiany taryfy: w promocji zabierają warunki promocyjne.",
        "mKsięgowość i mOrganizer finansów są potem płatne (pakiet od 229 zł netto). Jeśli księgowość prowadzisz gdzie indziej, są zbędne.", SCHEMAT],
        mock: mbankMock(undefined, { kind: "section", label: "Produkty dodatkowe" }, { kind: "check", label: "Karta debetowa", on: true },
          { kind: "check", label: "Kredyt lub limit w koncie" }, { kind: "check", label: "mKsięgowość / mOrganizer finansów" },
          { kind: "button", label: "dalej", mark: true }, { kind: "button", label: "cofnij", on: true }) },
      { title: "Umowa", lines: [
        "Przeczytaj umowę i cennik w PDF, zaznacz zgody i potwierdź w aplikacji mBanku albo kodem SMS.",
        "Zgoda na wiadomości od banku: nieobowiązkowa. W promocji przez nią przychodzi kod na paliwo BP.",
        "Konto działa po kilku minutach.", SCHEMAT],
        mock: mbankMock(undefined, { kind: "section", label: "Podsumowanie" }, { kind: "check", label: "Zapoznałem się z umową i cennikiem", on: true },
          { kind: "button", label: "Potwierdź w aplikacji", mark: true }) },
      { title: "Numer konta", mock: mock("Aplikacja > Zmiana konta firmowego", { kind: "field", label: "Numer nowego konta (26 cyfr)", value: "61 1140 2004 …" },
        { kind: "button", label: "Wpisz numer nowego konta", mark: true }), lines: [
        "Konto firmowe widać w tym samym logowaniu: w aplikacji przełącz się na profil firmowy.",
        "Skopiuj numer konta (26 cyfr), wróć tutaj i dotknij „Wpisz numer nowego konta”.",
        "Aplikacja sprawdzi numer i przygotuje resztę: CEIDG, wiadomość do klienta, biuro."] },
    ],
  };
}

/** Step 2: the new account in CEIDG (field 22.1), so the VAT white list shows it. */
export function ceidgAccountGuide(account?: string, today?: IsoDate): Guide {
  const day = today ? `${today.slice(8, 10)}-${today.slice(5, 7)}-${today.slice(0, 4)}` : "";
  return {
    label: "Krok po kroku",
    pages: [
      { title: "Kiedy", lines: [
        "Do 7 dni od otwarcia konta. Zajmie to ok. 10 minut.",
        "Potrzebny jest mObywatel albo bank (logowanie) i Profil Zaufany (podpis).",
        "Wygodniej na komputerze: kod QR zeskanujesz telefonem."] },
      { title: "Otwórz wniosek", shot: "ceidg-start", links: [{ label: "Zmień dane firmy w CEIDG", url: CEIDG_CHANGE }],
        lines: ["Otwórz stronę „Zmień dane firmy w CEIDG” na biznes.gov.pl i kliknij ROZPOCZNIJ (w czerwonej ramce)."] },
      { title: "Zaloguj się", shot: "ceidg-login", lines: [
        "Na komputerze wybierz „Aplikacja mObywatel” i zeskanuj kod QR w mObywatelu na telefonie.",
        "Możesz też wybrać „Bankowość elektroniczna” i mBank."] },
      { title: "Rodzaj wniosku i data", ...(day ? { copies: [{ label: "Data powstania zmiany", value: day }] } : {}), lines: [
        "Wybierz firmę, potem „Wniosek o zmianę wpisu w CEIDG”.",
        "Data powstania zmiany: dzień otwarcia konta (albo dzisiejszy). Nie może być z przyszłości.", SCHEMAT_CEIDG],
        mock: mock("Wniosek o zmianę wpisu w CEIDG", { kind: "choice", label: "Wniosek o zmianę wpisu w CEIDG", on: true },
          { kind: "field", label: "Data powstania zmiany", value: day, mark: true }, { kind: "button", label: "Dalej" }) },
      { title: "Rachunek firmowy", ...(account ? { copies: [{ label: "Numer rachunku (same cyfry)", value: account }] } : {}), lines: [
        "Zaznacz zmianę rachunków bankowych. W polu 22.1 „Rachunek firmowy” dodaj nowe konto.",
        "Kraj: Polska. Numer rachunku: same cyfry, bez spacji i bez PL. Waluta: PLN. SWIFT zostaw pusty.",
        "Zaznacz „Rachunek, na który dokonywany będzie zwrot podatku”.",
        "Konto biura zostaw, dopóki go używasz. Zamknięcie zgłosisz tak samo, później.", SCHEMAT_CEIDG],
        mock: mock("22.1. Rachunek firmowy", { kind: "field", label: "Kraj", value: "Polska" },
          { kind: "field", label: "Numer rachunku", value: account ?? "", mark: true }, { kind: "field", label: "Waluta", value: "PLN" },
          { kind: "check", label: "Rachunek, na który dokonywany będzie zwrot podatku", on: true }) },
      { title: "Podpisz i wyślij", lines: [
        "Na podsumowaniu sprawdź, że zmienia się tylko rachunek. Podpisz Profilem Zaufanym i kliknij Wyślij.",
        "Sam podpis nie wystarczy: niewysłany wniosek nic nie zmienia.", SCHEMAT_CEIDG],
        mock: mock("Podsumowanie", { kind: "button", label: "Podpisz Profilem Zaufanym" }, { kind: "button", label: "Wyślij", mark: true }) },
      { title: "Potem", mock: mock("Wykaz podatników VAT (biała lista)", { kind: "text", label: "Konto widoczne po 1–3 dniach" },
        { kind: "check", label: "Konto w CEIDG (biała lista VAT)", on: true, mark: true }), lines: [
        "CEIDG przekaże numer urzędowi skarbowemu. Biała lista pokaże go po 1–3 dniach.",
        "Aplikacja sprawdza listę sama i odhaczy ten krok."] },
    ],
  };
}
