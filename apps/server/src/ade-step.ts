// The "Skrzynka e-Doręczeń" step of GET /api/year-end: the address from the CEIDG API (with your key), else from
// CEIDG's public search (ceidg-public.ts, no key), else from the mails about it in your Gmail (ade-mail.ts), else what
// the CEIDG-1 the firm was set up with asked for. Gmail also tells of letters that came to the box: the step names
// each one still there, with the last day before the box deletes it. "Sprawdź skrzynkę" (ade-box-check.ts) opens the box
// itself: you only confirm the login in mObywatel; the step shows where that check is.
import { addDays } from "@ksiegowosc/domain";
import type { MailAde } from "./ade-mail";
import { type AdeBox, openedIds } from "./ade-box";
import type { CheckState } from "./ade-box-check";
import type { CeidgForm, CeidgNow } from "./ceidg";
import type { PublicAde } from "./ceidg-public";
import { type Step, plDate } from "./steps";

export interface AdeFacts {
  now?: CeidgNow | null; nowError?: string; key: boolean; form: CeidgForm | null; publicAde?: PublicAde | null;
  mailAde?: MailAde | null; today?: string;
  /** ade-box.json: what the box showed when last read (ade-box.ts). */
  box?: AdeBox | null;
  /** Where the last "Sprawdź skrzynkę" is (ade-box-check.ts adeChecker). */
  check?: CheckState | null;
}

/** The address as far as anyone knows: CEIDG's API, else its public search, else Gmail. */
export const adeOf = (f: AdeFacts): string => f.now ? f.now.ade : f.publicAde?.ade || f.mailAde?.ade || "";

/** A letter unopened counts as delivered after 14 days and is deleted 180 days after it came; one the box shows
 *  opened is named with the day it was opened. */
function letterLines(m: MailAde | null | undefined, box: AdeBox | null | undefined, ade: string, today: string): string[] {
  const opened = openedIds(box?.ade === ade ? box : null), seen = (box?.ade === ade ? box.letters : []).filter((l) => l.received).map((l) =>
    `List od ${l.from} „${l.subject}” (wysłany ${plDate(l.sent.slice(0, 10))}): otwarty ${plDate(l.received!.slice(0, 10))}${l.file ? `, plik w Dokumentach firmy: ${l.file}` : ""}.`);
  return [...seen, ...(m?.ade !== ade ? [] : (m.letters ?? []).filter((l) => today < addDays(l.day, 180) && !opened.has(l.id)).map((l) =>
    `Poczta Polska pisała ${plDate(l.day)} o nowym liście w tej skrzynce (${l.id}). Jeśli go nie otworzyłeś, zrób to najpóźniej ${plDate(addDays(l.day, 179))}: `
    + "potem skrzynka go usuwa (za doręczony uznaje się go i tak po 14 dniach)."))];
}

const CHECK = "„Sprawdź skrzynkę”: aplikacja sama otwiera skrzynkę firmy, otwiera każdy list (to jego odbiór) i zapisuje go w "
  + "Dokumentach firmy > e-doreczenia. Ty tylko potwierdzasz logowanie w mObywatelu („Udostępnij dane”).";

/** Where the last check is; when none runs, the day the box was last read. */
function checkLines(c: CheckState | null | undefined, box: AdeBox | null): string[] {
  if (c?.state === "waiting") {
    return [`Potwierdź logowanie w mObywatelu w 5 minut: ${c.sent ? "telefon już go pokazuje" : "na telefonie dotknij „Zaloguj w mObywatelu”"}, potem „Udostępnij dane”.`];
  }
  if (c?.state === "reading") return ["Czytam skrzynkę… Odśwież za minutę."];
  const read = box ? [`Skrzynka sprawdzona ${plDate(box.at)}: listów w Odebranych ${box.letters.length}.`] : [];
  return c?.state === "error" ? [`Sprawdzanie skrzynki nie wyszło: ${c.error}. Spróbuj znowu.`, ...read] : read;
}

const SEARCH = { label: "Sprawdź w wyszukiwarce CEIDG", url: "https://www.biznes.gov.pl/pl/wyszukiwarka-firm/" };

export function adeStep(f: AdeFacts): Step {
  const keyAction = { label: "Wklej klucz API CEIDG", path: "/api/year-end/ceidg-key",
    input: { label: "Klucz API CEIDG (JWT z dane.biznes.gov.pl)", hint: "eyJ…" } };
  const box = { label: "Otwórz skrzynkę e-Doręczeń", url: "https://edoreczenia.gov.pl" };
  const p = f.publicAde, m = f.mailAde, ade = adeOf(f);
  if (ade) {
    const read = "Listy z urzędów czytasz na edoreczenia.gov.pl albo w mObywatelu.";
    const first = f.now || p?.ade ? `${f.now ? "CEIDG pokazuje" : `Wyszukiwarka firm CEIDG (${plDate(p!.at)}) pokazuje`} Twój adres do e-Doręczeń: ${ade}. ${read}`
      : `Gmail: adres do e-Doręczeń ${ade} założony ${plDate(m!.created!)}${m!.active ? `, skrzynka aktywna od ${plDate(m!.active)}` : ""} `
        + `(e-maile z edoreczenia.gov.pl i Poczty Polskiej). ${read}`;
    const letters = letterLines(m, f.box, ade, f.today ?? ""), waiting = letters.some((l) => l.startsWith("Poczta")), off = !f.now && !p?.ade && !m!.active;
    const c = f.check, link = c?.state === "waiting" ? [{ label: "Zaloguj w mObywatelu", url: c.link! }] : [];
    return { title: "Skrzynka e-Doręczeń", state: off ? "todo" : waiting ? "info" : "done",
      copies: [{ label: "Adres do e-Doręczeń", value: ade }], links: [...link, box],
      ...(off ? {} : { action: { label: "Sprawdź skrzynkę (potwierdzisz w mObywatelu)", path: "/api/year-end/ade/check" } }),
      lines: [first, ...(off ? ["Nie widzę e-maila o aktywacji skrzynki. Aktywuj ją: biznes.gov.pl > Konto Przedsiębiorcy > e-Doręczenia > Aktywuj."] : []),
        ...(off ? [] : [CHECK]), ...checkLines(c, f.box?.ade === ade ? f.box : null), ...letters] };
  }
  if (f.now) {
    return { title: "Skrzynka e-Doręczeń", state: "todo", links: [{ label: "Załóż skrzynkę (biznes.gov.pl)", url: "https://www.biznes.gov.pl/pl/e-doreczenia" }],
      lines: ["CEIDG nie pokazuje adresu do e-Doręczeń, a każda firma z CEIDG musi go mieć od 1 października 2026.",
        "Załóż skrzynkę za darmo u publicznego dostawcy: biznes.gov.pl > e-Doręczenia (Profil Zaufany lub mObywatel). Adres trafi do CEIDG sam."] };
  }
  const search = !p ? [] : p.error ? [`Wyszukiwarka firm CEIDG (${plDate(p.at)}): ${p.error}. Aplikacja zapyta znowu za godzinę.`]
    : [`Wyszukiwarka firm CEIDG (${plDate(p.at)}) nie pokazuje adresu do e-Doręczeń. Sprawdź tam sam albo na edoreczenia.gov.pl.`];
  return {
    title: "Skrzynka e-Doręczeń", state: "info", links: [box, SEARCH, { label: "Klucz API CEIDG (dane.biznes.gov.pl)", url: "https://dane.biznes.gov.pl" }],
    lines: [
      ...(f.nowError ? [`CEIDG nie odpowiedział (${f.nowError}); poniżej to, co wiadomo bez niego.`] : []),
      ...search,
      f.form?.adeAsked
        ? `Wniosek CEIDG z ${f.form.date} zakładał skrzynkę u publicznego dostawcy (powiadomienia na ${f.form.adeEmail || "Twój e-mail"}). Czy działa, `
          + "zobaczysz po zalogowaniu na edoreczenia.gov.pl albo w mObywatelu."
        : "Każda firma z CEIDG musi mieć adres do e-Doręczeń od 1 października 2026. Sprawdź na edoreczenia.gov.pl albo w mObywatelu.",
      ...(f.key ? [] : ["Aplikacja pyta wyszukiwarkę firm CEIDG raz dziennie. Pewniej działa jednorazowy, darmowy klucz do API CEIDG: na dane.biznes.gov.pl "
        + "załóż konto (Profil Zaufany), złóż wniosek o dostęp do API, skopiuj klucz (JWT) i wklej go tutaj."]),
    ],
    ...(f.key ? {} : { action: keyAction }),
  };
}
