// Reads a FA(3) invoice we got from KSeF (we are the buyer, Podmiot2) into a Purchase for our books.
// MVP scope: a plain VAT invoice (RodzajFaktury VAT) in PLN from a Polish seller, with sums only at the
// 23 / 8 / 5 % rates, 0 % at home, or VAT-exempt. Anything else throws, so a person looks at it first.
// Field meanings: FA(3) schema documentation (P_13_x net sums, P_14_x their VAT, P_15 the total).
import { type Grosze, type IsoDate, type Purchase, add, gr } from "@ksiegowosc/domain";

const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&");

/** The inner text of the first <tag> (any namespace prefix) inside `xml`, or undefined. */
function inner(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`).exec(xml);
  return m ? m[1] : undefined;
}
const text = (xml: string, tag: string) => { const v = inner(xml, tag); return v === undefined ? undefined : unesc(v.trim()); };
const need = (xml: string, tag: string, where: string) => {
  const v = text(xml, tag);
  if (v === undefined || v === "") throw new Error(`${where}: no ${tag}`);
  return v;
};

/** "1234.5" -> 123450 grosze. FA(3) amounts carry at most 2 decimals. */
export function grosze(s: string): Grosze {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s.trim());
  if (!m) throw new Error(`not an amount: ${s}`);
  const g = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return gr(m[1] ? -g : g);
}

/** "5265877635-20250826-0100001AF629-AF" -> "2025-08-26", the day KSeF gave the number. */
export function ksefNumberDate(n: string): IsoDate {
  const m = /^\d{10}-(\d{4})(\d{2})(\d{2})-[0-9A-F]{12}-[0-9A-F]{2}$/.exec(n);
  if (!m) throw new Error(`not a KSeF number: ${n}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// The net-sum fields we can book, with their VAT field. Every other P_13_x / P_14_x stops the import.
const BOOKABLE: [net: string, vat?: string][] = [["P_13_1", "P_14_1"], ["P_13_2", "P_14_2"], ["P_13_3", "P_14_3"], ["P_13_6_1"], ["P_13_7"]];
const OTHER = ["P_13_4", "P_13_5", "P_13_6_2", "P_13_6_3", "P_13_8", "P_13_9", "P_13_10", "P_13_11", "P_14_4", "P_14_5"];

export interface Fa3Facts {
  sellerNip: string; sellerName: string; sellerCountry: string; buyerNip?: string;
  number: string; issueDate: IsoDate; saleDate?: IsoDate; currency: string; kind: string;
  net: Grosze; vat: Grosze; gross: Grosze;
}

export function readFa3(xml: string): Fa3Facts {
  const p1 = inner(xml, "Podmiot1"), p2 = inner(xml, "Podmiot2"), fa = inner(xml, "Fa");
  if (!p1 || !p2 || !fa) throw new Error("not a FA invoice: no Podmiot1, Podmiot2 or Fa");
  const code = /<(?:[\w-]+:)?KodFormularza\s[^>]*kodSystemowy="([^"]+)"/.exec(xml)?.[1];
  if (code !== "FA (3)") throw new Error(`form ${code ?? "?"} is not FA (3)`);
  const number = need(fa, "P_2", "Fa");
  const where = `invoice ${number}`;
  for (const f of OTHER) if (text(fa, f) !== undefined) throw new Error(`${where}: has ${f}; book it by hand`);
  let net = gr(0), vat = gr(0);
  for (const [n, v] of BOOKABLE) {
    const a = text(fa, n);
    if (a !== undefined) net = add(net, grosze(a));
    const b = v ? text(fa, v) : undefined;
    if (b !== undefined) vat = add(vat, grosze(b));
  }
  return {
    sellerNip: need(p1, "NIP", "Podmiot1"), sellerName: need(p1, "Nazwa", "Podmiot1"),
    sellerCountry: text(p1, "KodKraju") ?? "PL", buyerNip: text(p2, "NIP"),
    number, issueDate: need(fa, "P_1", where), saleDate: text(fa, "P_6"),
    currency: need(fa, "KodWaluty", where), kind: need(fa, "RodzajFaktury", where),
    net, vat, gross: grosze(need(fa, "P_15", where)),
  };
}

/** A FA(3) cost invoice from KSeF as a Purchase. KSeF counts it as received on the day it gave the
 *  number (art. 106na ust. 3 VAT), so that day is receivedOn. Checks that we (ourNip) are the buyer. */
export function purchaseFromFa3(xml: string, ksefNumber: string, ourNip: string): { purchase: Purchase; facts: Fa3Facts } {
  const f = readFa3(xml);
  const where = `invoice ${f.number} (${ksefNumber})`;
  if (f.buyerNip !== ourNip) throw new Error(`${where}: the buyer NIP is not ours`);
  if (!ksefNumber.startsWith(`${f.sellerNip}-`)) throw new Error(`${where}: the KSeF number is not the seller's`);
  if (f.kind !== "VAT") throw new Error(`${where}: a ${f.kind} invoice; only plain VAT invoices so far, book it by hand`);
  if (f.currency !== "PLN") throw new Error(`${where}: in ${f.currency}; only PLN so far, book it by hand`);
  if (f.sellerCountry !== "PL") throw new Error(`${where}: seller country ${f.sellerCountry}; only Polish sellers so far`);
  if (add(f.net, f.vat) !== f.gross) throw new Error(`${where}: net ${f.net} + VAT ${f.vat} is not the total ${f.gross}`);
  const assignedOn = ksefNumberDate(ksefNumber);
  return {
    facts: f,
    purchase: {
      number: f.number, issueDate: f.issueDate, receivedOn: assignedOn,
      seller: { name: f.sellerName, country: "PL", taxId: f.sellerNip },
      ksef: { mode: "ksef", number: ksefNumber, assignedOn }, kind: "domestic", net: f.net, vat: f.vat,
    },
  };
}
