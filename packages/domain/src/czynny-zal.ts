// A czynny żal draft (zawiadomienie, KKS art. 16) and which route a mistake takes. Spec: docs/legal/korekty.md.
// KKS (Dz.U. 2025 poz. 633): art. 16 (notice before the office knows; pay the tax in the term it sets),
// art. 16a (a valid correction of a return makes the act unpunishable if the tax is paid at once),
// art. 56 § 4 (a return filed late: wykroczenie skarbowe), art. 57 § 1 (only *persistent* late payment is an offence).
import type { IsoDate } from "./dates";
import { formatPln, type Grosze } from "./money";

export type Mistake = "wrong-return" | "late-filing" | "late-payment";

/** What to do for each mistake, in plain words. */
export function correctionRoute(m: Mistake): { draft: boolean; steps: string[] } {
  if (m === "wrong-return") {
    return { draft: false, steps: [
      "File a correction of the return (art. 81 OP) with a short note of why (uzasadnienie przyczyn korekty).",
      "Pay the missing tax and the interest at once, the same day if you can.",
      "No czynny żal is needed: a valid correction covers the act (art. 16a KKS).",
    ] };
  }
  if (m === "late-filing") {
    return { draft: true, steps: [
      "File the late return now.",
      "Pay the tax and the interest the same day.",
      "Send the czynny żal right after, through e-Urząd Skarbowy (art. 16 § 4a KKS), before the office writes to you.",
    ] };
  }
  return { draft: false, steps: [
    "Pay the tax and the interest now.",
    "One late payment is no offence: art. 57 KKS needs persistent late payment.",
    "Make a czynny żal draft only if it happened more than once.",
  ] };
}

export interface CzynnyZal {
  place: string;
  date: IsoDate;
  /** Name, NIP and address lines of the taxpayer. */
  who: string[];
  /** The tax office (Naczelnik Urzędu Skarbowego ...). */
  office: string;
  kind: "late-filing" | "late-payment";
  /** The form, e.g. "JPK_V7M" or "PIT-5", and its period "YYYY-MM" or "YYYY". */
  form: string;
  period: string;
  dueDate: IsoDate;
  /** The day the late return was filed or the tax paid. */
  fixedOn: IsoDate;
  tax?: Grosze;
  interest?: Grosze;
  reason: string;
}

const pln = (g: Grosze) => `${formatPln(g).replace(".", ",")} zł`;

/** The draft in Polish. The user reads it, fixes the facts and signs it. */
export function czynnyZalDraft(c: CzynnyZal): string {
  const what = c.kind === "late-filing"
    ? `nie złożyłem w terminie, który upłynął ${c.dueDate}, ${c.form} za okres ${c.period}.`
    : `nie wpłaciłem w terminie, który upłynął ${c.dueDate}, podatku wynikającego z ${c.form} za okres ${c.period}${c.tax ? ` w kwocie ${pln(c.tax)}` : ""}.`;
  const fix = c.kind === "late-filing"
    ? `Dnia ${c.fixedOn} złożyłem zaległy ${c.form} za okres ${c.period}.`
    : `Dnia ${c.fixedOn} wpłaciłem zaległy podatek.`;
  const paid = [
    c.tax && c.kind === "late-filing" ? `Tego samego dnia wpłaciłem należny podatek w kwocie ${pln(c.tax)}.` : "",
    c.interest !== undefined ? (c.interest > 0 ? `Wpłaciłem też odsetki za zwłokę w kwocie ${pln(c.interest)}.` : "Odsetki za zwłokę nie przekroczyły kwoty, od której się je nalicza (art. 54 § 1 pkt 5 Ordynacji podatkowej).") : "",
  ].filter(Boolean);
  return [
    `${c.place}, ${c.date}`,
    "",
    ...c.who,
    "",
    c.office,
    "",
    "ZAWIADOMIENIE O POPEŁNIENIU CZYNU ZABRONIONEGO",
    "(art. 16 Kodeksu karnego skarbowego)",
    "",
    `Zawiadamiam, że jako podatnik prowadzący jednoosobową działalność gospodarczą ${what}`,
    "",
    `Przyczyna: ${c.reason}`,
    "",
    fix,
    ...paid,
    "",
    "Nie działałem umyślnie. Wcześniej nie otrzymałem żadnego pisma ani wezwania w tej sprawie.",
    "Wnoszę o uznanie, że na podstawie art. 16 § 1 Kodeksu karnego skarbowego nie podlegam karze.",
    "",
    "",
    c.who[0] ?? "",
    "(podpis)",
    "",
  ].join("\n");
}
