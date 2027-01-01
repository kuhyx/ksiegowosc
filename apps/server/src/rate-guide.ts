// The step "Faktura za styczeń: 12%" of the first year on ryczałt: the rate on each line of an invoice in the
// provider's app, page by page. The names of the fields follow the provider's help (photos of it, guide-pictures.ts
// SHOTS); its app is behind a login, so its screens are drawn. The office switches the tax form there, not you.
import type { IsoDate, Sale } from "@ksiegowosc/domain";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";
import { article } from "./guide-pictures";
import type { Guide, MockPart, Step } from "./steps";

const SCHEMAT = "Schemat (to nie zrzut ekranu): nazwy pól jak w pomocy programu, wygląd może być inny.";
const mock = (screen: string, ...parts: MockPart[]) => ({ screen, parts });
/** 1234567 grosze as "12 345,67 zł". */
const zl = (g: number) => `${(g / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+,)/g, " ")} zł`;

/** `last`: the newest invoice, whose client and sum the drawn form repeats. */
export function rateGuide(year: number, last?: Sale): Guide {
  const name = PROVIDER.name, client = last?.buyer.name ?? "Twój klient", net = last ? zl(last.net) : "jak w umowie";
  const line = (...more: MockPart[]) => mock("Nowa faktura", { kind: "section", label: "Pozycja" },
    { kind: "field", label: "Nazwa usługi", value: "jak na poprzedniej fakturze" }, { kind: "field", label: "Cena netto", value: net }, ...more);
  return { label: "Instrukcja", pages: [
    { title: "Najpierw biuro", shot: "provider-form", links: [{ label: "Pomoc", url: article("form", "1007") }], lines: [
      `Formę opodatkowania w ${name} przełącza księgowa, nie Ty. Prosi ją o to mail, który wychodzi sam, gdy CEIDG potwierdzi zmianę.`,
      "Na zdjęciu: pomoc programu, to zdanie jest w czerwonej ramce."] },
    { title: "Sprawdź formę", lines: [
      `W ${name}: Ustawienia > Podatek dochodowy > Sposób rozliczenia. Ma tam być ryczałt od 01.01.${year}.`,
      "Jest jeszcze „zasady ogólne”? Nie wystawiaj faktury, napisz do księgowej.", SCHEMAT],
      mock: mock("Ustawienia > Podatek dochodowy", { kind: "section", label: "Sposób rozliczenia" },
        { kind: "field", label: "Forma opodatkowania", value: "Ryczałt ewidencjonowany", mark: true }, { kind: "field", label: "Od", value: `01.01.${year}` }) },
    { title: "Nowa faktura", lines: ["Kliknij „Nowa faktura” i wybierz klienta, tak jak co miesiąc.", SCHEMAT],
      mock: mock("Przychody", { kind: "button", label: "Nowa faktura", mark: true }, { kind: "field", label: "Klient", value: client }) },
    { title: "Pozycja", lines: ["Dodaj pozycję: nazwa, ilość i cena jak dotąd. Stawkę VAT też zostaw jak dotąd: ryczałt jej nie zmienia.", SCHEMAT],
      mock: line({ kind: "field", label: "Stawka VAT", value: "bez zmian" }) },
    { title: "Stawka ryczałtu", lines: ["W tej samej pozycji, w polu „Stawka ryczałtu”, wybierz z listy 12%.",
      "Jest już 12%? To stawka domyślna: nic nie zmieniaj.", SCHEMAT],
      mock: line({ kind: "field", label: "Stawka ryczałtu", value: "12%", on: true, mark: true }) },
    { title: "To pole w pomocy", shot: "provider-rate", links: [{ label: "Pomoc", url: article("rate", "1008") }],
      lines: [`Tak opisuje to pole pomoc ${name} (w czerwonej ramce).`] },
    { title: "Zapisz i wyślij", lines: ["Zapisz fakturę i wyślij ją jak co miesiąc, z KSeF.", "Klient stawki ryczałtu nie potrzebuje: służy tylko do Twojego podatku.", SCHEMAT],
      mock: mock("Nowa faktura", { kind: "field", label: "Stawka ryczałtu", value: "12%" }, { kind: "button", label: "Zapisz", mark: true }) },
    { title: "Wyszła bez 12%?", shot: "provider-rate-fix", links: [{ label: "Pomoc", url: article("rateFix", "1009") }], lines: [
      "Bez korekty: Przychody > ta faktura > „...” > Edytuj, zmień stawkę ryczałtu i zapisz.",
      "Nie wysyłaj jej drugi raz ani do klienta, ani do KSeF."] },
  ] };
}

/** To do from 25 January to the last day of the month; done once the books hold an invoice of `year`. */
export function rateStep(sales: Sale[], year: number): Step {
  const by = [...sales].sort((a, b) => a.issueDate.localeCompare(b.issueDate)), first = by.find((s) => s.issueDate.startsWith(`${year}-`));
  return {
    title: "Faktura za styczeń: 12%", state: first ? "done" : "todo", from: `${year}-01-25` as IsoDate, due: `${year}-01-31` as IsoDate, minutes: 5,
    lines: [first ? `Pierwsza faktura ${year}: ${first.number} z ${first.issueDate}. Stawkę poprawisz w niej bez korekty: ostatnia strona instrukcji.`
      : `Na pierwszej fakturze ${year} wybierz stawkę ryczałtu 12%. Instrukcja pokaże na obrazkach, gdzie.`],
    guide: rateGuide(year, by.at(-1)),
  };
}
