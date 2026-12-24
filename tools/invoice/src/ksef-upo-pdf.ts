// The KSeF UPO of one invoice (UPO v4-3) as a readable PDF: who received it, the session, the seller, the invoice
// number, its KSeF number, the dates and the hash. The XML, sealed by the MF, stays the proof; this only shows it.
// HTML first; renderPdf (./pdf) prints it with headless Chromium.
import { readKsefUpo } from "@ksiegowosc/xml/ksef-gate";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One tag's text, "" when missing. */
const tag = (xml: string, t: string) => new RegExp(`<(?:\\w+:)?${t}>\\s*([^<]*?)\\s*</`).exec(xml)?.[1] ?? "";

export function ksefUpoHtml(xml: string): string {
  const u = readKsefUpo(xml);
  const row = (label: string, value: string) => `<dt>${label}</dt><dd>${esc(value)}</dd>`;
  return `<!doctype html><html lang="pl"><meta charset="utf-8"><title>UPO KSeF ${esc(u.ksefNumber)}</title>
<style>body{font:11pt sans-serif;margin:2cm}h1{text-align:center;font-size:14pt}dt{font-weight:bold;margin-top:.6em}
dd{margin:0 0 0 1em;word-break:break-all}h2{font-size:11pt;border-bottom:1px solid #000}footer{margin-top:2em;font-size:9pt}</style>
<h1>URZĘDOWE POŚWIADCZENIE ODBIORU<br>FAKTURY W KSeF</h1>
<h2>A. PODMIOT, KTÓRY PRZYJĄŁ FAKTURĘ</h2><p>${esc(u.receiver)}</p>
<h2>B. SESJA</h2><dl>${row("Numer referencyjny sesji:", u.session)}${row("Kontekst (NIP):", u.contextNip)}</dl>
<h2>C. FAKTURA</h2><dl>${row("Numer KSeF:", u.ksefNumber)}${row("Numer faktury:", u.invoiceNumber)}
${row("NIP sprzedawcy:", u.sellerNip)}${row("Data wystawienia:", tag(xml, "DataWystawieniaFaktury"))}
${row("Data przesłania:", tag(xml, "DataPrzeslaniaDokumentu"))}${row("Data nadania numeru KSeF:", tag(xml, "DataNadaniaNumeruKSeF"))}
${row("Skrót faktury (SHA-256):", u.hash)}${row("Formularz:", u.form)}</dl>
<footer>Wydruk pliku UPO (XML) podpisanego przez Ministerstwo Finansów; dowodem jest plik XML.</footer></html>`;
}
