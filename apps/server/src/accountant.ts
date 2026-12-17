// The reply to your accountant's year-end letter ("Koniec roku", 11.12.2026; on its plan
// she keeps the books; the provider's help says to reach her by e-mail or phone). It answers her points in
// their order: the year's documents in the provider's app, the spis z natury, the PKD code from CEIDG, the e-Doręczenia box, the
// tax form of the next year. You can send it in December. The signed spis never rides on it: it goes on its own by
// "Podpisz i wyślij" in the spis step (remanent-send.ts, from 31 December), and the reply says so or names the day. The app asks for her address once (POST /api/year-end/accountant, kept in
// ~/.config/ksiegowosc/accountant.json); the phone then opens the e-mail all filled in (Opener.kt
// "mail"), and you only tap Send; the app notes the day it opened (POST /api/year-end/accountant/mailed). When she sends your DRA (tax.json draFiledBy) and your ZUS scheme changes
// on 1 January (ulga na start to preferential, or preferential to full), the e-mail also asks her to send the ZWUA and
// ZUA by the 7-day deadline (packages/domain zus-forms.ts), or to say you must. Session only.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { type IsoDate, type Period, TITLE_CODE, type ZusScheme, deadline, schemeForms, zusScheme } from "@ksiegowosc/domain";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { formOf } from "@ksiegowosc/provider-export/snapshot";
import { remanentFirm } from "./remanent";
import { zl } from "./pit36-route";
import { type Step, plDate } from "./steps";
import { type YearEndData, type YearEndDeps, yearEndYear } from "./year-end-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Her address and, by year, the day the reply was opened, and the day the signed spis went (remanent-send.ts). */
/** zusAgreed: by year, the day she agreed by e-mail to send the ZWUA and ZUA of 1 January herself. sent: by year, the
 *  day Gmail's Sent shows the reply (sent-mail.ts), however it went. */
export interface Accountant {
  email: string | null; mailed: Record<string, string>; spis: Record<string, string>; zusAgreed?: Record<string, string>; sent?: Record<string, string>;
}

const FILE = "accountant.json";

export function readAccountant(config: string): Accountant {
  const f = join(config, FILE);
  const j: any = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  return { email: typeof j.email === "string" && j.email ? j.email : null, mailed: j.mailed ?? {}, spis: j.spis ?? {},
    ...(j.zusAgreed ? { zusAgreed: j.zusAgreed } : {}), ...(j.sent ? { sent: j.sent } : {}) };
}

export function saveAccountant(config: string, a: Accountant): void {
  writeFileSync(join(config, FILE), `${JSON.stringify(a, null, 2)}\n`, { mode: 0o600 });
}

export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

const SCHEME: Record<ZusScheme, string> = { ulgaNaStart: "ulga na start", preferential: "preferencyjne składki", full: "pełne składki" };

/** The ZUS scheme change on 1 January after `year`, when your accountant sends the DRA: she can send its forms too. */
export function zusChange(s: Settings, year: number, agreed?: string): { prev: ZusScheme; now: ZusScheme; by: IsoDate; text: string } | null {
  if (s.draFiledBy !== "accountant" || !s.firmStart) return null;
  const jan = `${year + 1}-01` as Period, prev = zusScheme(`${year}-12` as Period, s.firmStart), now = zusScheme(jan, s.firmStart);
  if (prev === now) return null;
  const g = schemeForms(jan, prev, now, { sickness: s.sickness, nfz: s.nfz }), day = plDate(g.startDay);
  const nfz = g.forms[1]!.fields.find((f) => f.field === "02 oddział NFZ")!.value;
  const forms = `ZWUA z kodem ${TITLE_CODE[prev]} (wyrejestrowanie z dniem ${day}, kod przyczyny 600) i ZUA z kodem `
    + `${TITLE_CODE[now]} od ${day}, ${s.sickness ? "z dobrowolnym chorobowym" : "bez dobrowolnego chorobowego"}, oddział NFZ ${nfz}`;
  return { prev, now, by: g.by, text: agreed
    ? `ZUS: zgodnie z ustaleniem z ${plDate(agreed as IsoDate)} przerejestrowanie zgłasza Pani w styczniu: od ${day} kończy się `
      + `${SCHEME[prev]} i przechodzę na ${SCHEME[now]} ZUS, czyli ${forms}, termin ${plDate(g.by)}. Dziękuję.`
    : `Od ${day} kończy się ${SCHEME[prev]} i przechodzę na ${SCHEME[now]} ZUS. Proszę o wysłanie do ZUS do ${plDate(g.by)}: `
      + `${forms}. Jeśli mam to zrobić sam w eZUS, proszę o szybką informację.` };
}

/** What the reply needs beyond the books: the PKD and the e-Doręczenia box from CEIDG, and the day the signed spis went. */
export interface MailFacts { pkd?: string; pkdYear?: string; spisSent?: string; ade?: string; adeActive?: string; adeAsked?: string; zusAgreed?: string }

/** "1 faktura", "3 faktury", "6 faktur" (12-14 take the last form). */
export const plural = (n: number, [one, few, many]: [string, string, string]) =>
  `${n} ${n === 1 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many}`;

/** PKD 2025 names of the codes a programmer may hold (checked in the gofin PKD calculator on 2026-12-12). */
export const PKD_NAMES: Record<string, string> = {
  "62.10.A": "Działalność w zakresie programowania gier komputerowych", "62.10.B": "Pozostała działalność w zakresie programowania",
};

const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Point 1 of her letter: the year's documents in the provider, one by one (number, day, amount) so she finds each, the December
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

/** The reply to her "Koniec roku" letter, point by point in its order (Polish): documents, spis, PKD, e-Doręczenia, tax form; then ZUS. */
export function accountantMail(d: YearEndData, year: number, today: IsoDate, f: MailFacts): { subject: string; text: string } {
  const firm = remanentFirm(d.account), next = year + 1, kpir = formOf(d.settings, year) !== "ryczalt12";
  const pkd = f.pkd;
  const will = formOf(d.settings, next), due = plDate(deadline(`${next}-02-20`)), zus = zusChange(d.settings, year, f.zusAgreed);
  const points = [
    documentsPoint(d, year, today),
    !kpir ? `Spis z natury: w ${year} jestem na ryczałcie, nie prowadzę KPiR.`
      : f.spisSent ? `Spis z natury na 31.12.${year}: podpisany, wysłałem go Pani osobnym e-mailem ${plDate(f.spisSent as IsoDate)}. To spis zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. Proszę o wpisanie go w KPiR.`
      : `Spis z natury na 31.12.${year} będzie zerowy (nie mam towarów ani materiałów), wartość 0,00 zł. `
        + `${today < `${year}-12-31` ? "Faktura za grudzień go nie zmienia, więc podpiszę go 31 grudnia i prześlę od razu, najpóźniej" : "Podpisany prześlę"} do ${plDate(deadline(`${next}-01-05`))}.`,
    ...(pkd ? [f.pkdYear === "2007" ? `Kod PKD w CEIDG: ${pkd} to jeszcze PKD 2007. Zmienię go w CEIDG na kod PKD 2025 przed końcem roku.`
      : `Kod PKD: sprawdziłem ${pkd}${PKD_NAMES[pkd] ? ` (${PKD_NAMES[pkd]})` : ""} w kalkulatorze PKD z Pani listy: jest poprawny, nic nie trzeba zmieniać.`] : []),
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

const MAILED = "/api/year-end/accountant/mailed";

export function accountantStep(d: YearEndData, year: number, today: IsoDate, f: MailFacts, acc: Accountant): Step {
  const kpir = formOf(d.settings, year) !== "ryczalt12", replied = acc.mailed[String(year)], agreed = acc.zusAgreed?.[String(year)];
  const zus = zusChange(d.settings, year, agreed);
  const spisSent = acc.spis[String(year)], sent = acc.sent?.[String(year)];
  const lines = [`Odpowiedź na list „Koniec roku” od Twojej księgowej w biurze: dokumenty, ${kpir ? "spis z natury, " : ""}kod PKD, e-Doręczenia`
    + `, forma opodatkowania od ${year + 1}${zus ? `, ${agreed ? `potwierdzenie, że ZWUA i ZUA zgłasza ona (ustalone ${plDate(agreed as IsoDate)}; ` : "prośba o ZWUA i ZUA ("}${SCHEME[zus.now]} ZUS od 1 stycznia, termin ${plDate(zus.by)})` : ""}. `
    + "Możesz ją wysłać od razu. Księgowa wpisze to w biurze sama."];
  const due = kpir ? deadline(`${year + 1}-01-05`) : zus?.by;
  const base = { title: "E-mail do księgowej biura", ...(due ? { due } : {}) };
  if (!acc.email) {
    return { ...base, state: "todo", lines: [...lines, "Aplikacja nie zna jej adresu: jest w jej e-mailach do Ciebie albo w aplikacji biura. Wpisz go raz."],
      action: { label: "Wpisz e-mail księgowej", path: "/api/year-end/accountant", input: { label: "E-mail księgowej biura", hint: "imie.nazwisko@biuro.pl" } } };
  }
  const reply = accountantMail(d, year, today, { ...f, ...(kpir && spisSent ? { spisSent } : {}), ...(agreed ? { zusAgreed: agreed } : {}) });
  const spisLine = spisSent ? `Spis z natury jest już u niej (wysłany ${plDate(spisSent as IsoDate)}).`
    : "Podpisany spis z natury idzie do niej osobno: „Podpisz i wyślij” w kroku Spis z natury (od 31 grudnia) podpisuje go i wysyła sam.";
  const check = `Punkt 1 mówi, że w ${year} nie miałeś dotacji, benefitów ani najmu prywatnego: jeśli miałeś, popraw go przed Wyślij.`;
  if (!replied && !sent) {
    return {
      ...base, state: "todo",
      lines: [...lines, `E-mail na ${acc.email} jest poniżej, słowo w słowo. „Otwórz gotowy e-mail” otworzy go w poczcie: tam naciśnij Wyślij.`,
        ...(kpir ? [spisLine] : []), check],
      copies: [{ label: "Treść e-maila", value: reply.text }],
      action: { label: "Otwórz gotowy e-mail", path: MAILED, mail: { to: acc.email, ...reply } },
    };
  }
  // Done once it went: the spis is a step of its own (Spis z natury), so it does not hold this one back.
  const went = sent ? `Odpowiedź na ${acc.email} wysłana ${plDate(sent as IsoDate)} (Gmail, Wysłane)` : `Odpowiedź na ${acc.email} otwarta ${replied}`;
  return {
    ...base, state: "done",
    lines: [...lines, `${went}${kpir && spisSent && spisSent !== (sent ?? replied) ? `, spis z natury ${spisSent}` : ""}.`, ...(kpir && !spisSent ? [spisLine] : [])],
    copies: [{ label: "Treść e-maila", value: reply.text }],
    action: { label: "Otwórz e-mail jeszcze raz", path: MAILED, mail: { to: acc.email, ...reply } },
  };
}

export function accountantRoute(app: Hono, x: Pick<YearEndDeps, "config" | "today">): void {
  app.post("/api/year-end/accountant", async (c) => {
    const value = String(((await c.req.json().catch(() => ({}))) as { value?: unknown }).value ?? "").trim();
    if (!looksLikeEmail(value)) return c.json({ error: "To nie wygląda na adres e-mail." }, 400);
    saveAccountant(x.config, { ...readAccountant(x.config), email: value });
    return c.json({ said: `Zapisany: ${value}.` });
  });
  app.post(MAILED, (c) => {
    const a = readAccountant(x.config), today = x.today(), year = yearEndYear(today);
    saveAccountant(x.config, { ...a, mailed: { ...a.mailed, [year]: today } });
    return c.json({ said: "Zapisane: e-mail do księgowej otwarty. Wyślij go w aplikacji poczty." });
  });
}
