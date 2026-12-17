// The PIT-36 of the dry run (pit36-dry.ts) on the MF's own print forms: PIT-36 with its PIT/B, each value in its
// box (druk.ts lays them on the PDF). For one taxpayer on the scale with a firm (KPiR) and the PIT-11 of another
// payer: part B from the CEIDG-1 the firm was set up with (name, birth date, home address with województwo, powiat
// and gmina), the NIP from the provider (one who runs a firm files with the NIP, so PESEL is struck out), the office from
// tax.json; the firm in row 3 of part E and on PIT/B, the PIT-11s in row 5 (an umowa zlecenia: poz. 103 and 104
// too), the pay the young are free of in part D; the social ZUS (F), the base and the tax (H to K), the PIT-5
// advance of each month (L.1; paid, as the app keeps them paid) and what is left to pay or comes back (N).
// The box numbers are those of one version of the form: FORMS gives the one for each year.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Grosze } from "@ksiegowosc/domain";
import type { DryRun } from "@ksiegowosc/provider-export/pit36-dry";
import type { Fill } from "./druk";
import { type DrukCheck, newerPit36 } from "./druk-check";
import { guessGroups } from "./pit36-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Druk { name: string; url: string }
export interface FormSet { pit36: Druk; pitb: Druk; version: string; forYear: number; v36: number }

const PIT36_32: FormSet = {
  version: "PIT-36(32) i PIT/B(22)", forYear: 2025, v36: 32,
  pit36: { name: "PIT-36(32).pdf", url: "https://www.gov.pl/attachment/99d2a7a6-437b-4093-b125-4670cce7a428" },
  pitb: { name: "PIT-B(22).pdf", url: "https://www.gov.pl/attachment/07001450-8251-47ac-a7e3-e2ba64127598" },
};
/** The print forms (podatki.gov.pl, Formularze do druku PIT) by tax year. 2026: the MF has not given PIT-36(33) yet
 * (checked 2026-12-12), so the 2025 one stands in. */
export const FORMS: Record<number, FormSet> = { 2025: PIT36_32, 2026: PIT36_32 };
export const DRUKI_PAGE = "https://www.podatki.gov.pl/pit/formularze-do-druku-pit/";

export interface Person {
  nip: string; surname: string; name: string; born: string; country: string; voivodeship: string; county: string;
  commune: string; street: string; house: string; flat: string; city: string; postal: string; office: string;
}

const tag = (xml: string, t: string) => xml.match(new RegExp(`<(?:\\w+:)?${t}\\b[^>]*>([^<]*)<`))?.[1]?.trim() ?? "";
const block = (xml: string, t: string) => xml.match(new RegExp(`<(?:\\w+:)?${t}\\b[^>]*>[\\s\\S]*?</(?:\\w+:)?${t}>`))?.[0] ?? "";

/** "2000-05-01" or a PESEL → "01052000". */
export function bornOf(date: string, pesel: string | undefined): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (d) return `${d[3]}${d[2]}${d[1]}`;
  const p = /^(\d{2})(\d{2})(\d{2})\d{5}$/.exec(pesel ?? "");
  if (!p) return "";
  const m = Number(p[2]), century = m > 80 ? 1800 : m > 60 ? 2200 : m > 40 ? 2100 : m > 20 ? 2000 : 1900;
  return `${p[3]}${String(m % 20).padStart(2, "0")}${century + Number(p[1])}`;
}

/** The taxpayer for part B: the CEIDG-1 (provider-manual) first, the provider's account where it is not there. */
export function personOf(account: any, settings: { pesel?: string; taxOfficeName?: string }, manual?: string): Person {
  const c = (Array.isArray(account) ? account[0] : account)?.company_data ?? {};
  const f = manual ? join(manual, "Załączniki z CEiDG", "wniosek_ceidg.xml") : "";
  const xml = f && existsSync(f) ? readFileSync(f, "utf8") : "", who = block(xml, "DaneWnioskodawcy"), home = block(xml, "AdresZamieszkania");
  const or = (a: string, b: unknown) => a || String(b ?? "");
  return {
    nip: String(c.tax_id ?? "").replace(/\D/g, ""), surname: or(tag(who, "Nazwisko"), c.owner_surname ?? c.last_name),
    name: or(tag(who, "Imie"), c.owner_name ?? c.first_name), born: bornOf(tag(who, "DataUrodzenia"), settings.pesel),
    country: home && tag(home, "Kraj") !== "PL" ? tag(home, "Kraj") : "Polska", voivodeship: tag(home, "Wojewodztwo"),
    county: tag(home, "Powiat"), commune: tag(home, "Gmina"), street: or(tag(home, "Ulica"), c.street_name),
    house: or(tag(home, "Budynek"), home ? "" : c.street_number), flat: or(tag(home, "Lokal"), home ? "" : c.flat_number),
    city: or(tag(home, "Miejscowosc"), c.city), postal: or(tag(home, "KodPocztowy"), c.postal_code), office: settings.taxOfficeName ?? "",
  };
}

const pos = (g: number) => (g > 0 ? g : 0);
const zl = (g: number) => Math.round(g / 100);

/** The boxes of PIT-36(32) and PIT/B(22). `free`: pay of the PIT-11s free of tax (the young, art. 21 ust. 1 pkt 148). */
export function pit36Fills(d: DryRun, p: Person, free: Grosze): { pit36: Fill[]; pitb: Fill[] } {
  const x = d.result, f = d.firm, gain = f.income - f.costs;
  const sum = (k: "pay" | "costs" | "advance") => d.jobs.reduce((t, j) => t + j[k], 0);
  const pay = sum("pay"), costs = sum("costs"), jobGain = pay - costs, jobAdvance = zl(sum("advance"));
  const firmAdvance = zl(f.advances), advances = firmAdvance + jobAdvance;
  const social = Math.min(x.socialZus, x.gains), afterSocial = x.gains - social, afterIkze = afterSocial - x.ikze, tax = zl(x.tax);
  const text = (n: number, s: string): Fill[] => (s ? [{ n, text: s }] : []);
  const gainOrLoss = (g: number, gainBox: number, lossBox: number): Fill[] => [g >= 0 ? { n: gainBox, amount: g } : { n: lossBox, amount: -g }];
  const months = (first: number, second: number) => d.months.map((m): Fill => {
    const i = Number(m.period.slice(5, 7)) - 1;
    return { n: i < 6 ? first + i : second + i - 6, zl: zl(m.advance) };
  });
  const pit36: Fill[] = [
    { n: 1, comb: p.nip }, { n: 1, strike: "PESEL" }, { n: 5, comb: String(d.year) },
    { n: 6, check: true, word: "indywidualnie" }, ...text(9, p.office), { n: 10, check: true, word: "złożenie" },
    ...text(12, p.surname), ...text(13, p.name), ...(p.born ? [{ n: 14, comb: p.born }] : []), ...text(15, p.country),
    ...text(16, p.voivodeship), ...text(17, p.county), ...text(18, p.commune), ...text(19, p.street), ...text(20, p.house),
    ...text(21, p.flat), ...text(22, p.city), ...text(23, p.postal),
    ...(free > 0 ? [{ n: 59, check: true } as Fill, { n: 69, amount: free }] : []),
    { n: 87, amount: f.income }, { n: 88, amount: f.costs }, ...gainOrLoss(gain, 89, 90), { n: 91, zl: firmAdvance },
    ...(d.jobs.length ? [
      { n: 98, amount: pay }, { n: 99, amount: costs }, ...gainOrLoss(jobGain, 100, 101), { n: 102, zl: jobAdvance },
      { n: 103, amount: pay }, { n: 104, amount: costs },
    ] as Fill[] : []),
    { n: 135, amount: f.income + pay }, { n: 136, amount: f.costs + costs }, { n: 137, amount: x.gains }, { n: 138, zl: advances },
    { n: 208, amount: social }, { n: 210, amount: afterSocial }, ...(x.ikze ? [{ n: 212, amount: x.ikze }] : []),
    { n: 232, amount: afterIkze }, { n: 280, amount: afterIkze }, { n: 286, amount: afterIkze }, { n: 290, amount: afterIkze },
    { n: 292, amount: afterIkze }, { n: 295, zl: zl(x.base) }, { n: 296, amount: x.tax }, { n: 301, amount: x.tax },
    { n: 304, amount: x.tax }, { n: 306, zl: tax }, { n: 307, amount: advances * 100 },
    { n: 308, amount: pos(tax - advances) * 100 }, { n: 309, amount: pos(advances - tax) * 100 },
    ...months(310, 334), { n: 340, zl: firmAdvance }, ...months(328, 355), { n: 361, zl: firmAdvance },
    { n: 419, zl: advances }, { n: 433, amount: pos(tax - advances) * 100 }, { n: 434, amount: pos(tax - advances) * 100 },
    { n: 435, amount: pos(advances - tax) * 100 }, { n: 436, amount: pos(advances - tax) * 100 },
    { n: 516, text: "1" }, ...(x.ikze ? [{ n: 525, text: "1" }] : []),
  ];
  const pitb: Fill[] = [
    { n: 1, comb: p.nip }, { n: 2, comb: String(d.year) }, { n: 3, comb: "01" }, ...text(4, p.surname), ...text(5, p.name),
    ...(p.born ? [{ n: 6, comb: p.born }] : []),
    { n: 7, amount: f.income }, { n: 8, amount: f.costs }, ...gainOrLoss(gain, 9, 10),
    { n: 22, amount: f.income }, { n: 23, amount: f.costs }, ...gainOrLoss(gain, 24, 25),
    ...(gain >= 0 ? [{ n: 29, amount: gain }] : [{ n: 27, amount: -gain }]),
    { n: 30, amount: f.income }, { n: 31, amount: f.costs }, ...gainOrLoss(gain, 32, 33),
  ];
  return { pit36, pitb };
}

/** What to know about the PDF: the stand-in form or a newer one out (`check`, druk-check.ts), what it leaves to you. */
export function formNotes(year: number, set: FormSet, d: DryRun, p: Person, check?: DrukCheck): string[] {
  const n: string[] = [], newer = check && newerPit36(check, year, set.v36);
  const asked = !check ? "" : check.error ? ` (nie sprawdzono na podatki.gov.pl ${check.day}: ${check.error})`
    : ` (sprawdzone na podatki.gov.pl ${check.day})`;
  if (newer) {
    n.push(`MF wydało już PIT-36(${newer.version}) za ${year}${asked}, a ten PDF jest jeszcze na ${set.version}. Kwoty są dobre, `
      + `ale numery pól trzeba przenieść na nowy druk (FORMS w pit36-form.ts): poproś o tę zmianę. Nowy druk: ${newer.url}`);
  } else if (set.forYear !== year) {
    n.push(`Na formularzu ${set.version} (za ${set.forYear}): MF nie wydało jeszcze druku za ${year}${asked}. Kwoty są dobre, ale `
      + `numery pól w nowym druku mogą się przesunąć. Złożyć trzeba już nowy druk albo e-deklarację.`);
  }
  if (d.guessed) n.push(`Część miesięcy jest przyjęta, nie z ksiąg (${guessGroups(d).join("; ")}): to jeszcze nie jest zeznanie do złożenia.`);
  if (d.result.ikze) n.push("Wpłata na IKZE (poz. 212) wymaga załącznika PIT/O: dodaj go w e-Urzędzie Skarbowym.");
  if (!p.voivodeship) n.push("Brak wniosku CEIDG-1 z adresem zamieszkania: uzupełnij województwo, powiat i gminę (poz. 16–18).");
  if (d.result.balance < 0) n.push("Część V (rachunek do zwrotu) jest pusta: urząd odda nadpłatę na konto podane wcześniej; inne wpisz w poz. 539.");
  n.push("Podpis (poz. 541) i data są Twoje. Najprościej złożyć to samo w e-Urzędzie Skarbowym (Twój e-PIT), przepisując kwoty.");
  return n;
}
