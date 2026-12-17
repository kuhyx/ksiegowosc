// "Krok po kroku" for the year-end step "Forma opodatkowania": ryczałt from next year by a change of the CEIDG
// entry (art. 9 ust. 1 i 1c ustawy o ryczałcie). The labels follow the CEIDG-1 instruction of 22.10.2026 (field 16
// "Oświadczenie o formie opłacania podatku dochodowego", "Data powstania zmiany") and the MRiT note on the change;
// the screens after the login are schematic (no photo there), the first two are photos (guide-pictures.ts).
import type { IsoDate } from "@ksiegowosc/domain";
import type { Guide, GuidePage, MockPart } from "./steps";
import { plDate } from "./steps";

export const CEIDG_CHANGE = "https://www.biznes.gov.pl/pl/e-uslugi/00_0737_00";
/** mBank's terms for firm accounts from 5.11.2026 (data/sources/mbank-regulamin-rachunkow-dla-firm-2026-11-05.txt). */
export const MBANK_TERMS = "https://www.mbank.pl/pdf/firmy/konta/regulamin-rachunkow-dla-firm-obowiazuje-od-5-11-2026.pdf";
const SCHEMAT = "Schemat (to nie zrzut ekranu): nazwy pól jak we wniosku CEIDG-1, wygląd może być inny.";

const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });
const SCHEMAT_MBANK = "Schemat (to nie zrzut ekranu): wygląd w mBanku może być inny.";
/** mBank's helpline for firms (mbank.pl/kontakt/firmy, read 13.12.2026). */
export const MLINIA = "783 300 800 (z zagranicy +48 42 6 300 800)";

/** After the change to ryczałt: tell mBank, whose terms for firm accounts (ch. 15 pt 1 g) ask you to report a change of
 * the "forma rozliczania się z urzędem skarbowym": the place in its online banking, the field, or the chat and mLinia. */
export function mbankBooksPages(year: number): GuidePage[] {
  const note = `Dzień dobry, od 1 stycznia ${year} moja firma rozlicza się ryczałtem od przychodów ewidencjonowanych `
    + "(było: zasady ogólne, KPiR). Proszę zmienić w danych firmy rodzaj prowadzonej księgowości na „Ryczałt ewidencjonowany”.";
  return [
    { title: "Powiedz mBankowi", links: [{ label: "Regulamin rachunków dla firm (mBank), rozdz. 15", url: MBANK_TERMS }], lines: [
      "Konto firmowe w mBanku? Regulamin (rozdz. 15 pkt 1 lit. g) każe zgłosić zmianę formy rozliczania się z urzędem skarbowym.",
      "Zaloguj się do mBanku na komputerze i przełącz się na profil firmowy. Potem Pomoc > Załatw swoje sprawy > Zmień dane.", SCHEMAT_MBANK],
      mock: mock("mBank (profil firmowy) > Pomoc", { kind: "title", label: "Załatw swoje sprawy" }, { kind: "button", label: "Zmień dane", mark: true }) },
    { title: "Rodzaj księgowości", lines: [
      "W danych firmy: rodzaj prowadzonej księgowości „Ryczałt ewidencjonowany” (było: „Książka przychodów i rozchodów”).",
      "Zapisz i potwierdź w aplikacji mBanku. Inne dane zostaw.", SCHEMAT_MBANK],
      mock: mock("Zmień dane firmy", { kind: "title", label: "Dane firmy" },
        { kind: "field", label: "Rodzaj prowadzonej księgowości", value: "Ryczałt ewidencjonowany", mark: true },
        { kind: "button", label: "Zapisz" }) },
    { title: "Nie ma tego pola?", copies: [{ label: "Wiadomość do mBanku", value: note }], lines: [
      "Napisz na czacie (w aplikacji mBanku albo w serwisie: ikona czatu) i wklej wiadomość poniżej.",
      `Albo zadzwoń na mLinię dla firm: ${MLINIA}. Bank nie przyjmuje takich spraw e-mailem.`, SCHEMAT_MBANK],
      mock: mock("mBank > Czat", { kind: "field", label: "Wiadomość", value: note }, { kind: "button", label: "Wyślij", mark: true }) },
  ];
}

export function ryczaltGuide(next: number, due: IsoDate): Guide {
  const day = `01-01-${next}`;
  return {
    label: "Krok po kroku",
    pages: [
      { title: "Kiedy", lines: [
        `Między 1 stycznia a ${plDate(due)}. Najlepiej w styczniu, zanim wystawisz fakturę za styczeń.`,
        `Nie wcześniej: CEIDG nie przyjmie daty zmiany z przyszłości, więc w grudniu wniosku z datą ${day} nie wyślesz.`,
        "Zajmie to ok. 10 minut. Potrzebny jest mObywatel albo bank (logowanie) i Profil Zaufany (podpis).",
        "Wygodniej na komputerze: kod QR zeskanujesz telefonem." ] },
      { title: "Otwórz wniosek", shot: "ceidg-start", links: [{ label: "Zmień dane firmy w CEIDG", url: CEIDG_CHANGE }],
        lines: ["Otwórz stronę „Zmień dane firmy w CEIDG” na biznes.gov.pl i kliknij ROZPOCZNIJ (w czerwonej ramce)."] },
      { title: "Zaloguj się", shot: "ceidg-login",
        lines: ["Na komputerze wybierz „Aplikacja mObywatel” i zeskanuj kod QR w mObywatelu na telefonie.",
          "Na telefonie wygodniej: „Bankowość elektroniczna” i Twój bank."] },
      { title: "Wybierz firmę", lines: ["Wybierz swoją firmę (profil przedsiębiorcy) i kliknij Dalej.", SCHEMAT],
        mock: mock("Wybierz profil", { kind: "choice", label: "Twoja firma (NIP)", on: true, mark: true }, { kind: "button", label: "Dalej" }) },
      { title: "Rodzaj wniosku i data", copies: [{ label: "Data powstania zmiany", value: day }],
        lines: ["Rodzaj wniosku: „Wniosek o zmianę wpisu w CEIDG”.",
          `Data powstania zmiany: ${day}, dzień, od którego płacisz ryczałt. Tej daty nie da się potem poprawić.`, SCHEMAT],
        mock: mock("Wniosek o zmianę wpisu w CEIDG", { kind: "choice", label: "Wniosek o zmianę wpisu w CEIDG", on: true },
          { kind: "field", label: "Data powstania zmiany", value: day, mark: true }, { kind: "button", label: "Dalej" }) },
      { title: "Co zmieniasz", lines: ["Zaznacz tylko zmianę formy opodatkowania (sekcja Podatki). Nic poza tym.", SCHEMAT],
        mock: mock("Zakres zmian", { kind: "check", label: "Wybór formy opodatkowania", on: true, mark: true },
          { kind: "check", label: "Adresy, kody PKD, dane kontaktowe" }, { kind: "button", label: "Dalej" }) },
      { title: "Ryczałt", lines: [
        "W polu 16 „Oświadczenie o formie opłacania podatku dochodowego” zaznacz „Ryczałt od przychodów ewidencjonowanych”.",
        "To zarazem rezygnacja ze skali. Stawki (12% dla programowania) nie wpisujesz: wynika z rodzaju pracy.", SCHEMAT],
        mock: mock("16. Oświadczenie o formie opłacania podatku dochodowego", { kind: "choice", label: "Na zasadach ogólnych" },
          { kind: "choice", label: "Podatek liniowy" }, { kind: "choice", label: "Ryczałt od przychodów ewidencjonowanych", on: true, mark: true }) },
      { title: "Reszty nie ruszaj", lines: [
        "Urząd skarbowy (pole 15) i „Prowadzenie dokumentacji rachunkowej” (pole 18) zostają jak są: ewidencję prowadzi biuro.",
        "Na stronie podsumowania sprawdź, że zmienia się tylko forma opodatkowania."] },
      { title: "Podpisz i wyślij", lines: [
        "Podpisz wniosek Profilem Zaufanym (albo podpisem kwalifikowanym), a potem kliknij Wyślij.",
        "Sam podpis nie wystarczy: niewysłany wniosek nic nie zmienia.", SCHEMAT],
        mock: mock("Podsumowanie", { kind: "button", label: "Podpisz Profilem Zaufanym" }, { kind: "button", label: "Wyślij", mark: true }) },
      { title: "Potem", lines: [
        "Przyjdzie e-mail, a w „Moja firma” na biznes.gov.pl czeka UPO (dowód, że wysłałeś w terminie). Zachowaj je.",
        "Gdy CEIDG napisze „Wniosek poprawnie przyjęty przez CEIDG”, urząd skarbowy wie o tym sam.",
        "Napisz do biura, że od 1 stycznia rozliczasz ryczałt 12% (robi to e-mail do księgowej z tej listy)."] },
      ...mbankBooksPages(next),
    ],
  };
}
