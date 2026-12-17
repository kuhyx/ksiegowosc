// The spis z natury (remanent) at the end of a tax year when the firm holds no goods: a zero one. The firm books on
// KPiR must make one at the end of each tax year (art. 24 ust. 2 ustawy o PIT; rozporządzenie Ministra Finansów
// i Gospodarki z 6 września 2025 r. w sprawie prowadzenia PKPiR, § 20 ust. 1, in force from 1 January 2026, which keeps the
// contents and needs the owner's signature only). Its contents: the owner, the day, the numbered rows with the
// item, unit, quantity, unit price and value, the total, "Spis zakończono na pozycji ..." and the signature.
// HTML first; renderPdf (tools/invoice/src/pdf.ts) prints it. One way to sign it: a qualified signature in mObywatel
// on the phone (podpis zaufany on moj.gov.pl at the PC); the signed PDF comes back (remanent-route.ts, adoptSigned)
// and goes to the accountant at once (remanent-send.ts; docs/spis-one-tap.md).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type IsoDate, deadline } from "@ksiegowosc/domain";
import type { Step } from "./steps";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface RemanentFirm { name: string; owner: string; nip: string; address: string }

export const remanentName = (year: number) => `spis-z-natury-${year}-12-31.pdf`;
/** The one you signed: the draft stays beside it. */
export const signedName = (year: number) => `spis-z-natury-${year}-12-31-podpisany.pdf`;

/** mObywatel's own link to its signing service (Usługi > Podpisz dokument; checked on the phone 2026-12-12). */
export const MOBYWATEL_SIGN = "mobywatel://eqsig";
/** Podpis zaufany for any file, on the PC (gov.pl "Podpisz dokument elektronicznie"). */
export const PODPIS_ZAUFANY = "https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNATURE";

/** The firm as the provider account (account.json) names it. */
export function remanentFirm(account: any): RemanentFirm {
  const c = (Array.isArray(account) ? account[0] : account)?.company_data ?? {};
  return { name: String(c.company_name ?? ""), owner: `${c.owner_name || c.first_name || ""} ${c.owner_surname || c.last_name || ""}`.trim(),
    nip: String(c.tax_id ?? "").replace(/\D/g, ""), address: [c.street, `${c.postal_code ?? ""} ${c.city ?? ""}`.trim()].filter(Boolean).join(", ") };
}

export function remanentHtml(f: RemanentFirm, year: number): string {
  const day = `31.12.${year}`;
  return `<!doctype html><html lang="pl"><meta charset="utf-8"><title>Spis z natury na ${day}</title>
<style>body{font:11pt sans-serif;margin:2cm}h1{text-align:center;font-size:14pt;margin-bottom:.2em}
p.sub{text-align:center;margin-top:0}table{border-collapse:collapse;width:100%;margin:1.2em 0}
th,td{border:1px solid #000;padding:.35em .5em;vertical-align:top}th{font-size:9pt}td.n{text-align:right;white-space:nowrap}
.sign{margin-top:3em;display:flex;flex-direction:column;align-items:flex-end}
.sign div{width:45%;text-align:center;border-top:1px dotted #000;padding-top:.3em;font-size:9pt}
footer{margin-top:2.5em;font-size:8.5pt;color:#333}</style>
<h1>SPIS Z NATURY</h1><p class="sub">na dzień ${day} r. (koniec roku podatkowego ${year})</p>
<p><b>Właściciel firmy:</b> ${esc(f.owner)}<br><b>Firma:</b> ${esc(f.name)}<br><b>NIP:</b> ${esc(f.nip)}<br><b>Adres:</b> ${esc(f.address)}</p>
<p><b>Data sporządzenia spisu:</b> ${day} r.<br><b>Arkusz nr:</b> 1</p>
<table><tr><th>Lp.</th><th>Szczegółowe określenie towaru i innych składników</th><th>Jedn. miary</th><th>Ilość</th>
<th>Cena za jedn. (zł)</th><th>Wartość (zł)</th></tr>
<tr><td class="n">1</td><td>Brak towarów handlowych, materiałów (surowców) podstawowych i pomocniczych, półwyrobów, produkcji w toku,
wyrobów gotowych, braków i odpadków</td><td>–</td><td class="n">0</td><td class="n">0,00</td><td class="n">0,00</td></tr>
<tr><td colspan="5"><b>Łączna wartość spisu z natury</b></td><td class="n"><b>0,00</b></td></tr></table>
<p>Łączna wartość spisu z natury: <b>0,00 zł</b> (słownie: zero złotych 00/100).</p>
<p>Spis zakończono na pozycji 1.</p>
<p>Oświadczam, że na dzień ${day} r. firma nie posiadała towarów handlowych, materiałów, półwyrobów, produkcji w toku,
wyrobów gotowych, braków ani odpadków.</p>
<div class="sign"><div>data i podpis właściciela firmy<br>${esc(f.owner)}</div></div>
<footer>Spis z natury na koniec roku podatkowego: art. 24 ust. 2 ustawy o podatku dochodowym od osób fizycznych oraz
rozporządzenie Ministra Finansów i Gospodarki z dnia 6 września 2025 r. w sprawie prowadzenia podatkowej księgi
przychodów i rozchodów. Wartość spisu (0,00 zł) wpisuje się do księgi jako remanent końcowy ${year}.</footer></html>`;
}

/** The year-end step (year-end-route.ts): make the draft (from 1 December), then from 31 December "Podpisz
 *  w mObywatelu": the phone opens mObywatel with the file, the PC podpis zaufany; the signed PDF comes back and goes
 *  to the accountant at once. Done once she has it (`sent`: the day it went, accountant.json). Signed but not sent:
 *  "Wyślij do księgowej". */
export function remanentStep(year: number, today: IsoDate, f: { remanent: boolean; signed?: boolean; sent?: string }): Step {
  const done = !!f.signed && !!f.sent;
  const canSign = today >= `${year}-12-31`, draft = { folder: "firma", file: remanentName(year) };
  const action = done ? undefined : f.signed ? { label: "Wyślij do księgowej", path: "/api/year-end/remanent/send" }
    : f.remanent && canSign
    ? { label: "Podpisz w mObywatelu", path: "/api/year-end/remanent/signed", esign: { ...draft, open: MOBYWATEL_SIGN, web: PODPIS_ZAUFANY } }
    : f.remanent ? undefined : { label: "Zrób spis z natury (PDF)", path: "/api/year-end/remanent" };
  return {
    title: `Spis z natury na 31 grudnia ${year}`, state: done ? "done" : "todo", from: `${year}-12-31`, due: deadline(`${year + 1}-01-05`),
    lines: [
      "Firma na KPiR musi zrobić spis z natury (remanent) na koniec każdego roku, także bez towarów: § 20 ust. 1 rozporządzenia o KPiR z 6 września 2025 r. (Dz.U. 2025 poz. 1299) i art. 24 ust. 2 ustawy o PIT.",
      "Nie masz towarów ani materiałów, więc wystarczy spis zerowy: wartość 0,00 zł. Aplikacja przygotowuje go sama od 1 grudnia; podpisujesz go od 31 grudnia, bo to stan na ten dzień.",
      "Spis to stan towarów i materiałów na 31 grudnia, nie faktury: faktura za grudzień go nie zmienia, nie czekasz na nią.",
      "Podpisz go podpisem kwalifikowanym w mObywatelu (Usługi > Podpisz dokument): za darmo 5 dokumentów w miesiącu, a znaczy tyle co podpis odręczny (eIDAS, art. 25 ust. 2). Bez drukowania.",
      "Na telefonie: „Podpisz w mObywatelu”, podpisz i zapisz, potem „Wyślij podpisany PDF”. Na komputerze: profil zaufany na moj.gov.pl, podpisany PDF do Pobranych, potem „Sprawdź”. "
        + "Aplikacja od razu wyśle go księgowej biura z Twojego Gmaila (komputer musi być włączony). Termin: 5 stycznia.",
      ...(f.signed ? [`Podpisany: Dokumenty firmy > ${signedName(year)}.`, f.sent ? `Wysłany do księgowej ${f.sent.split("-").reverse().join(".")}.`
        : "Jeszcze nie wysłany do księgowej: „Wyślij do księgowej” wyśle go teraz."]
        : f.remanent ? [canSign ? `Gotowy do podpisu: ${remanentName(year)}.` : `Szkic gotowy (${remanentName(year)}); podpiszesz go od 31 grudnia w mObywatelu.`] : []),
    ],
    links: [{ label: "Otwórz biuro", url: PROVIDER.app }],
    ...(action ? { action } : {}),
  };
}

/** A PDF with an electronic signature inside (PAdES: a signature dictionary with /ByteRange and /Contents). */
export const hasPades = (pdf: Buffer) => pdf.subarray(0, 5).toString() === "%PDF-" && pdf.includes("/ByteRange") && pdf.includes("/Contents");

/**
 * The spis signed elsewhere (mObywatel, podpis zaufany) and sent back from the phone or saved to Downloads: the first
 * spis-z-natury-YYYY*.pdf in `dirs` that holds a signature becomes signedName(year) in `documents`. True once there.
 */
export function adoptSigned(documents: string, dirs: string[], year: number): boolean {
  const out = join(documents, signedName(year));
  if (existsSync(out)) return true;
  for (const d of dirs.filter((x) => existsSync(x))) {
    const f = readdirSync(d).sort().find((n) => n.startsWith(`spis-z-natury-${year}`) && /\.pdf$/i.test(n) && hasPades(readFileSync(join(d, n))));
    if (f) {
      copyFileSync(join(d, f), out);
      return true;
    }
  }
  return false;
}
