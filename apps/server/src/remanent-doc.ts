// The printed spis z natury: the text of an official document, which the law fixes.
export interface RemanentFirm { name: string; owner: string; nip: string; address: string }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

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
