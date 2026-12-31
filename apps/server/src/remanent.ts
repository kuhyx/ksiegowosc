// The spis z natury (remanent) at the end of a tax year when the firm holds no goods: a zero one. The firm books on
// KPiR must make one at the end of each tax year (art. 24 ust. 2 ustawy o PIT; rozporządzenie Ministra Finansów
// i Gospodarki z 6 września 2025 r. w sprawie prowadzenia PKPiR, § 20 ust. 1, in force from 1 January 2026, which keeps the
// contents and needs the owner's signature only). Its contents: the owner, the day, the numbered rows with the
// item, unit, quantity, unit price and value, the total, "Spis zakończono na pozycji ..." and the signature.
// HTML first; renderPdf (tools/invoice/src/pdf.ts) prints it. One way to sign it: podpis osobisty (the e-dowód) in
// mObywatel on the phone (podpis zaufany on moj.gov.pl at the PC); the signed PDF comes back (remanent-route.ts, adoptSigned)
// and goes to the accountant at once (remanent-send.ts; docs/spis-one-tap.md).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type IsoDate, deadline } from "@ksiegowosc/domain";
import type { Step } from "./steps";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";


import { type RemanentFirm, remanentHtml } from "./remanent-doc";
export { type RemanentFirm, remanentHtml };

export const remanentName = (year: number) => `spis-z-natury-${year}-12-31.pdf`;
/** The one you signed: the draft stays beside it. */
export const signedName = (year: number) => `spis-z-natury-${year}-12-31-podpisany.pdf`;

/** mObywatel's first screen: its Podpis osobisty has no link of its own. Not mobywatel://eqsig: that is Podpis
 *  kwalifikowany, free only "w celach innych niż profesjonalne" (its own text, 4.96.0), and the spis is the firm's. */
export const MOBYWATEL_SIGN = "mobywatel://";
/** Podpis zaufany for any file, on the PC (gov.pl "Podpisz dokument elektronicznie"). */
export const PODPIS_ZAUFANY = "https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNATURE";

/** The firm as the provider account (account.json) names it. */
export function remanentFirm(account: any): RemanentFirm {
  const c = (Array.isArray(account) ? account[0] : account)?.firm ?? {};
  return { name: String(c.company_name ?? ""), owner: `${c.ownerFirst || c.first_name || ""} ${c.ownerLast || c.last_name || ""}`.trim(),
    nip: String(c.tax_id ?? "").replace(/\D/g, ""), address: [c.street, `${c.postal_code ?? ""} ${c.city ?? ""}`.trim()].filter(Boolean).join(", ") };
}

/** The year-end step (year-end-route.ts): make the draft (from 1 December), then from 31 December "Podpisz
 *  w mObywatelu": the phone opens mObywatel with the file, the PC podpis zaufany; the signed PDF comes back and goes
 *  to the accountant at once. Done once the accountant has it (`sent`: the day it went, accountant.json). Signed but not sent:
 *  "Wyślij do biura". */
export function remanentStep(year: number, today: IsoDate, f: { remanent: boolean; signed?: boolean; sent?: string }): Step {
  const done = !!f.signed && !!f.sent;
  const canSign = today >= `${year}-12-31`, draft = { folder: "firma", file: remanentName(year) };
  const action = done ? undefined : f.signed ? { label: "Wyślij", path: "/api/year-end/remanent/send" }
    : f.remanent && canSign
    ? { label: "Podpisz", path: "/api/year-end/remanent/signed", esign: { ...draft, open: MOBYWATEL_SIGN, web: PODPIS_ZAUFANY } }
    : f.remanent ? undefined : { label: "Przygotuj", path: "/api/year-end/remanent" };
  return {
    title: `Spis: 31.12.${year}`, state: done ? "done" : "todo", from: `${year}-12-31`, minutes: 10, due: deadline(`${year + 1}-01-05`),
    lines: [
      "Firma na KPiR musi zrobić spis z natury (remanent) na koniec każdego roku, także bez towarów: § 20 ust. 1 rozporządzenia o KPiR z 6 września 2025 r. (Dz.U. 2025 poz. 1299) i art. 24 ust. 2 ustawy o PIT.",
      "Nie masz towarów ani materiałów, więc wystarczy spis zerowy: wartość 0,00 zł. Aplikacja przygotowuje go sama od 1 grudnia; podpisujesz go od 31 grudnia, bo to stan na ten dzień.",
      "Spis to stan towarów i materiałów na 31 grudnia, nie faktury: faktura za grudzień go nie zmienia, nie czekasz na nią.",
      "Podpisz go podpisem osobistym (e-dowód) w mObywatelu: Usługi > Podpis osobisty. Dla urzędu znaczy tyle co odręczny (art. 12d ustawy o dowodach osobistych). Bez drukowania.",
      "Nie kwalifikowanym: darmowy w mObywatelu jest tylko do spraw prywatnych, a spis to dokument firmy.",
      "Na telefonie: „Podpisz”, podpisz i zapisz, potem „Wyślij”. Na komputerze: profil zaufany na moj.gov.pl, podpisany PDF do Pobranych, potem „Sprawdź”. "
        + "Aplikacja od razu wyśle go do biura z Twojego Gmaila (komputer musi być włączony). Termin: 5 stycznia.",
      ...(f.signed ? [`Podpisany: Firma > ${signedName(year)}.`, f.sent ? `Wysłany do biura ${f.sent.split("-").reverse().join(".")}.`
        : "Jeszcze nie wysłany do biura: „Wyślij” wyśle go teraz."]
        : f.remanent ? [canSign ? `Gotowy do podpisu: ${remanentName(year)}. „PDF” go pokazuje; „Podpisz”, potem „mObywatel” zapisuje go w Pobranych na telefonie.` : `Szkic gotowy (${remanentName(year)}); podpiszesz go od 31 grudnia w mObywatelu.`] : []),
    ],
    links: [{ label: "Biuro", url: PROVIDER.app }],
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
