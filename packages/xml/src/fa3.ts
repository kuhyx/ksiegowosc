// FA(3) e-invoice XML for KSeF (schema http://crd.gov.pl/wzor/2025/06/25/13775/).
// MVP scope: VAT invoice, PLN, service lines taxed "np I" (place of supply outside
// Poland, art. 28b). Anything else throws, so we never emit a field we haven't researched.
// Output matches the provider's byte layout: declaration, "\n", one line, no trailing newline.
import { type Grosze, add } from "@ksiegowosc/domain";

export const NS = "http://crd.gov.pl/wzor/2025/06/25/13775/";

export interface Party { nip?: string; name: string; country: string; addressL1: string }
export interface Line { name: string; unit: string; quantity: number; unitNet: Grosze; net: Grosze; rate: "np I" }
export interface Fa3Invoice {
  generatedAt: string; // DataWytworzeniaFa, e.g. 2026-11-30T03:36:59Z
  systemInfo: string;
  seller: Party & { nip: string };
  buyer: Party;
  currency: "PLN";
  issueDate: string; // P_1
  number: string; // P_2
  saleDate: string; // P_6
  lines: Line[];
  /** P_18: the invoice carries "odwrotne obciążenie" (buyer settles VAT or a similar tax). */
  reverseCharge: boolean;
  notes: { key: string; value: string }[];
  /** paidOn: set when the invoice is already paid at generation time (e.g. sent to KSeF late).
   *  Then Zaplacono/DataZaplaty replace the due date, as the provider does. */
  payment: { due: string; paidOn?: string; form: 6; account: string; bankName: string };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Amounts as the provider writes them: "10000" for whole złoty, else two decimals ("10000.50"). */
export function amount(g: Grosze): string {
  if (g % 100 === 0) return String(g / 100);
  const a = Math.abs(g);
  return `${g < 0 ? "-" : ""}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

type Node = [string, string | Node[]];
const el = (name: string, body: string | Node[]): Node => [name, body];
const render = ([name, body]: Node): string =>
  `<tns:${name}>${typeof body === "string" ? esc(body) : body.map(render).join("")}</tns:${name}>`;

function party(p: Party, isBuyer: boolean): Node[] {
  const id: Node[] = p.nip ? [el("NIP", p.nip)] : [el("BrakID", "1")];
  const out: Node[] = [
    el("DaneIdentyfikacyjne", [...id, el("Nazwa", p.name)]),
    el("Adres", [el("KodKraju", p.country), el("AdresL1", p.addressL1)]),
  ];
  if (isBuyer) out.push(el("JST", "2"), el("GV", "2")); // not a local-government unit / VAT group member
  return out;
}

export function buildFa3(inv: Fa3Invoice): string {
  if (inv.currency !== "PLN") throw new Error("only PLN is supported yet");
  if (!inv.lines.length) throw new Error("an invoice needs at least one line");
  for (const l of inv.lines) if (l.rate !== "np I") throw new Error(`rate ${l.rate} not supported yet`);
  if (inv.buyer.country === "PL") throw new Error("domestic buyers not supported yet");

  const npTotal = add(...inv.lines.map((l) => l.net));
  const fa: Node[] = [
    el("KodWaluty", inv.currency),
    el("P_1", inv.issueDate),
    el("P_2", inv.number),
    el("P_6", inv.saleDate),
    el("P_13_8", amount(npTotal)),
    el("P_15", amount(npTotal)), // np lines carry no VAT: gross = net
    el("Adnotacje", [
      el("P_16", "2"), el("P_17", "2"), el("P_18", inv.reverseCharge ? "1" : "2"), el("P_18A", "2"),
      el("Zwolnienie", [el("P_19N", "1")]),
      el("NoweSrodkiTransportu", [el("P_22N", "1")]),
      el("P_23", "2"),
      el("PMarzy", [el("P_PMarzyN", "1")]),
    ]),
    el("RodzajFaktury", "VAT"),
    ...inv.notes.map((n) => el("DodatkowyOpis", [el("Klucz", n.key), el("Wartosc", n.value)])),
    ...inv.lines.map((l, i) => el("FaWiersz", [
      el("NrWierszaFa", String(i + 1)), el("P_7", l.name), el("P_8A", l.unit), el("P_8B", String(l.quantity)),
      el("P_9A", amount(l.unitNet)), el("P_11", amount(l.net)), el("P_12", l.rate),
    ])),
    el("Platnosc", [
      ...(inv.payment.paidOn
        ? [el("Zaplacono", "1"), el("DataZaplaty", inv.payment.paidOn)]
        : [el("TerminPlatnosci", [el("Termin", inv.payment.due)])]),
      el("FormaPlatnosci", String(inv.payment.form)),
      el("RachunekBankowy", [el("NrRB", inv.payment.account), el("NazwaBanku", inv.payment.bankName)]),
    ]),
  ];
  const body = [
    `<tns:Naglowek><tns:KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</tns:KodFormularza>`,
    render(el("WariantFormularza", "3")), render(el("DataWytworzeniaFa", inv.generatedAt)),
    render(el("SystemInfo", inv.systemInfo)), `</tns:Naglowek>`,
    render(el("Podmiot1", party(inv.seller, false))),
    render(el("Podmiot2", party(inv.buyer, true))),
    render(el("Fa", fa)),
  ].join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Faktura xmlns="${NS}" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:tns="${NS}" ` +
    `xsi:schemaLocation="${NS}">${body}</Faktura>`;
}
