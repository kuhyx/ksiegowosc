// The steps of "Koniec roku" on the next year's tax form: the change to ryczałt in CEIDG, the wait for its answer
// (form-change.ts mails the accountant by itself), and the rate on the first invoice (rate-guide.ts).
import { type IsoDate, deadline } from "@ksiegowosc/domain";
import { formOf } from "@ksiegowosc/provider-export/snapshot";
import { ACCEPTED, FILED, type FormChange, type FormChanges, formMail } from "./form-change";
import { rateStep } from "./rate-guide";
import { CEIDG_CHANGE, mbankBooksPages, ryczaltGuide } from "./ryczalt-guide";
import { type Step, plDate } from "./steps";
import type { YearEndData } from "./year-end-route";

/** You sent the change: nothing to do but when CEIDG wrote something else than a yes. */
function sentStep(d: YearEndData, next: number, due: IsoDate, c: FormChange): Step {
  const mail = formMail(d.account, next, c), read = c.accepted ? undefined : c.read;
  const now = c.told ? `CEIDG potwierdził zmianę${c.accepted ? ` ${plDate(c.accepted)}` : ""}, mail do biura wysłany ${plDate(c.told)}. Teraz biuro przełącza formę u siebie.`
    : c.error ? `CEIDG potwierdził zmianę, ale mail do biura nie wyszedł: ${c.error}. Serwer próbuje co 15 minut.`
    : read ? `CEIDG napisał ${plDate(read.day)}: „${read.subject}”. Przeczytaj ten mail. Przyjął zmianę? Naciśnij „Przyjęty”, a mail poniżej pójdzie do biura.`
    : "Serwer co 15 minut szuka w Gmailu odpowiedzi CEIDG. Gdy przyjdzie potwierdzenie, sam wyśle do biura mail poniżej.";
  return {
    title: `Forma w ${next}`, state: c.told ? "done" : read ? "todo" : "info", ...(read ? { due } : {}),
    lines: [`Wniosek o ryczałt od 1 stycznia ${next} wysłany ${plDate(c.filed)}.`, now],
    copies: [{ label: "Mail do biura", value: mail.text }], links: [{ label: "CEIDG", url: CEIDG_CHANGE }],
    ...(read ? { action: { label: "Przyjęty", path: ACCEPTED } } : {}),
  };
}

/** The form of the year after `year`; `c`: the change you sent (form-change.ts). */
export function formStep(d: YearEndData, year: number, c?: FormChange): Step {
  const next = year + 1, due = deadline(`${next}-02-20`), was = formOf(d.settings, year), will = formOf(d.settings, next);
  if (will !== was) {
    const ryczalt = will === "ryczalt12";
    return { title: `Forma w ${next}`, state: "done",
      lines: [`W ${next}: ${ryczalt ? "ryczałt 12%" : will === "liniowy" ? "podatek liniowy 19%" : "skala"} (Biuro lub tax.json). Aplikacja liczy już ${next} tak.`,
        ...(ryczalt ? ["Konto firmowe w mBanku? Powiedz mBankowi o ryczałcie: Instrukcja pokaże gdzie."] : [])],
      ...(ryczalt ? { guide: { label: "Instrukcja", pages: mbankBooksPages(next) } } : {}) };
  }
  if (c) return sentStep(d, next, due, c);
  return {
    title: `Forma w ${next}`, state: "todo", from: `${next}-01-01`, due,
    lines: [
      `Ryczałt od ${next} wybierasz oświadczeniem w CEIDG (art. 9 ust. 1 i 1c ustawy o ryczałcie): wniosek o zmianę wpisu, `
        + "pole 16, ryczałt od przychodów ewidencjonowanych. Instrukcja pokaże, co kliknąć.",
      `Termin: 20. dzień miesiąca po pierwszym przychodzie roku. Faktura za styczeń (31 stycznia) daje ${plDate(due)}; najlepiej zrób to w styczniu.`,
      `Nie wcześniej niż 1 stycznia ${next}: CEIDG nie przyjmie daty zmiany z przyszłości. Od 1 stycznia przypomni Ci o tym notatka dnia.`,
      "Stawka dla usług IT: 12% przychodu. Koszty przestają się liczyć, a składka zdrowotna zależy od przychodu roku (progi 60 000 i 300 000 zł).",
      `Potem napisz do biura, że ${next} rozliczasz ryczałtem 12%. Aplikacja przejdzie na ryczałt sama, gdy biuro pokaże nową formę.`,
      "Wysłałeś wniosek? Naciśnij „Wysłany”: serwer będzie szukał odpowiedzi CEIDG w Gmailu i sam napisze do biura.",
      "Zostajesz na skali? Nic nie robisz.",
    ],
    links: [{ label: "CEIDG", url: CEIDG_CHANGE }], action: { label: "Wysłany", path: FILED },
    guide: ryczaltGuide(next, due),
  };
}

/** The step of the form and, once the next year goes to ryczałt, the one of its first invoice. */
export function formSteps(d: YearEndData, year: number, all: FormChanges = {}): Step[] {
  const next = year + 1, c = all[next], first = formOf(d.settings, year) !== "ryczalt12" && (c || formOf(d.settings, next) === "ryczalt12");
  return [formStep(d, year, c), ...(first ? [rateStep(d.books.sales, next)] : [])];
}
