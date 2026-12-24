// "Krok po kroku" for steps 3 to 5 of the move to a firm account (bank-switch-route.ts): the note to the client,
// the read-only bank link (tools/bank `ksiegowosc bank link`, Enable Banking, docs/bank.md) and the new account on
// the provider's invoices, on the web and in the provider's phone app (photos in guide-pictures.ts SHOTS). The names
// of its menus come from BANK_MENU below. Screens behind a login are schematic.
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

/** The names in the provider's menus, on the way to the bank account of its invoices. */
export interface BankMenu {
  /** The web app's path to the accounts. */
  web: string;
  add: string; edit: string; setDefault: string; save: string;
  /** The phone app: what to tap on Start for your account, the tiles and tabs of Start, the rows of your account. */
  profile: string; tiles: string[]; tabs: string[]; account: string[];
  /** Then the settings, its part with the invoices, the row of the account, the accounts screen and its heading. */
  settings: string; section: string; row: string; screen: string; current: string;
}

/** The PC's own setting, as "articles" and "marks" are (guide-pictures.ts): provider.json "bankMenu". Without it,
 * made-up names. */
export const BANK_MENU: BankMenu = {
  web: "Ustawienia > Rachunki", add: "Dodaj konto", edit: "Zmień", setDefault: "Ustaw jako domyślne", save: "Zapisz",
  profile: "ikonę profilu", tiles: ["Nowa faktura"], tabs: ["Start", "Faktury", "Profil"], account: ["Pomoc"],
  settings: "Ustawienia", section: "Faktury", row: "Konto na fakturach", screen: "Rachunki", current: "Aktualne konto",
  ...(PROVIDER as typeof PROVIDER & { bankMenu?: Partial<BankMenu> }).bankMenu,
};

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

/** The way to the accounts in the provider's phone app: Start, your account, the settings, each filled from the
 * books: the firm's name and address, the provider's plan, and the newest invoice's days to pay, way to pay and account. */
function phoneWay(now: { account?: string; term?: number; method?: string }, o: Pick<BankGuideFacts, "name" | "address" | "plan">): GuidePage[] {
  const end = now.account ? `****${now.account.slice(-4)}` : undefined, pay = now.method ? PAY[now.method] ?? now.method : undefined;
  const at = (label: string, value?: string): MockPart => ({ kind: "row", label, ...(value ? { value } : {}) });
  const m = BANK_MENU;
  return [
    { title: "Albo w aplikacji biura", lines: [
      "Na telefonie otwórz aplikację biura, ekran Start.",
      `Dotknij ${m.profile} (w czerwonej ramce).`, SCHEMAT("aplikacji biura")],
      mock: provider("Biuro", { kind: "avatar", label: "Twoje konto", mark: true },
        ...m.tiles.map((label): MockPart => ({ kind: "tile", label })),
        ...m.tabs.map((label, i): MockPart => ({ kind: "tab", label, on: i === 0 }))) },
    { title: "Twoje konto", lines: [
      `Na górze ${o.name ? "Twoja firma i adres" : "firma i jej adres"}, pod nimi plan biura.`,
      `Na dole listy dotknij „${m.settings}”.`, SCHEMAT("aplikacji biura")],
      mock: provider("", ...(o.name ? [{ kind: "title" as const, label: o.name }] : []),
        ...(o.address ?? "").split(/,\s*/).filter(Boolean).map((label): MockPart => ({ kind: "text", label })),
        { kind: "card", label: o.plan?.name ?? "Twój plan w biurze", ...(o.plan ? { value: `Plan opłacony do: ${o.plan.until}` } : {}) },
        ...rows(...m.account),
        { kind: "row", label: m.settings, mark: true }) },
    { title: m.settings, lines: [
      `W części ${m.section} dotknij „${m.row}”${end ? ` (obok końcówka obecnego konta: ${end})` : ""}.`,
      `Otworzy się ekran „${m.screen}”.`, SCHEMAT("aplikacji biura")],
      mock: provider(m.settings, { kind: "section", label: m.section }, at("Termin płatności", now.term !== undefined ? `${now.term} dni` : undefined),
        { ...at(m.row, end), mark: true }, at("Sposób zapłaty", pay)) },
  ];
}

/** The new account on the provider's invoices, as the default one; `acc` (spaced, when known) to copy into the app; `now`,
 * the newest invoice: its account and bank, drawn as the provider's default account, its days and way to pay; `o`, the firm
 * and the provider's plan for the phone app's account screen. */
export function invoiceAccountGuide(acc = "", now: { account?: string; bank?: string; term?: number; method?: string } = {},
  o: Pick<BankGuideFacts, "name" | "address" | "plan"> = {}): Guide {
  const old = now.account ? `PL${now.account.slice(0, 2)} ${now.account.slice(2).replace(/(.{4})/g, "$1 ").trim()}` : "obecne konto z faktur";
  const m = BANK_MENU;
  return { label: "Krok po kroku", pages: [
    { title: "Dodaj konto w biurze", shot: "provider-bank-add", links: [{ label: "Otwórz biuro", url: PROVIDER_APP }], lines: [
      `Na stronie biura: ${m.web} > „${m.add}”.`,
      "Wpisz: nazwa banku mBank, numer konta (kopiuj w tym kroku), waluta PLN, SWIFT BREXPLPW."] },
    { title: "Ustaw je jako domyślne", shot: "provider-bank-default", lines: [
      `Przy nowym koncie: „${m.edit}” > „${m.setDefault}”.`,
      "Od teraz każda nowa faktura podaje to konto."] },
    ...phoneWay(now, o),
    { title: m.screen, lines: [
      `Na górze jest „${m.add}”, pod nim obecne konto domyślne (Biuro).`,
      `Dotknij „${m.add}” (w czerwonej ramce).`, SCHEMAT("aplikacji biura")],
      mock: provider(m.screen, { kind: "add", label: m.add, mark: true }, { kind: "section", label: m.current },
        { kind: "card", label: now.bank ?? "Provider Bank", value: old }) },
    { title: "Dane konta", ...(acc ? { copies: [{ label: "Numer konta", value: acc }] } : {}), lines: [
      "Pola są puste: Nazwa banku: mBank. Numer konta: kopiuj poniżej.",
      `Włącz „${m.setDefault}” i dotknij „${m.save}” na dole.`, SCHEMAT("aplikacji biura")],
      mock: provider("Dane konta", { kind: "field", label: "Nazwa banku", value: "mBank" }, { kind: "field", label: "Numer konta", value: acc },
        { kind: "toggle", label: m.setDefault, on: true, mark: true }, { kind: "button", label: m.save }) },
    { title: "Potem", mock: app({ kind: "check", label: "Faktury z nowym kontem (Biuro)", on: true, mark: true }), lines: ["Nic więcej: kopia z biura przychodzi codziennie rano.",
      "Krok odhaczy się sam, gdy najnowsza faktura pokaże nowe konto."] },
  ] };
}
