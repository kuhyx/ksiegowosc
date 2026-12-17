// "Krok po kroku" for steps 3 to 5 of the move to a firm account (bank-switch-route.ts): the note to the client,
// the read-only bank link (tools/bank `ksiegowosc bank link`, Enable Banking, docs/bank.md) and the new account on
// The provider's invoices (the provider's help, read on 2026-12-12: Ustawienia > Faktury > Konta bankowe > "dodaj nowe konto",
// then "Edytuj" > "Ustaw jako konto domyślne"; photos in guide-pictures.ts SHOTS; the phone app, seen 12-13.12.2026: Start >
// the person key at the top > Ustawienia > Faktury: "Numer konta na fakturze" > Konta bankowe > "Dodaj nowe konto" > Nazwa
// banku, Numer konta, "Ustaw jako konto domyślne", "Zapisz"). Screens behind a login are schematic.
import type { BankGuideFacts } from "./mbank-form-pages";
import type { Guide, GuidePage, MockPart } from "./steps";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";

const SCHEMAT = (where: string) => `Schemat (to nie zrzut ekranu): wygląd w ${where} może być inny.`;
const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });
const provider = (screen: string, ...parts: MockPart[]) => ({ ...mock(screen, ...parts), look: "provider" as const });
const app = (part: MockPart) => mock("Aplikacja > Zmiana konta firmowego", part);
const term = (end: string) => mock("Terminal na komputerze", { kind: "text", label: `$ ${LINK_CMD}` }, { kind: "text", label: end, mark: true });
export const LINK_CMD = "ksiegowosc bank unlink mBank && ksiegowosc bank link";
const PROVIDER_APP = PROVIDER.app;

/** The note to whoever pays the invoices (its text is the step's copy key). */
export function clientGuide(acc: string): Guide {
  return { label: "Krok po kroku", pages: [
    { title: "Skopiuj wiadomość", mock: app({ kind: "button", label: "Wiadomość do klienta (po angielsku)", mark: true }), lines: [
      "Dotknij „Wiadomość do klienta (po angielsku)” w tym kroku: tekst trafi do schowka.",
      "Ma nowy IBAN, nazwę banku i SWIFT, po angielsku, bo klient płaci z zagranicy."] },
    { title: "Wyślij ją klientowi", lines: [
      "Otwórz pocztę, nowy e-mail do osoby, która płaci Twoje faktury, i wklej tekst.",
      "Temat może być: New bank account for invoices."],
      mock: mock("Poczta > Nowa wiadomość", { kind: "field", label: "Do", value: "osoba, która płaci faktury" },
        { kind: "field", label: "Temat", value: "New bank account for invoices" },
        { kind: "text", label: acc ? `IBAN: PL${acc.replace(/\s/g, "")}` : "IBAN: nowe konto z kroku 1", mark: true },
        { kind: "button", label: "Wyślij" }) },
    { title: "Potem", mock: app({ kind: "button", label: "Wysłałem", mark: true }), lines: ["Wróć tutaj i dotknij „Wysłałem”. Aplikacja zapisze dzień.",
      "Do czasu, aż klient zmieni konto, pieniądze dalej przychodzą na stare konto biura: nie zamykaj go jeszcze."] },
  ] };
}

/** The read-only link of the new account, made once on the PC. */
export function linkGuide(): Guide {
  return { label: "Krok po kroku", pages: [
    { title: "Na komputerze", lines: [
      "Skopiuj polecenie i uruchom je w terminalu. Odłącza stare połączenie i zaczyna nowe.",
      "Połączenie jest tylko do odczytu: aplikacja widzi saldo i wpłaty, nie może zrobić przelewu."],
      copies: [{ label: "Polecenie", value: LINK_CMD }],
      mock: mock("Terminal na komputerze", { kind: "text", label: `$ ${LINK_CMD}` }, { kind: "text", label: "Otwieram stronę mBanku…", mark: true }) },
    { title: "Zaloguj się do mBanku", lines: [SCHEMAT("mBanku"),
      "Przeglądarka otworzy logowanie mBanku. Zaloguj się jak zwykle i wybierz nowe konto firmowe.",
      "Aplikacja mBanku na telefonie poprosi o potwierdzenie: potwierdź."],
      mock: mock("mBank > Zgoda na dostęp do konta", { kind: "check", label: "mBiznes konto Standard", on: true },
        { kind: "text", label: "Dostęp: saldo i historia, tylko odczyt" }, { kind: "button", label: "Akceptuj", mark: true }) },
    { title: "Gotowe", mock: term("Połączono: mBank, tylko odczyt"), lines: [
      "Terminal napisze, że konto jest połączone. Ten krok odhaczy się sam.",
      "Dostęp trwa do 180 dni; 14 dni przed końcem aplikacja przypomni, żeby uruchomić „ksiegowosc bank link” znowu."] },
  ] };
}

const PAY: Record<string, string> = { transfer: "Przelew", cash: "Gotówka", card: "Karta" };
const rows = (...labels: string[]): MockPart[] => labels.map((label) => ({ kind: "row", label }));

/** The way to Konta bankowe in the provider's phone app (seen 13.12.2026): Start, your account, Ustawienia, each filled from
 * the books: the firm's name and address, the provider's plan, and the newest invoice's days to pay, way to pay and account. */
function phoneWay(now: { account?: string; term?: number; method?: string }, o: Pick<BankGuideFacts, "name" | "address" | "plan">): GuidePage[] {
  const end = now.account ? `****${now.account.slice(-4)}` : undefined, pay = now.method ? PAY[now.method] ?? now.method : undefined;
  const at = (label: string, value?: string): MockPart => ({ kind: "row", label, ...(value ? { value } : {}) });
  return [
    { title: "Albo w aplikacji biura", lines: [
      "Na telefonie otwórz aplikację biura, ekran Start.",
      "Dotknij ikonę osoby w lewym górnym rogu (w czerwonej ramce), nie „Konto” na dole.", SCHEMAT("aplikacji biura")],
      mock: provider("Biuro", { kind: "avatar", label: "Twoje konto", mark: true },
        ...["Dodaj koszt", "Nowa faktura", "Przelew", "Statystyki"].map((label): MockPart => ({ kind: "tile", label })),
        ...["Start", "Przychody", "Koszty", "Księgowość", "Konto"].map((label, i): MockPart => ({ kind: "tab", label, on: i === 0 }))) },
    { title: "Twoje konto", lines: [
      `Na górze ${o.name ? "Twoja firma i adres" : "firma i jej adres"}, pod nimi plan biura.`,
      "Na dole listy dotknij „Ustawienia”.", SCHEMAT("aplikacji biura")],
      mock: provider("", ...(o.name ? [{ kind: "title" as const, label: o.name }] : []),
        ...(o.address ?? "").split(/,\s*/).filter(Boolean).map((label): MockPart => ({ kind: "text", label })),
        { kind: "card", label: o.plan?.name ?? "Twój plan w biurze", ...(o.plan ? { value: `Plan opłacony do: ${o.plan.until}` } : {}) },
        { kind: "button", label: "Opłać plan" },
        ...rows("Usługi dodatkowe", "Statystyki", "Mobilna autoryzacja", "Dokumenty", "Polecaj biuro i zarabiaj", "Wsparcie biura", "Pomoc"),
        { kind: "row", label: "Ustawienia", mark: true }) },
    { title: "Ustawienia", lines: [
      `W części Faktury dotknij „Numer konta na fakturze”${end ? ` (obok końcówka obecnego konta: ${end})` : ""}.`,
      "Otworzy się ekran „Konta bankowe”.", SCHEMAT("aplikacji biura")],
      mock: provider("Ustawienia", { kind: "section", label: "Faktury" }, at("Termin płatności", now.term !== undefined ? `${now.term} dni` : undefined),
        { ...at("Numer konta na fakturze", end), mark: true }, at("Domyślny sposób zapłaty", pay), at("Integracja z KSeF"),
        { kind: "section", label: "Finanse" }, ...rows("Połącz konto z innego banku", "Ustawienia bankowości")) },
  ];
}

/** The new account on the provider's invoices, as the default one; `acc` (spaced, when known) to copy into the app; `now`,
 * the newest invoice: its account and bank, drawn as the provider's default account, its days and way to pay; `o`, the firm
 * and the provider's plan for the phone app's account screen. */
export function invoiceAccountGuide(acc = "", now: { account?: string; bank?: string; term?: number; method?: string } = {},
  o: Pick<BankGuideFacts, "name" | "address" | "plan"> = {}): Guide {
  const old = now.account ? `PL${now.account.slice(0, 2)} ${now.account.slice(2).replace(/(.{4})/g, "$1 ").trim()}` : "obecne konto z faktur";
  return { label: "Krok po kroku", pages: [
    { title: "Dodaj konto w biurze", shot: "provider-bank-add", links: [{ label: "Otwórz biuro", url: PROVIDER_APP }], lines: [
      "Na stronie biura: Ustawienia > Faktury > Konta bankowe > „dodaj nowe konto”.",
      "Wpisz: nazwa banku mBank, numer konta (kopiuj w tym kroku), waluta PLN, SWIFT BREXPLPW. Potwierdź hasłem do biura."] },
    { title: "Ustaw je jako domyślne", shot: "provider-bank-default", lines: [
      "W tej samej tabeli przy nowym koncie: „Edytuj” > „Ustaw jako konto domyślne”.",
      "Od teraz każda nowa faktura podaje to konto."] },
    ...phoneWay(now, o),
    { title: "Konta bankowe", lines: [
      "Na górze jest „Dodaj nowe konto”, pod nim obecne konto domyślne (Biuro, UniCredit).",
      "Dotknij „Dodaj nowe konto” (w czerwonej ramce).", SCHEMAT("aplikacji biura")],
      mock: provider("Konta bankowe", { kind: "add", label: "Dodaj nowe konto", mark: true }, { kind: "section", label: "Konto domyślne" },
        { kind: "card", label: now.bank ?? "Provider usługi bankowe od UniCredit", value: old }) },
    { title: "Dane konta", ...(acc ? { copies: [{ label: "Numer konta", value: acc }] } : {}), lines: [
      "Pola są puste: Nazwa banku: mBank. Numer konta: kopiuj poniżej.",
      "Przełącznik „Ustaw jako konto domyślne” jest wyłączony: włącz go i dotknij „Zapisz” na dole.", SCHEMAT("aplikacji biura")],
      mock: provider("Dane konta", { kind: "field", label: "Nazwa banku", value: "mBank" }, { kind: "field", label: "Numer konta", value: acc },
        { kind: "toggle", label: "Ustaw jako konto domyślne", on: true, mark: true }, { kind: "button", label: "Zapisz" }) },
    { title: "Potem", mock: app({ kind: "check", label: "Faktury z nowym kontem (Biuro)", on: true, mark: true }), lines: ["Nic więcej: kopia z biura przychodzi codziennie o 8:00.",
      "Krok odhaczy się sam, gdy najnowsza faktura pokaże nowe konto."] },
  ] };
}
