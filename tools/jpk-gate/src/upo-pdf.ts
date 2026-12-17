// The UPO of the MF as a PDF, laid out as the MF's own print ("Urzędowe poświadczenie odbioru dokumentu
// elektronicznego", UPO(7)), as the provider keeps it (provider-manual/Urzędowe/upo-N.pdf). The XML stays the proof;
// the PDF only shows it. HTML first; renderPdf (tools/invoice) prints it with headless Chromium.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** CelZlozenia as the MF's print words it. */
const PURPOSE: Record<string, string> = { "1": "złożenie po raz pierwszy dokumentu za dany okres", "2": "korekta dokumentu" };

/** The UPO's Potwierdzenie fields (schema 7.0), by tag; "" when missing. */
export function upoFields(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<(?!ds:|xades:)(?:\w+:)?(\w+)(?:\s[^>]*)?>([^<]*)<\//g)) out[m[1]!] ??= m[2]!.trim();
  return out;
}

/** The HTML of the print: A who received it, B the document, as the MF's UPO(7). */
export function upoHtml(xml: string): string {
  const f = upoFields(xml), g = (k: string) => esc(f[k] ?? "");
  const row = (label: string, value: string) => `<dt>${label}</dt><dd>${value}</dd>`;
  const part = (y: string, m: string) => (f[m] ? `${Number(f[m])}/${f[y] ?? ""}` : "");
  return `<!doctype html><html lang="pl"><meta charset="utf-8"><title>UPO ${g("NumerReferencyjny")}</title>
<style>body{font:11pt sans-serif;margin:2cm}h1{text-align:center;font-size:14pt}dt{font-weight:bold;margin-top:.6em}
dd{margin:0 0 0 1em;word-break:break-all}h2{font-size:11pt;border-bottom:1px solid #000}footer{margin-top:2em;font-size:9pt}</style>
<h1>URZĘDOWE POŚWIADCZENIE ODBIORU<br>DOKUMENTU ELEKTRONICZNEGO</h1>
<h2>A. NAZWA PEŁNA PODMIOTU, KTÓREMU DORĘCZONO DOKUMENT ELEKTRONICZNY</h2><p>${g("NazwaPodmiotuPrzyjmujacego")}</p>
<h2>B. INFORMACJA O DOKUMENCIE</h2><p>Dokument został zarejestrowany w systemie teleinformatycznym Ministerstwa Finansów</p><dl>
${row("Identyfikator dokumentu:", g("NumerReferencyjny"))}${row("Dnia (data, czas):", g("DataWplyniecia"))}
${row("Skrót złożonego dokumentu - identyczny z wartością użytą do podpisu dokumentu:", g("SkrotDokumentu"))}
${row("Skrót dokumentu w postaci otrzymanej przez system (łącznie z podpisem elektronicznym):", g("SkrotZlozonejStruktury"))}
${row("Dokument zweryfikowano pod względem zgodności ze strukturą logiczną:", g("NazwaStrukturyLogicznej"))}
${row("Identyfikator podatkowy podmiotu występującego jako pierwszy na dokumencie:", `NIP ${g("NIP1")}`)}
${row("Urząd skarbowy, do którego został złożony dokument (kod):", g("KodUrzedu"))}
${row("Cel złożenia:", esc(PURPOSE[f.CelZlozenia ?? ""] ?? f.CelZlozenia ?? ""))}
${row("Identyfikacja części pliku i okresu:", `Część deklaracyjna: ${part("RokCD", "MiesiacCD")}<br>Część ewidencyjna: ${part("RokCE", "MiesiacCE")}`)}
${row("Formularz:", g("KodFormularza"))}${row("Przyjęto:", f.Przyjeto === "true" ? "tak" : "nie")}
${row("Stempel czasu:", g("StempelCzasu"))}</dl>
<footer>Wydruk z pliku UPO (XML) podpisanego przez Ministerstwo Finansów; dowodem jest plik XML. UPO(7)</footer></html>`;
}
