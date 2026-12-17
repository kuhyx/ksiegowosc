// GET /api/bank-switch: the move of the firm's money from the provider's account (UniCredit) to an mBank firm account of
// your own, as the app's step screen (lib/ui/steps_screen.dart): the same checks as `ksiegowosc bank switch`
// (tools/bank/src/switch-cli.ts: the account, the VAT white list, the client told, the bank link, the newest
// invoice), in Polish, with what to open and copy. POST /api/bank-switch { value }: the new account number;
// POST /api/bank-switch/told: you sent the client the note. Session only, never cached.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import type { IsoDate } from "@ksiegowosc/domain";
import { type TaxForm, formOf } from "@ksiegowosc/provider-export/snapshot";
import type { Io } from "@ksiegowosc/bank/io";
import { paths, today } from "@ksiegowosc/bank/io";
import { MBANK, recordSwitch, switchFacts, switchSteps } from "@ksiegowosc/bank/switch-cli";
import { type BankGuideFacts, MBANK_FORM, ceidgAccountGuide, mbankGuide } from "./bank-guide";
import { countryOf } from "./mbank-form-pages";
import { LINK_CMD, clientGuide, invoiceAccountGuide, linkGuide } from "./bank-switch-guides";
import { CEIDG_CHANGE } from "./ryczalt-guide";
import { type Step, type Steps, plDate } from "./steps";
import { yearEndYear } from "./year-end-route";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";

export interface BankSwitchDeps {
  io: () => Io;
  /** The books, for the firm's start day (mBank's promotion is for young firms); the guide does without them. */
  load?: () => Promise<{ settings: { firmStart?: string; form?: Record<string, TaxForm> }; account?: unknown;
    books?: { sales: { issueDate: string; buyer: { country: string } }[] } }>;
  /** The contract (contract.json): the client and its newest monthly net, for the form's turnover question. */
  contract?: () => { client: string; rates: { net: string }[] } | undefined;
}

type Facts = Parameters<typeof switchSteps>[0];

/** 26 digits as "61 1090 1014 ...". */
export const nrbSpaced = (n: string) => `${n.slice(0, 2)} ${n.slice(2).replace(/(.{4})/g, "$1 ").trim()}`;

export function bankSwitchOf(x: Facts, note: string, o: BankGuideFacts = {}): Steps {
  const done = switchSteps(x).map((s) => s.done), acc = x.account ? nrbSpaced(x.account) : "";
  const st = (i: number): Step["state"] => (done[i] ? "done" : "todo");
  const accCopy = acc ? [{ label: "Numer konta", value: acc }] : [];
  const first = acc ? [] : ["Najpierw krok 1: konto i jego numer."];
  const steps: Step[] = [
    {
      title: "Konto firmowe w mBanku", state: st(0), ...(done[0] || !o.ryczaltFrom ? {} : { from: o.ryczaltFrom }),
      lines: done[0] ? [`Twoje konto: ${acc} (${x.bankName}).`] : [
        ...(o.ryczaltFrom ? [`Załóż je, gdy firma jest już na ryczałcie (od ${plDate(o.ryczaltFrom)}, po oświadczeniu w CEIDG): wniosek pyta o formę opodatkowania i księgi, więc potem nic nie zmieniasz.`] : []),
        "Masz już prywatne konto w mBanku, więc wszystko zrobisz online, w ok. 15 minut: wniosek, logowanie, umowa.",
        "Wybierz mBiznes konto Standard. mBiznes Start po roku samo staje się kontem Komfort za 25 zł miesięcznie.",
        "Gdy masz numer konta (26 cyfr), wpisz go tutaj: aplikacja sprawdzi go i poprowadzi dalej.",
        "„Krok po kroku” pokazuje każdy ekran.",
      ],
      links: [{ label: "Wniosek o konto firmowe (mBank)", url: MBANK_FORM }, { label: "mBiznes konto Standard: opis i cennik", url: MBANK }],
      ...(done[0] ? {} : { guide: mbankGuide(o) }),
      action: { label: done[0] ? "Zmień numer konta" : "Wpisz numer nowego konta", path: "/api/bank-switch",
        input: { label: "Numer nowego konta (26 cyfr)", hint: "61 1140 2004 …" } },
    },
    {
      title: "Konto w CEIDG (biała lista VAT)", state: st(1), copies: accCopy, links: [{ label: "Zmień dane w CEIDG", url: CEIDG_CHANGE }],
      ...(done[1] ? {} : { guide: ceidgAccountGuide(x.account, o.today) }),
      lines: [...first,
        "biznes.gov.pl > Zmień dane firmy w CEIDG > pole 22.1 „Rachunek firmowy” > dodaj nowy numer, w ciągu 7 dni od otwarcia.",
        "Wykaz podatników VAT (biała lista) pokazuje go po 1–3 dniach. Aplikacja sprawdza to sama za każdym razem.",
        ...(acc && x.onWhiteList === undefined ? ["Wykaz nie odpowiedział teraz: spróbuj za chwilę."] : []),
        ...(done[1] ? ["Biała lista już pokazuje to konto."] : [])],
    },
    {
      title: "Klient zna nowe konto", state: st(2), ...(acc ? { copies: [{ label: "Wiadomość do klienta (po angielsku)", value: note }] } : {}),
      lines: done[2] ? [`Wysłane (${x.clientTold}). Kolejne faktury podają nowe konto.`] : [...first,
        "Wyślij klientowi gotową wiadomość (kopiuj): nowy IBAN, bank i SWIFT. Potem dotknij „Wysłałem”."],
      ...(done[2] ? {} : { guide: clientGuide(acc) }),
      ...(acc && !done[2] ? { action: { label: "Wysłałem", path: "/api/bank-switch/told" } } : {}),
    },
    {
      title: `Aplikacja czyta ${x.bankName ?? "nowy bank"}`, state: st(3),
      lines: done[3] ? ["Połączone: saldo i wpłaty przychodzą z nowego konta."] : [...first,
        "Raz, na komputerze: połącz nowe konto w trybie tylko do odczytu (PSD2). Zaloguj się do mBanku, gdy otworzy się strona."],
      ...(done[3] ? {} : { guide: linkGuide() }),
      ...(acc && !done[3] ? { copies: [{ label: "Polecenie na komputerze", value: LINK_CMD }] } : {}),
    },
    {
      title: "Faktury z nowym kontem (Biuro)", state: st(4), copies: accCopy, links: [{ label: "Otwórz biuro", url: PROVIDER.app }],
      lines: [...first,
        "Biuro > Ustawienia > Faktury > Konta bankowe > „dodaj nowe konto”, potem „Ustaw jako konto domyślne”.",
        "W aplikacji biura na telefonie: ikona osoby > Ustawienia > Numer konta na fakturze > Dodaj nowe konto.",
        x.lastInvoice ? `Najnowsza faktura (${x.lastInvoice.number}) ${done[4] ? "podaje już nowe konto." : "podaje jeszcze stare konto."}`
          : "Ten krok odhacza się sam, gdy najnowsza faktura pokaże nowe konto.",
        ...(done[4] ? [] : ["Kopia z biura przychodzi codziennie o 8:00, więc ten krok odhaczy się sam po następnej fakturze."])],
      ...(done[4] ? {} : { guide: invoiceAccountGuide(acc, x.lastInvoice, o) }),
    },
    {
      title: "Stare konto biura (UniCredit)", state: "info",
      lines: ["Od teraz płać ZUS i podatki z nowego konta.",
        "Konto biura działa tylko przy płatnym planie biura (regulamin Usługi Bankowe od UniCredit, §3 ust. 8). "
          + "Zamknij je na końcu, gdy odejdziesz z biura, po przelaniu z niego reszty pieniędzy."],
    },
  ];
  const n = done.filter(Boolean).length;
  return {
    title: "Zmiana konta firmowego",
    intro: n === done.length ? "Gotowe: faktury podają nowe konto. Zostało tylko zamknąć stare, gdy odejdziesz z biura."
      : `Przenosiny pieniędzy firmy na Twoje konto w mBanku: zrobione ${n} z ${done.length}. Aplikacja sprawdza każdy krok sama.`,
    steps, warnings: [], source: "company.json, wykaz podatników VAT, połączenie z bankiem, najnowsza faktura z biura",
  };
}

export function bankSwitchRoute(app: Hono, d: BankSwitchDeps | undefined): void {
  if (!d) return;
  const show = async (argv: string[]) => {
    let firmStart: string | undefined, regon: string | undefined, forms: Record<string, TaxForm> | undefined, country: string | undefined,
      phone: string | undefined, plan: BankGuideFacts["plan"];
    try {
      type Firm = { company_data?: { regon?: string; phone_number?: string }; current_subscription?: { name?: string; expired_on?: string } };
      const b = await d.load?.(), a = b?.account as Firm | Firm[] | undefined, acct = Array.isArray(a) ? a[0] : a, firm = acct?.company_data;
      firmStart = b?.settings.firmStart, regon = firm?.regon || undefined, phone = firm?.phone_number || undefined;
      const sub = acct?.current_subscription;
      plan = sub?.name && sub.expired_on ? { name: sub.name, until: sub.expired_on } : undefined;
      forms = b?.settings.form;
      country = countryOf(b?.books?.sales ?? []);
    } catch { /* no books now: the guide shows the usual prices */ }
    const io = d.io(), day = today(io.now()) as IsoDate, form = forms ? formOf({ form: forms }, day.slice(0, 4)) : undefined;
    // The account waits for ryczałt (Koniec roku's step 'Forma opodatkowania'): till the books show it for the coming year.
    const next = String(yearEndYear(day) + 1), toRyczalt = forms && form !== "ryczalt12" && formOf({ form: forms }, next) !== "ryczalt12";
    const c = recordSwitch(argv, io), f = join(paths(io.home).bank, "new-account-note.txt"), k = d.contract?.();
    const net = Number(k?.rates.at(-1)?.net);
    const o: BankGuideFacts = { today: day, firmStart, form, nip: c.nip ? String(c.nip) : undefined, regon,
      name: c.name, address: c.addressL1, client: k?.client, clientCountry: country, phone, plan, monthlyNet: net > 0 ? net : undefined,
      ...(toRyczalt ? { ryczaltFrom: `${next}-01-01` as IsoDate } : {}) };
    return bankSwitchOf(await switchFacts(io, c), existsSync(f) ? readFileSync(f, "utf8") : "", o);
  };
  app.get("/api/bank-switch", async (c) => (c.header("Cache-Control", "no-store"), c.json(await show([]))));
  app.post("/api/bank-switch", async (c) => {
    const value = String(((await c.req.json().catch(() => ({}))) as { value?: unknown }).value ?? "").replace(/\s/g, "");
    if (!/^(PL)?\d{26}$/i.test(value)) return c.json({ error: "Numer konta ma 26 cyfr (bez PL albo z PL na początku)." }, 400);
    try {
      await show([value]);
    } catch (e) {
      const m = (e as Error).message;
      return c.json({ error: m.includes("IBAN") ? "Ten numer nie przechodzi kontroli IBAN: literówka?" : "Nie znam banku o tym numerze: to konto w mBanku?" }, 400);
    }
    return c.json({ said: "Numer zapisany. Wiadomość do klienta jest gotowa w kroku 3." });
  });
  app.post("/api/bank-switch/told", async (c) => (await show(["told"]), c.json({ said: "Zapisane: klient zna nowe konto." })));
}
