// GET /api/year-end: what the end of a tax year asks of a one-person firm (the law and the usual year-end checks), for the app's "Koniec roku" screen (docs/app.md): the zero spis z natury (the app makes
// it: POST /api/year-end/remanent), the year's documents in the provider's app, the PKD codes and the e-Doręczenia box (CEIDG:
// the API with your key, POST /api/year-end/ceidg-key, else its public search, else the CEIDG-1; ade-step.ts), the tax
// form of the next year, the PIT-11 of another payer and the PIT-36 to send (pit36-file.ts). The year: this one in
// December, else the last one. Session only.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { Hono } from "hono";
import { type IsoDate, type Purchase, type Sale, deadline } from "@ksiegowosc/domain";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";
import { type Settings, formOf } from "@ksiegowosc/provider-export/snapshot";
import { type Accountant, accountantStep, plural, readAccountant } from "./accountant";
import type { MailAde } from "./ade-mail";
import type { AdeBox } from "./ade-box";
import type { AdeChecker, CheckState } from "./ade-box-check";
import { adeOf, adeStep } from "./ade-step";
import { type CeidgForm, type CeidgNow, ceidgForm, ceidgNow, looksLikeJwt, readCeidgToken, saveCeidgToken } from "./ceidg";
import type { PublicAde } from "./ceidg-public";
import { pit11Route, pit11Step } from "./pit11-step";
import { pit36Parts, readParts } from "./pit36-file";
import { zl } from "./pit36-route";
import { CEIDG_CHANGE, mbankBooksPages, ryczaltGuide } from "./ryczalt-guide";
import type { Mail } from "./smtp";
import { adoptSigned, remanentFirm, remanentHtml, remanentName, remanentStep } from "./remanent";
import { autoSend } from "./remanent-send";
import { type Step, type Steps, plDate } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface YearEndData { snapshot: string; books: { sales: Sale[]; buys: Purchase[] }; account: any; settings: Settings }
export interface YearEndDeps {
  load: () => Promise<YearEndData>;
  today: () => IsoDate;
  /** ~/.config/ksiegowosc: the CEIDG key. */
  config: string;
  /** provider-manual: the transfer proofs and the CEIDG-1. */
  manual: string;
  /** "Dokumenty firmy" (share/documents): where the spis z natury goes. */
  documents: string;
  pdf: (html: string, out: string) => void;
  /** ~/Downloads: a spis signed on podpis zaufany at the PC lands there. */
  downloads?: string;
  fetch?: typeof fetch;
  /** Reads a new PIT-11 into tax.json first (pit11-sync.ts). */
  pit11?: () => void;
  /** With no CEIDG key: the public search's last answer (ceidg-public.ts publicAdeNow, which asks again once a day). */
  publicAde?: (nip: string, today: IsoDate) => PublicAde | null;
  /** When CEIDG has no answer: the mails about the box in Gmail (ade-mail.ts mailAdeNow; `since`: the CEIDG-1 day). */
  mailAde?: (today: IsoDate, since: string) => MailAde | null;
  /** What the firm's box showed when last read (ade-box.ts). */
  adeBox?: () => AdeBox | null;
  /** "Sprawdź skrzynkę": opens the box itself, you confirm in mObywatel (ade-box-check.ts). */
  adeCheck?: AdeChecker;
  /** Sends a mail from your Gmail (smtp.ts gmailSend): the signed spis to the accountant (remanent-send.ts). */
  send?: (m: Mail) => Promise<void>;
  /** Looks in Gmail's Sent for the year's reply to the accountant, in the background (sent-mail.ts refreshSent). */
  sentMail?: (year: number) => void;
  /** The step "PIT-36 za YYYY" (pit36-file.ts pit36Stepper), the last one. */
  pit36?: (d: YearEndData, year: number, today: IsoDate) => Step | null;
}

/** What yearEndOf needs beyond the books: found on disk and in CEIDG by the route. */
export interface YearEndFacts {
  remanent: boolean; signed?: boolean; proofs: string[]; form: CeidgForm | null; now?: CeidgNow | null; nowError?: string; key: boolean;
  publicAde?: PublicAde | null;
  mailAde?: MailAde | null;
  box?: AdeBox | null;
  check?: CheckState | null;
  /** Why the signed spis did not go to the accountant by itself (remanent-send.ts autoSend). */
  unsent?: string | null;
  /** accountant.json: the accountant's e-mail and when the year-end one went (accountant.ts). */
  accountant?: Accountant;
  pit36?: Step[];
}

const two = (xs: string[]) => [...new Set(xs)].sort().join(", ");

export const yearEndYear = (today: IsoDate) => Number(today.slice(0, 4)) - (today.slice(5, 7) === "12" ? 0 : 1);

/** The transfer proofs of the year in the provider's copy, by kind, from their file names (`proofs` of provider.json). */
export function proofLine(files: string[], year: number, p = PROVIDER.proofs): string {
  const re = (s: string) => new RegExp(s.replaceAll("YYYY", String(year)).replaceAll("YY", String(year).slice(2)));
  const of = files.filter((f) => re(p.year).test(f));
  const zus = of.flatMap((f) => f.match(re(p.zus))?.[1] ?? []);
  const pit = of.flatMap((f) => f.match(re(p.pit))?.[1] ?? []);
  const fee = of.filter((f) => re(p.fee).test(f)).length, other = of.length - zus.length - pit.length - fee;
  const parts = [zus.length && `ZUS za miesiące ${two(zus)}`, pit.length && `PIT-5 za ${two(pit)}`, fee && `opłata biura ${fee}`,
    other && `inne przelewy ${other}`].filter(Boolean);
  return `Potwierdzenia przelewów ${year} w kopii z biura: ${of.length}${parts.length ? ` (${parts.join("; ")})` : ""}. Gdy płacisz ZUS `
    + "lub podatek sam z banku, pobierz potwierdzenie w aplikacji banku i dodaj je w biurze.";
}

function documentsStep(d: YearEndData, year: number, today: IsoDate, f: YearEndFacts): Step {
  const sales = d.books.sales.filter((s) => s.issueDate.startsWith(`${year}-`)).sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const buys = d.books.buys.filter((b) => b.issueDate.startsWith(`${year}-`)), last = sales.at(-1);
  const outside = buys.filter((b) => b.ksef.mode === "outside" || b.kind === "import-28b");
  const names = new Map<string, number>();
  for (const b of outside) {
    const n = `${b.seller.name}${b.seller.country !== "PL" ? ` (${b.seller.country})` : ""}`;
    names.set(n, (names.get(n) ?? 0) + 1);
  }
  const december = today.startsWith(`${year}-12`) && !sales.some((s) => s.issueDate.startsWith(`${year}-12`));
  return {
    title: `Dokumenty za ${year} w biurze`, state: "info",
    lines: [
      `Sprzedaż: ${plural(sales.length, ["faktura", "faktury", "faktur"])}, razem ${zl(sales.reduce((a, s) => a + s.net, 0))}${last ? `; ostatnia ${last.number} z ${last.issueDate}` : ""}.`,
      ...(december ? ["Faktury za grudzień jeszcze nie ma w biurze: wystaw ją, a kopia z biura ją pokaże."] : []),
      `Koszty: ${plural(buys.length, ["dokument", "dokumenty", "dokumentów"])}, razem ${zl(buys.reduce((a, b) => a + b.net, 0))} netto, wszystkie już w biurze.`
        + (outside.length ? ` Spoza KSeF lub z zagranicy: ${[...names].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(", ")}.` : ""),
      proofLine(f.proofs, year),
      "Dotacje, zasiłki, najem prywatny: aplikacja żadnych nie zna. Jeśli były, napisz o nich do biura.",
    ],
  };
}

export const GOFIN_PKD = "https://kalkulatory.gofin.pl/kalkulatory/kalkulator-pkd";

function pkdStep(f: YearEndFacts): Step | null {
  const pkd = f.now?.pkd || f.form?.pkd;
  if (!pkd) return null;
  const others = (f.now ? f.now.others : f.form?.others) ?? [];
  const old = f.now?.pkdYear === "2007";
  const lines = [
    f.now ? `W CEIDG (dziś): główny kod ${pkd}${others.length ? `, pozostałe ${others.join(", ")}` : ""}.`
      : `We wniosku CEIDG z ${f.form!.date}: główny kod ${pkd}${others.length ? `, pozostałe ${others.join(", ")}` : ""}.`,
    old ? "To kody PKD 2007: zmień je w CEIDG na PKD 2025 (Zmień dane w CEIDG > Rodzaje działalności), zanim CEIDG zrobi to sam."
      : f.now?.pkdYear === "2025" ? "To już kody PKD 2025: nic do zmiany."
      : "CEIDG od 2025 r. zapisuje nowe firmy kodami PKD 2025: firma założona później nie musi nic zmieniać.",
    "Sprawdzisz to w kalkulatorze PKD gofin: kod PKD 2007 daje jego odpowiednik w PKD 2025.",
  ];
  return { title: "Kody PKD", state: old ? "todo" : "done", lines, copies: [{ label: "Kod PKD", value: pkd }],
    links: [...(old ? [{ label: "Zmień dane w CEIDG", url: CEIDG_CHANGE }] : []), { label: "Kalkulator PKD (gofin)", url: GOFIN_PKD }] };
}

export function formStep(d: YearEndData, year: number): Step {
  const next = year + 1, due = deadline(`${next}-02-20`), was = formOf(d.settings, year), will = formOf(d.settings, next);
  if (will !== was) {
    const ryczalt = will === "ryczalt12";
    return { title: `Forma opodatkowania w ${next}`, state: "done",
      lines: [`W ${next}: ${ryczalt ? "ryczałt 12%" : will === "liniowy" ? "podatek liniowy 19%" : "skala"} (Biuro lub tax.json). Aplikacja liczy już ${next} tak.`,
        ...(ryczalt ? ["Konto firmowe w mBanku? Powiedz mBankowi o ryczałcie: Krok po kroku pokaże gdzie."] : [])],
      ...(ryczalt ? { guide: { label: "Krok po kroku", pages: mbankBooksPages(next) } } : {}) };
  }
  return {
    title: `Forma opodatkowania w ${next}: ryczałt`, state: "todo", from: `${next}-01-01`, due,
    lines: [
      `Ryczałt od ${next} wybierasz oświadczeniem w CEIDG (art. 9 ust. 1 i 1c ustawy o ryczałcie): wniosek o zmianę wpisu, `
        + "pole 16, ryczałt od przychodów ewidencjonowanych. Krok po kroku pokaże, co kliknąć.",
      `Termin: 20. dzień miesiąca po pierwszym przychodzie roku. Faktura za styczeń (31 stycznia) daje ${plDate(due)}; najlepiej zrób to w styczniu.`,
      `Nie wcześniej niż 1 stycznia ${next}: CEIDG nie przyjmie daty zmiany z przyszłości. Od 1 stycznia przypomni Ci o tym notatka dnia.`,
      "Stawka dla usług IT: 12% przychodu. Koszty przestają się liczyć, a składka zdrowotna zależy od przychodu roku (progi 60 000 i 300 000 zł).",
      `Potem napisz do biura, że ${next} rozliczasz ryczałtem 12%. Aplikacja przejdzie na ryczałt sama, gdy biuro pokaże nową formę.`,
      "Zostajesz na skali? Nic nie robisz.",
    ],
    links: [{ label: "Zmień dane w CEIDG", url: CEIDG_CHANGE }],
    guide: ryczaltGuide(next, due),
  };
}

export function yearEndOf(d: YearEndData, today: IsoDate, f: YearEndFacts): Steps {
  const year = yearEndYear(today), kpir = formOf(d.settings, year) !== "ryczalt12";
  const steps = [kpir ? remanentStep(year, today, { ...f, sent: f.accountant?.spis[String(year)] }) : null, documentsStep(d, year, today, f), pkdStep(f), adeStep({ ...f, today }), formStep(d, year),
    accountantStep(d, year, today, { pkd: f.now?.pkd || f.form?.pkd, pkdYear: f.now?.pkdYear, ade: adeOf(f),
      ...(!f.now && !f.publicAde?.ade && f.mailAde?.active ? { adeActive: f.mailAde.active } : {}),
      ...(f.form?.adeAsked ? { adeAsked: f.form.date } : {}) }, f.accountant ?? { email: null, mailed: {}, spis: {} }), pit11Step(d.settings, year), ...(f.pit36 ?? [])]
    .filter((s): s is Step => s !== null);
  return {
    title: `Koniec roku ${year}`,
    intro: `Co zamyka rok ${year} w firmie: zrobione ma zielony znak, do zrobienia ma termin. Nic nie jest wysyłane bez Ciebie.`,
    steps, warnings: [...(f.nowError ? [`CEIDG: ${f.nowError}`] : []), ...(f.unsent ? [f.unsent] : [])],
    source: `księgi z biura (kopia ${basename(d.snapshot)}), tax.json, ${f.now ? "API CEIDG" : `${f.publicAde?.ade ? "wyszukiwarka firm CEIDG, " : f.mailAde?.ade ? "Gmail (e-Doręczenia), " : ""}wniosek CEIDG z biura`}`,
  };
}

export function yearEndRoute(app: Hono, x: YearEndDeps): void {
  let ade = ""; // the box's address, as the last GET found it
  const nip = (d: YearEndData) => String((Array.isArray(d.account) ? d.account[0] : d.account)?.firm?.tax_id ?? "").replace(/\D/g, "");
  app.get("/api/year-end", async (c) => {
    c.header("Cache-Control", "no-store");
    x.pit11?.();
    const d = await x.load(), today = x.today(), year = yearEndYear(today), token = readCeidgToken(x.config);
    const proofDir = join(x.manual, PROVIDER.proofs.folder);
    const draft = join(x.documents, remanentName(year));
    if (!existsSync(draft) && formOf(d.settings, year) !== "ryczalt12") {
      mkdirSync(x.documents, { recursive: true });
      x.pdf(remanentHtml(remanentFirm(d.account), year), draft);
    }
    const unsent = await autoSend(x, year, x.downloads); // signed with podpis zaufany: from Downloads to the accountant
    x.sentMail?.(year);
    const f: YearEndFacts = { remanent: existsSync(draft), // signed from 31 December only: the stock of that day
      signed: today >= `${year}-12-31` && adoptSigned(x.documents, [join(x.documents, "z-telefonu"), ...(x.downloads ? [x.downloads] : [])], year),
      key: token !== null, form: ceidgForm(x.manual), accountant: readAccountant(x.config), unsent,
      proofs: existsSync(proofDir) ? readdirSync(proofDir) : [] };
    if (token) {
      try {
        f.now = await ceidgNow(nip(d), token, x.fetch);
      } catch (e) {
        f.nowError = (e as Error).message;
      }
    } else {
      f.publicAde = x.publicAde?.(nip(d), today);
      if (!f.publicAde?.ade) f.mailAde = x.mailAde?.(today, f.form?.date ?? "");
    }
    f.box = x.adeBox?.();
    f.check = x.adeCheck?.state();
    const pit36 = x.pit36?.(d, year, today);
    if (pit36) f.pit36 = pit36Parts(pit36, year, readParts(x.config)[year] ?? {});
    ade = adeOf(f);
    return c.json(yearEndOf(d, today, f));
  });
  app.post("/api/year-end/ade/check", (c) => !x.adeCheck || !ade ? c.json({ error: "Nie znam adresu skrzynki: otwórz najpierw Koniec roku." }, 400)
    : c.json(x.adeCheck.start(ade)));
  app.post("/api/year-end/remanent", async (c) => {
    const d = await x.load(), year = yearEndYear(x.today());
    mkdirSync(x.documents, { recursive: true });
    x.pdf(remanentHtml(remanentFirm(d.account), year), join(x.documents, remanentName(year)));
    return c.json({ said: `Gotowy: ${remanentName(year)} w Dokumentach firmy. Podpisz go i dodaj w biurze do 5 stycznia.` });
  });
  app.post("/api/year-end/ceidg-key", async (c) => {
    const value = String(((await c.req.json().catch(() => ({}))) as { value?: unknown }).value ?? "").trim();
    if (!looksLikeJwt(value)) return c.json({ error: "To nie wygląda na klucz API CEIDG (trzy części oddzielone kropkami)." }, 400);
    const d = await x.load();
    try {
      await ceidgNow(nip(d), value, x.fetch);
    } catch (e) {
      return c.json({ error: `CEIDG nie przyjął klucza (${(e as Error).message}).` }, 400);
    }
    saveCeidgToken(x.config, value);
    return c.json({ said: "Klucz zapisany: aplikacja sprawdza teraz CEIDG sama." });
  });
  pit11Route(app, { settings: async () => (await x.load()).settings, year: () => yearEndYear(x.today()), pit11: x.pit11 });
}
