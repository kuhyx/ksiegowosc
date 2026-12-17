// The pages of mBank's account form that ask about the firm (bank-guide.ts), drawn in the form's look as the phone
// showed it on 12.12.2026 (Chrome tab on form.mbank.pl, "Rachunki firmowe", the bar at 33% and 44%): a section in
// capitals, what the bank already knows as plain text, fields with a grey frame, drop-down lists, radios, the grey
// box about the AML law, the red "dalej" and the framed "cofnij".
import type { IsoDate } from "@ksiegowosc/domain";
import type { TaxForm } from "@ksiegowosc/provider-export/snapshot";
import type { GuidePage, Mock, MockPart } from "./steps";

/** What the form asks that the app knows: company.json (nip, name, address), the provider's account (regon), contract.json
 * (the client and the monthly net, for the turnover range). */
export interface BankGuideFacts {
  today?: IsoDate; firmStart?: string; nip?: string; regon?: string; form?: TaxForm; name?: string; address?: string; client?: string; clientCountry?: string; phone?: string; monthlyNet?: number;
  /** the provider's plan (account.json current_subscription): its name and the day it is paid until. */
  plan?: { name: string; until: string };
  /** The firm moves to ryczałt on this day (1 January): the account waits for it (bank-switch-route.ts). */
  ryczaltFrom?: IsoDate;
}

export const SCHEMAT = "Schemat (to nie zrzut ekranu): wygląd w mBanku może być inny.";
const TITLE = "Rachunki firmowe";

/** A screen of mBank's form, at `progress` per cent when it shows one. */
export const mbankMock = (progress: number | undefined, ...parts: MockPart[]): Mock =>
  ({ screen: TITLE, parts, look: "mbank", ...(progress ? { progress } : {}) });

/** mBank's ranges of "Planowane miesięczne obroty na koncie": what comes in and goes out in a month, so twice the invoice. */
export function turnoverRange(net: number): string {
  const tops = [10000, 30000, 50000, 100000, 500000, 1000000], t = 2 * net, f = (n: number) => n.toLocaleString("pl-PL").replace(/\s/g, " ");
  const i = tops.findIndex((x) => t <= x);
  if (i < 0) return "powyżej 1 000 000 PLN";
  return i === 0 ? "0 - 10 000 PLN" : `${f(tops[i - 1]! + 1)} - ${f(tops[i]!)} PLN`;
}

const copy = (label: string, value?: string) => (value ? [{ label, value }] : []);
const plDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const section = (label: string): MockPart => ({ kind: "section", label });
const text = (label: string, value = "", on = false): MockPart => ({ kind: "text", label, value, ...(on ? { on } : {}) });
const field = (label: string, value = "", more: Partial<MockPart> = {}): MockPart => ({ kind: "field", label, value, ...more });
const list = (label: string, value: string, more: Partial<MockPart> = {}): MockPart => field(label, value, { on: true, ...more });
const radio = (label: string, on = false): MockPart => ({ kind: "choice", label, ...(on ? { on } : {}) });
const keys: MockPart[] = [{ kind: "button", label: "dalej" }, { kind: "button", label: "cofnij", on: true }];
const no = (q: string): MockPart[] => [text(q), radio("Tak"), radio("Nie", true)];
const AML = "Potrzebujemy tych informacji, żeby otworzyć Ci konto. Wymaga tego od nas Ustawa o przeciwdziałaniu praniu pieniędzy "
  + "oraz finansowaniu terroryzmu. Zbieramy je tylko na nasze wewnętrzne potrzeby i nigdzie ich nie udostępniamy.";

/** The country the client pays from, as mBank's list names it in Polish ("Stany Zjednoczone"): the buyer of the newest
 * sale from abroad in the provider's invoices; none when every sale is Polish. */
export function countryOf(sales: { issueDate: string; buyer: { country: string } }[]): string | undefined {
  const code = sales.filter((s) => s.buyer.country && s.buyer.country !== "PL").sort((a, b) => a.issueDate.localeCompare(b.issueDate)).at(-1)?.buyer.country;
  return code && new Intl.DisplayNames(["pl"], { type: "region" }).of(code);
}

/** the provider's phone of the firm as mBank's field takes it, after its +48: nine digits, "600-100-200". */
export function mobile(phone = ""): string {
  const d = phone.replace(/\D/g, "").replace(/^(00)?48(?=\d{9}$)/, "");
  return d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, "$1-$2-$3") : phone.trim();
}

/** company.json's one line ("Prosta 12/3, 00-850 Warszawa") as mBank's fields; a line of another shape stays whole. */
export function addressParts(line = ""): { street: string; no: string; flat: string; code: string; city: string } {
  const m = /^(.+?)\s+(\d+\w*)(?:\/(\w+))?,\s*(\d{2}-\d{3})\s+(.+)$/.exec(line.trim().replace(/^ul\.\s*/i, ""));
  return m ? { street: m[1]!, no: m[2]!, flat: m[3] ?? "", code: m[4]!, city: m[5]! } : { street: line, no: "", flat: "", code: "", city: "" };
}

/** The pages of the form (as on the phone on 12.12.2026): Dane podstawowe at 33%, then one long page at 44%, here in
 * three: Dane firmy, the AML questions and Adres siedziby firmy. */
export function formPages(o: BankGuideFacts): GuidePage[] {
  const start = o.firmStart ? plDay(o.firmStart) : "", short = (o.name ?? "").slice(0, 19), a = addressParts(o.address);
  const range = o.monthlyNet ? turnoverRange(o.monthlyNet) : "";
  const books = o.form === "ryczalt12" ? "Ryczałt ewidencjonowany" : "Książka przychodów i rozchodów";
  const tel = mobile(o.phone);
  const [first, last, ...rest] = (o.name ?? "").split(/\s+/), two = !!last && !rest.length;
  return [
    { title: "Dane podstawowe", copies: [...copy("Numer telefonu komórkowego", tel), ...copy("NIP", o.nip)], lines: [
      `Imię i nazwisko bank bierze z logowania. Numer telefonu komórkowego${tel ? " (ten z biura)" : ""}: kopiuj poniżej, kierunkowy +48 już jest.`,
      "Forma prawna: „Jednoosobowa działalność do 9 osób”. NIP: kopiuj poniżej. Potem „dalej”.", SCHEMAT],
      mock: mbankMock(33, section("Dane podstawowe"), text("Imię", two ? first! : "z logowania"), text("Nazwisko", two ? last : "z logowania"),
        text("", "+48", true), field("Numer telefonu komórkowego", tel),
        list("Forma prawna", "Jednoosobowa działalność do 9 osób", { focus: true }), field("NIP", o.nip ?? "", { mark: true }),
        { kind: "button", label: "dalej" }) },
    { title: "Dane firmy", copies: [...copy("Data rozpoczęcia działalności", start), ...copy("REGON", o.regon), ...copy("Nazwa skrócona firmy", short)], lines: [
      "Nazwa skrócona (na karcie) ma najwyżej 19 znaków. Data rozpoczęcia i REGON: jak w CEIDG. NIP już jest.",
      `Rodzaj prowadzonej księgowości: „${books}” (${o.form === "ryczalt12" ? "na ryczałcie prowadzisz ewidencję przychodów"
        : `${o.form === "liniowy" ? "podatek liniowy" : "PIT na zasadach ogólnych"}: prowadzisz KPiR`}, w biurze czy w tej aplikacji).`,
      "PKD: „62.10.B Pozostała działalność w zakresie programowania”. Kantor stacjonarny: Nie. Kantor internetowy: Nie.", SCHEMAT],
      mock: mbankMock(44, section("Dane firmy"), field("Pełna nazwa firmy", o.name ?? ""),
        field("Nazwa skrócona firmy / nazwa firmy na karcie", short, { help: true, max: 19 }), field("Data rozpoczęcia działalności", start),
        text("NIP", o.nip ?? ""), field("REGON", o.regon ?? "", { help: true }), list("Rodzaj prowadzonej księgowości", books, { mark: true }),
        list("PKD", "62.10.B - Pozostała działalność w zakresie programowania", { help: true }),
        ...no("Czy prowadzisz kantor stacjonarny?"), ...no("Czy prowadzisz kantor internetowy?")) },
    { title: "Skąd pieniądze", lines: [
      "Ta sama strona dalej. Te pytania są z ustawy o przeciwdziałaniu praniu pieniędzy. Źródło: „prowadzenie działalności gospodarczej”.",
      range ? `Planowane miesięczne obroty: „${range}” (wpływy i wydatki razem; faktura to ${o.monthlyNet!.toLocaleString("pl-PL")} zł miesięcznie).`
        : "Planowane miesięczne obroty: przedział, w którym mieszczą się wpływy i wydatki razem w miesiącu.",
      "Obrót gotówkowy: „Nie planuję obrotu gotówką”.",
      `Kraj przelewów: Polska, potem „Dodaj kolejny kraj realizacji przelewów” i ${o.clientCountry ? `„${o.clientCountry}”: stamtąd płaci klient`
        : "kraj, z którego płaci klient"}${o.client ? ` (${o.client})` : ""}.`,
      "Kraj działalności gospodarczej: Polska. Koncesja: „Nie”.", SCHEMAT],
      mock: mbankMock(44, { kind: "card", label: AML }, list("Źródło pochodzenia środków finansowych", "prowadzenie działalności gospodarczej", { help: true }),
        { kind: "add", label: "Dodaj kolejne źródło pochodzenia środków finansowych" },
        list("Planowane miesięczne obroty na koncie", range, { help: true, mark: true }),
        list("Planowany miesięczny obrót gotówkowy", "Nie planuję obrotu gotówką", { help: true }), list("Kraj przelewów", "Polska", { help: true }),
        ...(o.clientCountry ? [list("Kraj przelewów", o.clientCountry, { help: true, focus: true })] : []),
        { kind: "add", label: "Dodaj kolejny kraj realizacji przelewów" }, list("Kraj działalności gospodarczej", "Polska", { help: true }),
        text("Czy działalność, którą prowadzisz, wymaga koncesji, zezwolenia, licencji, zgody właściwego organu lub wpisu do rejestru działalności regulowanej?"),
        radio("Nie", true), radio("Nie, działalność prowadzona na podstawie koncesji / licencji wydanej dla innego podmiotu"),
        radio("Tak, posiadam w/w dokument")) },
    { title: "Adres siedziby", copies: [...copy("Ulica", a.street), ...copy("Nr budynku", a.no), ...copy("Nr lokalu", a.flat),
      ...copy("Kod pocztowy", a.code), ...copy("Miejscowość", a.city)], lines: [
      "Adres siedziby jak w CEIDG: typ ulicy „ul.”, potem każde pole z osobna (kopiuj poniżej). Kraj: Polska jest już wpisana.",
      "Adres korespondencyjny taki sam jak siedziby: „Tak”. Potem „dalej”.", SCHEMAT],
      mock: mbankMock(44, section("Adres siedziby firmy"), list("Typ ulicy", "ul."), field("Ulica", a.street), field("Nr budynku", a.no),
        field("Nr lokalu", a.flat), field("Kod pocztowy", a.code), field("Miejscowość", a.city, { focus: true }), text("Kraj", "Polska", true),
        text("Czy adres korespondencyjny firmy jest taki sam jak jej siedziby?"), radio("Tak", true), radio("Nie"), { ...keys[0]!, mark: true }, keys[1]!) },
  ];
}
