// The texts of the e-mails to the accountant's office (accountant.ts, due-steps.ts, remanent-send.ts): letters in your
// name to other people, word for word. Nothing here is a label of the app.
import { type IsoDate, type Period, TITLE_CODE, type ZusScheme, deadline, schemeForms, zusScheme } from "@ksiegowosc/domain";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { formOf } from "@ksiegowosc/provider-export/snapshot";
import { remanentFirm } from "./remanent";
import { zl } from "./pit36-route";
import { plDate } from "./steps";
import { type YearEndData } from "./year-end-route";

export const SCHEME: Record<ZusScheme, string> = { ulgaNaStart: "ulga na start", preferential: "preferencyjne składki", full: "pełne składki" };

/** The ZUS scheme change on 1 January after `year`, when your accountant sends the DRA: the office can send its forms too. */
export function zusChange(s: Settings, year: number, agreed?: string): { prev: ZusScheme; now: ZusScheme; by: IsoDate; text: string } | null {
  if (s.draFiledBy !== "accountant" || !s.firmStart) return null;
  const jan = `${year + 1}-01` as Period, prev = zusScheme(`${year}-12` as Period, s.firmStart), now = zusScheme(jan, s.firmStart);
  if (prev === now) return null;
  const g = schemeForms(jan, prev, now, { sickness: s.sickness, nfz: s.nfz }), day = plDate(g.startDay);
  const nfz = g.forms[1]!.fields.find((f) => f.field === "02 oddział NFZ")!.value;
  const forms = `ZWUA z kodem ${TITLE_CODE[prev]} (wyrejestrowanie z dniem ${day}, kod przyczyny 600) i ZUA z kodem `
    + `${TITLE_CODE[now]} od ${day}, ${s.sickness ? "z dobrowolnym chorobowym" : "bez dobrowolnego chorobowego"}, oddział NFZ ${nfz}`;
  return { prev, now, by: g.by, text: agreed
    ? `ZUS: zgodnie z ustaleniem z ${plDate(agreed as IsoDate)} przerejestrowanie zgłaszają Państwo w styczniu: od ${day} kończy się `
      + `${SCHEME[prev]} i przechodzę na ${SCHEME[now]} ZUS, czyli ${forms}, termin ${plDate(g.by)}. Dziękuję.`
    : `Od ${day} kończy się ${SCHEME[prev]} i przechodzę na ${SCHEME[now]} ZUS. Proszę o wysłanie do ZUS do ${plDate(g.by)}: `
      + `${forms}. Jeśli mam to zrobić sam w eZUS, proszę o szybką informację.` };
}

/** What the reply needs beyond the books: the PKD and the e-Doręczenia box from CEIDG, and the day the signed spis went. */
export interface MailFacts { pkd?: string; pkdYear?: string; spisSent?: string; ade?: string; adeActive?: string; adeAsked?: string; zusAgreed?: string }

/** "1 faktura", "3 faktury", "6 faktur" (12-14 take the last form). */
export const plural = (n: number, [one, few, many]: [string, string, string]) =>
  `${n} ${n === 1 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many}`;

/** PKD 2025 names of some software codes; a code not listed is given without a name. */
export const PKD_NAMES: Record<string, string> = {
  "62.10.A": "Działalność w zakresie programowania gier komputerowych", "62.10.B": "Pozostała działalność w zakresie programowania",
};

const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Point 1 of the letter: the year's documents in the provider, one by one (number, day, amount) so each is easy to find, the December
 *  invoice still to come, no other income. */
function documentsPoint(d: YearEndData, year: number, today: IsoDate): string {
  const of = <T extends { issueDate: string }>(xs: T[]) => xs.filter((x) => x.issueDate.startsWith(`${year}-`)).sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const sales = of(d.books.sales), buys = of(d.books.buys);
  const december = today.startsWith(`${year}-12`) && !sales.some((s) => s.issueDate.startsWith(`${year}-12`));
  return [`Dokumenty za ${year}: w biurze są wszystkie, ${plural(sales.length, ["faktura", "faktury", "faktur"])} sprzedaży i `
    + `${plural(buys.length, ["dokument kosztowy", "dokumenty kosztowe", "dokumentów kosztowych"])}:`,
    ...sales.map((s) => `   - sprzedaż ${s.number} z ${dmy(s.issueDate)}, ${zl(s.net)} netto`),
    ...buys.map((b) => `   - koszt ${b.number} z ${dmy(b.issueDate)}, ${b.seller.name}${b.seller.country !== "PL" ? ` (${b.seller.country}, spoza KSeF)` : ""}, ${zl(b.net)} netto`),
    `   ${december ? "Fakturę za grudzień wystawię w biurze 31 grudnia. " : ""}W ${year} nie miałem dotacji, dofinansowań, benefitów ani przychodów z najmu prywatnego.`,
  ].join("\n");
}

/** The reply to a "Koniec roku" letter, point by point (Polish): documents, spis, PKD, e-Doręczenia, tax form; then ZUS. */
export function accountantMail(d: YearEndData, year: number, today: IsoDate, f: MailFacts): { subject: string; text: string } {
  const firm = remanentFirm(d.account), next = year + 1, kpir = formOf(d.settings, year) !== "ryczalt12";
  const pkd = f.pkd;
  const will = formOf(d.settings, next), due = plDate(deadline(`${next}-02-20`)), zus = zusChange(d.settings, year, f.zusAgreed);
  const points = [
    documentsPoint(d, year, today),
    !kpir ? `Spis z natury: w ${year} jestem na ryczałcie, nie prowadzę KPiR.`
      : f.spisSent ? `Spis z natury na 31.12.${year}: podpisany, wysłałem go Państwu osobnym e-mailem ${plDate(f.spisSent as IsoDate)}. To spis zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. Proszę o wpisanie go w KPiR.`
      : `Spis z natury na 31.12.${year} będzie zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. `
        + `${today < `${year}-12-31` ? "Faktura za grudzień go nie zmienia, więc podpiszę go 31 grudnia i prześlę od razu, najpóźniej" : "Podpisany prześlę"} do ${plDate(deadline(`${next}-01-05`))}.`,
    ...(pkd ? [f.pkdYear === "2007" ? `Kod PKD w CEIDG: ${pkd} to jeszcze PKD 2007. Zmienię go w CEIDG na kod PKD 2025 przed końcem roku.`
      : `Kod PKD: sprawdziłem ${pkd}${PKD_NAMES[pkd] ? ` (${PKD_NAMES[pkd]})` : ""} w kalkulatorze PKD: jest poprawny, nic nie trzeba zmieniać.`] : []),
    ...(f.ade ? [`e-Doręczenia: mam ${f.adeActive ? `aktywny adres ${f.ade} (skrzynka aktywna od ${plDate(f.adeActive)})` : `adres ${f.ade} (wpisany w CEIDG)`}.`]
      : f.adeAsked ? [`e-Doręczenia: adres zamówiłem we wniosku CEIDG z ${plDate(f.adeAsked)} (publiczna usługa).`] : []),
    will === "ryczalt12" && kpir ? `Od 1 stycznia ${next} rozliczam się ryczałtem od przychodów ewidencjonowanych, stawka 12% (oświadczenie w CEIDG).`
      : will === "ryczalt12" ? `W ${next} zostaję na ryczałcie 12%.`
      : `Od 1 stycznia ${next} przechodzę na ryczałt od przychodów ewidencjonowanych, stawka 12%. Oświadczenie złożę w CEIDG na początku stycznia z datą 01.01.${next} `
        + `(kreator CEIDG nie przyjmuje daty z przyszłości), najpóźniej do ${due}.`,
    ...(zus ? [zus.text] : []),
  ];
  return {
    subject: `Re: Koniec roku ${year} (${firm.name}, NIP ${firm.nip})`,
    text: ["Dzień dobry,", "", `odpowiadam na listę „Koniec roku” dla firmy ${firm.name} (NIP ${firm.nip}), punkt po punkcie:`, "",
      ...points.map((p, i) => `${i + 1}. ${p}`), "", "Proszę o krótkie potwierdzenie.", "", "Pozdrawiam", firm.owner].join("\n"),
  };
}

/** The signed spis on its own (remanent-send.ts sends it). */
export function spisMail(d: YearEndData, year: number): { subject: string; text: string } {
  const firm = remanentFirm(d.account);
  return {
    subject: `Re: Koniec roku ${year}: spis z natury (${firm.name}, NIP ${firm.nip})`,
    text: ["Dzień dobry,", "", `w załączniku podpisany spis z natury na 31.12.${year} firmy ${firm.name} (NIP ${firm.nip}). To spis zerowy `
      + "(nie mam towarów ani materiałów), wartość 0,00 zł. Proszę o wpisanie go w KPiR.", "", "Pozdrawiam", firm.owner].join("\n"),
  };
}

/** The reply that carries the month's UPO back to the office. */
export const upoMailText = (month: string, ref: string) => `Dzień dobry,\n\nJPK_V7M za ${month} jest wysłany. W załączniku UPO.\nNumer referencyjny: ${ref}\n\nPozdrawiam`;

/** The request for the ZWUA and ZUA forms (zusChange's text). */
export const zusRequest = (text: string) => ({ subject: "Zmiana składek ZUS", text: `Dzień dobry,\n\n${text}\n\nPozdrawiam` });
