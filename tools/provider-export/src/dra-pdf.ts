// Our ZUS DRA (the KEDU file `dra` makes) as a readable PDF: the blocks of the ZUS DRA form with their sums, to check
// before the import in eZUS and to keep next to it. It is our print, not ZUS's: the proof is the UPO (.ewd) from eZUS,
// and eZUS's own print of the sent DRA. HTML first; renderPdf (tools/invoice) prints it with headless Chromium.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The top-level <pN> fields of one block (a nested <p1> inside <p2> stays in its parent's text); {} when missing. */
export function draBlock(xml: string, name: string): Record<number, string> {
  const inner = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? "";
  const out: Record<number, string> = {};
  let depth = 0, start = 0;
  for (const m of inner.matchAll(/<(\/?)p(\d+)>/g)) {
    if (!m[1] && depth++ === 0) start = m.index + m[0].length;
    if (m[1] && --depth === 0) out[Number(m[2])] = inner.slice(start, m.index);
  }
  return out;
}

/** KEDU's 1234.56 as 1 234,56 zł; "" stays "". */
export const zl = (v: string | undefined) => {
  if (!v) return "";
  const [whole, cents] = v.split(".");
  return `${whole!.replace(/\B(?=(\d{3})+$)/g, " ")},${cents ?? "00"} zł`;
};

const TITLE: Record<string, string> = { "0540": "ulga na start (0540)", "0570": "preferencyjne składki (0570)", "0510": "pełne składki (0510)" };

/** The HTML of the print: the blocks a self-payer fills, with ZUS's names and numbers. */
export function draHtml(xml: string): string {
  const [i, ii, iii, iv, vi, vii, ix, x, xi, xii, xiii] =
    ["I", "II", "III", "IV", "VI", "VII", "IX", "X", "XI", "XII", "XIII"].map((b) => draBlock(xml, b));
  const id = /<p1>(\d+)<\/p1><p2>(\d{4})-(\d{2})<\/p2>/.exec(i![2] ?? "");
  const ident = id ? `${id[1]} ${id[3]}-${id[2]}` : "";
  const t = (s: string | undefined) => esc(s ?? "");
  const row = (label: string, value: string) => (value ? `<tr><th>${label}</th><td>${value}</td></tr>` : "");
  const sec = (h: string, rows: string) => (rows ? `<h2>${h}</h2><table>${rows}</table>` : "");
  const title = /<p1>(\d{4})<\/p1>/.exec(x![1] ?? "")?.[1] ?? "";
  // XI: skala p1-p4, liniowy p5-p8, ryczałt p12-p17 (kedu-dra.ts).
  const h = xi![12] === "true" ? { form: "ryczałt", gain: "", rev: xi![13], base: xi![16], due: xi![17] }
    : xi![5] === "true" ? { form: "podatek liniowy", gain: xi![6], rev: "", base: xi![7], due: xi![8] }
    : { form: xi![1] === "true" ? "skala podatkowa" : "", gain: xi![2], rev: "", base: xi![3], due: xi![4] };
  return `<!doctype html><html lang="pl"><meta charset="utf-8"><title>ZUS DRA ${ident}</title>
<style>body{font:10.5pt sans-serif;margin:1.6cm}h1{text-align:center;font-size:14pt;margin-bottom:0}p.sub{text-align:center;margin-top:.2em}
h2{font-size:10.5pt;border-bottom:1px solid #000;margin-top:1.2em}table{width:100%;border-collapse:collapse}
th{text-align:left;font-weight:normal;padding:2px 0}td{text-align:right;white-space:nowrap}tr.sum th,tr.sum td{font-weight:bold}
footer{margin-top:2em;font-size:8.5pt}</style>
<h1>ZUS DRA: DEKLARACJA ROZLICZENIOWA</h1><p class="sub">Identyfikator deklaracji: ${ident}</p>
${sec("II. DANE IDENTYFIKACYJNE PŁATNIKA SKŁADEK", row("NIP", t(ii![1])) + row("REGON", t(ii![2])) + row("PESEL", t(ii![3]))
    + row("Nazwisko", t(ii![7])) + row("Imię", t(ii![8])) + row("Data urodzenia", t(ii![9])))}
${sec("III. LICZBA UBEZPIECZONYCH I STOPA SKŁADKI NA UBEZPIECZENIE WYPADKOWE",
    row("Liczba ubezpieczonych", t(iii![1])) + row("Stopa procentowa", iii![3] ? `${t(iii![3]).replace(".", ",")}%` : ""))}
${sec("IV. NALEŻNE SKŁADKI NA UBEZPIECZENIA SPOŁECZNE", row("Emerytalne", zl(iv![1])) + row("Rentowe", zl(iv![2]))
    + row("Chorobowe", zl(iv![19])) + row("Wypadkowe", zl(iv![20])) + `<tr class="sum"><th>Razem (37)</th><td>${zl(iv![37])}</td></tr>`)}
${sec("VI. NALEŻNE SKŁADKI NA UBEZPIECZENIE ZDROWOTNE", row("Składka zdrowotna", zl(vi![7])))}
${sec("VII. NALEŻNE SKŁADKI NA FUNDUSZ PRACY I FUNDUSZ SOLIDARNOŚCIOWY", row("Fundusz Pracy", zl(vii![3])))}
${sec("IX. KWOTA DO ZAPŁATY", `<tr class="sum"><th>Do zapłaty</th><td>${zl(ix![2])}</td></tr>`)}
${sec("X. INFORMACJA O UBEZPIECZONYM", row("Kod tytułu ubezpieczenia", esc(TITLE[title] ?? title))
    + row("Podstawa na ubezpieczenia emerytalne i rentowe", zl(x![2])) + row("Podstawa na ubezpieczenie chorobowe", zl(x![3]))
    + row("Podstawa na ubezpieczenie wypadkowe", zl(x![4])) + row("Podstawa na ubezpieczenie zdrowotne", zl(x![5])))}
${sec("XI. INFORMACJA DO USTALENIA SKŁADKI ZDROWOTNEJ", row("Forma opodatkowania", h.form)
    + row("Dochód z poprzedniego miesiąca", zl(h.gain)) + row("Przychód od początku roku", zl(h.rev))
    + row("Podstawa składki zdrowotnej", zl(h.base)) + row("Składka zdrowotna", zl(h.due)))}
${sec("XII. ROCZNE ROZLICZENIE SKŁADKI ZDROWOTNEJ", row("Rok", t(xii![1])) + row("Do dopłaty", zl(xii![28]))
    + row("Do zwrotu", zl(xii![29])))}
${sec("XIII. OŚWIADCZENIE PŁATNIKA SKŁADEK", row("Data wypełnienia", t(xiii![1])))}
<footer>Wydruk pliku KEDU zrobionego przez ksiegowosc, do sprawdzenia przed wysłaniem w eZUS. To nie jest wydruk ZUS:
dowodem wysłania jest UPO z eZUS.</footer></html>`;
}
