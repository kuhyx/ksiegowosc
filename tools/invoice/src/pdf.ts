// The PDF of an invoice: the same facts as its FA(3) XML (art. 106e VAT act), laid out as a plain English invoice,
// with the KSeF QR code (KOD I, kody-qr.md) and the KSeF number or OFFLINE under it. HTML first, then headless Chromium prints it.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Grosze, add, gr } from "@ksiegowosc/domain";
import type { Fa3Invoice } from "@ksiegowosc/xml";
import { amountInWords } from "./words";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 1000000 grosze -> "10 000,00" (Polish style, a no-break space between thousands). */
export function plMoney(g: Grosze): string {
  const a = Math.abs(g), z = String(Math.trunc(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${g < 0 ? "-" : ""}${z},${String(a % 100).padStart(2, "0")}`;
}

/** The QR as SVG, from qrencode (ISO/IEC 18004; level M, as the MF samples). */
export function qrSvg(text: string): string {
  const q = Bun.which("qrencode");
  if (!q) throw new Error("qrencode is missing: install qrencode to draw the KSeF QR code");
  const p = Bun.spawnSync([q, "-t", "SVG", "-l", "M", "-m", "2", "-o", "-", text]);
  if (p.exitCode !== 0) throw new Error(`qrencode failed: ${p.stderr}`);
  return p.stdout.toString().replace(/^<\?xml[^>]*>\s*/, "").replace(/<!--[\s\S]*?-->/g, "");
}

export interface Qr { link: string; label: string; svg: string }
/** What the FA(3) leaves out and a printed invoice shows: the seller's phone; preview: a draft not sent yet, marked so. */
export interface Extra { phone?: string; preview?: boolean }

const UNITS: Record<string, string> = { "szt.": "pcs", "godz.": "h", "usł.": "service", "m-c": "month" };
const country = (code: string) => { try { return new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code; } catch { return code; } };

/** The invoice page laid out in English: the KSeF QR top left with its number,
 *  the title, number and dates; seller and buyer; payment; the lines; the sums by rate; the total, paid and left,
 *  in words; the notes; the two signature boxes. */
export function invoiceHtml(inv: Fa3Invoice, qr: Qr, x: Extra = {}): string {
  const total = add(...inv.lines.map((l) => l.net)), paid = inv.payment.paidOn ? total : 0, cur = inv.currency;
  const rows = inv.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="l">${esc(l.name)}</td><td class="n">${l.quantity}</td>` +
    `<td>${esc(UNITS[l.unit] ?? l.unit)}</td><td class="n">${plMoney(l.unitNet)}</td><td class="n">${plMoney(l.net)}</td><td>n/a</td>` +
    `<td class="n">0,00</td><td class="n">${plMoney(l.net)}</td></tr>`).join("");
  const sum = (label: string, rate: string) => `<tr><td class="lab">${label}</td><td class="n">${plMoney(total)}</td><td>${rate}</td>` +
    `<td class="n">0,00</td><td class="n">${plMoney(total)}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)}</title><style>
@page{size:A4;margin:12mm 12mm 14mm}body{font:8pt "Liberation Sans",Arial,sans-serif;margin:0;color:#000}
.box{border:1px solid #444;border-radius:2mm;padding:1.5mm 2mm}.row{display:flex;gap:2mm;margin-bottom:2mm}
.qr svg{width:22mm;height:22mm;display:block}.top{display:flex;gap:2mm;height:30mm;margin-bottom:2mm}
.stamp{flex:1;display:flex;align-items:flex-end;justify-content:center;font-size:6pt}.title{flex:1;background:#ddd;display:flex;
align-items:center;justify-content:center;font-size:13pt;font-weight:bold}.right{flex:1;display:flex;flex-direction:column;gap:1.5mm}
.right .box{flex:1;text-align:center;display:flex;flex-direction:column;justify-content:center}.right b{font-size:9pt}
.half{flex:1}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:1mm 1.5mm;text-align:center;font-weight:normal}
th{background:#ddd}.l{text-align:left}.n{text-align:right}table.sums{width:63%;margin:2mm 0 0 auto}.lab{background:#ddd}
.due{display:inline-block;width:70mm;margin:12mm 0 4mm;font-size:8pt}.due b{font-size:10pt}.sign{display:flex;gap:2mm;height:28mm}
.sign .box{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;text-align:center}
.mark{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:60pt;color:rgba(200,0,0,.18);transform:rotate(-30deg)}
</style></head><body>
${x.preview ? '<div class="mark">PREVIEW<br>PODGLĄD</div>' : ""}
<div class="qr"><a href="${esc(qr.link)}">${qr.svg}</a>Nr KSeF: ${esc(qr.label)}</div><br>
<div class="top"><div class="box stamp">company stamp</div><div class="box title">Invoice</div>
<div class="right"><div class="box"><b>No ${esc(inv.number)}</b></div><div class="box"><b>${inv.issueDate}</b>Date of issue</div>
<div class="box"><b>${inv.saleDate}</b>Date of sale</div></div></div>
<div class="row"><div class="box half">Seller: ${esc(inv.seller.name)}<br>Address: ${esc(inv.seller.addressL1)}<br>VAT Code: ${esc(inv.seller.nip)}` +
`${x.phone ? `<br>Phone number: ${esc(x.phone)}` : ""}</div>
<div class="box half">Buyer: ${esc(inv.buyer.name)}<br>Address: ${esc(inv.buyer.addressL1)}, ${esc(country(inv.buyer.country))}<br>VAT Code: ${esc(inv.buyer.nip ?? "")}</div></div>
<div class="box row" style="display:block">Method of payment: <b>Bank transfer</b> ${inv.payment.paidOn ? `Paid on: <b>${inv.payment.paidOn}</b>` : `Due date: <b>${inv.payment.due}</b>`}<br>
Bank: <b>${esc(inv.payment.bankName)}</b> Account no: <b>${esc(inv.payment.account)}</b></div>
<table><tr><th>No.</th><th>Name of service</th><th>Qty</th><th>Unit</th><th>Unit net price</th><th>Total net price</th><th>VAT rate</th>
<th>VAT amount</th><th>Total gross price</th></tr>${rows}</table>
<table class="sums">${sum("Total:", "X")}${sum("Tax rate", "n/a")}</table>
<div class="box due">Total due: <b>${plMoney(total)} ${cur}</b></div>
<p>Paid: ${plMoney(gr(paid))} ${cur}<br>Outstanding: ${plMoney(gr(total - paid))} ${cur}</p>
<div class="box row" style="display:block">In words: ${amountInWords(total, cur)}</div>
${inv.notes.map((n) => `<div class="box row" style="display:block">Notes: ${esc(n.value)}</div>`).join("")}
${inv.reverseCharge && !inv.notes.some((n) => /reverse charge/i.test(n.value)) ? '<div class="box row" style="display:block">Notes: Odwrotne obciążenie / Reverse charge</div>' : ""}
<div class="sign"><div class="box">Signature of the person authorised<br>to receive the invoice</div>
<div class="box"><b style="font-size:9pt;margin-bottom:3mm">${esc(inv.seller.name)}</b>Signature of the person authorised<br>to issue the invoice</div></div>
</body></html>`;
}

/** The installed browsers that can print; the first that works does it (an update of the PC can break one). */
export const printers = (): string[] =>
  ["chromium", "google-chrome", "helium-browser"].map((b) => Bun.which(b)).filter((b) => b !== null);

/** Prints the HTML to a PDF with headless Chromium. */
export function renderPdf(html: string, out: string, browsers = printers()): void {
  if (!browsers.length) throw new Error("chromium is missing: it prints the invoice PDF");
  const dir = mkdtempSync(join(tmpdir(), "invoice-"));
  try {
    writeFileSync(join(dir, "f.html"), html);
    const failed: string[] = [];
    for (const c of browsers) {
      const p = Bun.spawnSync([c, "--headless", "--disable-gpu", "--no-sandbox", `--user-data-dir=${join(dir, "profile")}`,
        "--no-pdf-header-footer", `--print-to-pdf=${out}`, `file://${join(dir, "f.html")}`]);
      if (p.exitCode === 0) return;
      failed.push(`${c} failed (exit ${p.exitCode}): ${p.stderr.toString().slice(0, 500)}`);
    }
    throw new Error(failed.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
