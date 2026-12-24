// JPK_V7M(3): the monthly VAT file with its declaration VAT-7(23), from 2026-02 periods on.
// Schema http://crd.gov.pl/wzor/2025/12/19/14090/ (checked by jpk.schema.test.ts). Field rules:
// MF brochure "JPK_VAT z deklaracją od 1 lutego 2026 r.". Sums come from @ksiegowosc/domain vatMonth.
import { type Grosze, type Party, type RowMark, type VatMonth, formatPln } from "@ksiegowosc/domain";

export const JPK_NS = "http://crd.gov.pl/wzor/2025/12/19/14090/";
export const ETD_NS = "http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/";

export interface JpkHeader {
  generatedAt: string; // DataWytworzeniaJPK, e.g. 2026-12-20T10:00:00Z
  systemName: string;
  /** 1 = first filing, 2 = a correction (OP art. 81). */
  purpose: 1 | 2;
  /** Four-digit tax office code (KodUrzedu) of the taxpayer's office. */
  taxOffice: string;
  /** Why we correct (P_ORDZU); only with purpose 2. */
  correctionReason?: string;
}

export interface Taxpayer { nip: string; firstName: string; lastName: string; birthDate: string; email: string; phone?: string }

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Node = [string, string | Node[], Record<string, string>?];
const el = (name: string, body: string | Node[], attrs?: Record<string, string>): Node => [name, body, attrs];
function render([name, body, attrs]: Node, indent: string): string {
  const a = attrs ? Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join("") : "";
  if (typeof body === "string") return `${indent}<${name}${a}>${esc(body)}</${name}>\n`;
  return `${indent}<${name}${a}>\n${body.map((n) => render(n, indent + "  ")).join("")}${indent}</${name}>\n`;
}

/** K_ fields: zł with two decimals. */
const k = (g: Grosze) => formatPln(g);
/** P_ fields: whole zł (vatMonth already rounded them). */
function p(g: Grosze): string {
  if (g % 100 !== 0) throw new Error(`a declaration field must be whole zł: ${g} gr`);
  return String(g / 100);
}

function partyNodes(prefix: "Kontrahenta" | "Dostawcy", x: Party): Node[] {
  const id = x.taxId?.trim();
  const out: Node[] = id ? [el("KodKrajuNadaniaTIN", x.country)] : [];
  out.push(el(prefix === "Kontrahenta" ? "NrKontrahenta" : "NrDostawcy", id || "BRAK"));
  out.push(el(`Nazwa${prefix}`, x.name.trim() || "BRAK"));
  return out;
}

const markNode = (m: RowMark): Node => ("NrKSeF" in m ? el("NrKSeF", m.NrKSeF) : el(m.mark, "1"));

export function buildJpkV7m(h: JpkHeader, t: Taxpayer, m: VatMonth): string {
  const [year, month] = m.period.split("-").map(Number) as [number, number];
  if (year * 12 + month < 2026 * 12 + 2) throw new Error("JPK_V7M(3) covers periods from 2026-02; use (2) before");
  if (!/^\d{4}$/.test(h.taxOffice)) throw new Error(`tax office code must have 4 digits: ${h.taxOffice}`);
  if ((h.purpose === 2) !== !!h.correctionReason) throw new Error("a correction needs a reason, a first filing none");
  const d = m.decl;

  const header = el("Naglowek", [
    el("KodFormularza", "JPK_VAT", { kodSystemowy: "JPK_V7M (3)", wersjaSchemy: "1-0E" }),
    el("WariantFormularza", "3"),
    el("DataWytworzeniaJPK", h.generatedAt),
    el("NazwaSystemu", h.systemName),
    el("CelZlozenia", String(h.purpose), { poz: "P_7" }),
    el("KodUrzedu", h.taxOffice),
    el("Rok", String(year)),
    el("Miesiac", String(month)),
  ]);

  const person: Node[] = [
    el("etd:NIP", t.nip), el("etd:ImiePierwsze", t.firstName), el("etd:Nazwisko", t.lastName),
    el("etd:DataUrodzenia", t.birthDate), el("Email", t.email),
  ];
  if (t.phone) person.push(el("Telefon", t.phone));

  const pos: Node[] = [];
  if (d.P_11) pos.push(el("P_11", p(d.P_11)));
  if (d.P_29 || d.P_30) pos.push(el("P_29", p(d.P_29)), el("P_30", p(d.P_30)));
  pos.push(el("P_37", p(d.P_37)), el("P_38", p(d.P_38)));
  if (d.P_39) pos.push(el("P_39", p(d.P_39)));
  if (d.P_42 || d.P_43) pos.push(el("P_42", p(d.P_42)), el("P_43", p(d.P_43)));
  pos.push(el("P_48", p(d.P_48)), el("P_51", p(d.P_51)));
  if (d.P_53) pos.push(el("P_53", p(d.P_53)));
  if (d.P_54) {
    if (d.refund !== "40d") throw new Error("only the 40-day refund is supported yet");
    pos.push(el("P_54", p(d.P_54)), el("P_560", "1"));
  }
  if (d.P_53) pos.push(el("P_62", p(d.P_62)));
  if (h.correctionReason) pos.push(el("P_ORDZU", h.correctionReason));

  const sales: Node[] = m.sales.map((r, i) => {
    const body: Node[] = [el("LpSprzedazy", String(i + 1)), ...partyNodes("Kontrahenta", r.party),
      el("DowodSprzedazy", r.doc), el("DataWystawienia", r.issueDate)];
    if (r.saleDate) body.push(el("DataSprzedazy", r.saleDate));
    body.push(markNode(r.mark));
    if (r.K_11 !== undefined) body.push(el("K_11", k(r.K_11)));
    if (r.K_29 !== undefined) body.push(el("K_29", k(r.K_29)), el("K_30", k(r.K_30!)));
    return el("SprzedazWiersz", body);
  });
  const buys: Node[] = m.purchases.map((r, i) => {
    const body: Node[] = [el("LpZakupu", String(i + 1)), ...partyNodes("Dostawcy", r.party),
      el("DowodZakupu", r.doc), el("DataZakupu", r.issueDate)];
    if (r.receivedOn && r.receivedOn !== r.issueDate) body.push(el("DataWplywu", r.receivedOn));
    body.push(markNode(r.mark), el("K_42", k(r.K_42)), el("K_43", k(r.K_43)));
    return el("ZakupWiersz", body);
  });

  const root = el("JPK", [
    header,
    el("Podmiot1", [el("OsobaFizyczna", person)], { rola: "Podatnik" }),
    el("Deklaracja", [
      el("Naglowek", [
        el("KodFormularzaDekl", "VAT-7", { kodSystemowy: "VAT-7 (23)", kodPodatku: "VAT", rodzajZobowiazania: "Z", wersjaSchemy: "1-0E" }),
        el("WariantFormularzaDekl", "23"),
      ]),
      el("PozycjeSzczegolowe", pos),
      el("Pouczenia", "1"),
    ]),
    el("Ewidencja", [
      ...sales,
      el("SprzedazCtrl", [el("LiczbaWierszySprzedazy", String(sales.length)), el("PodatekNalezny", k(m.outputVat))]),
      ...buys,
      el("ZakupCtrl", [el("LiczbaWierszyZakupow", String(buys.length)), el("PodatekNaliczony", k(m.inputVat))]),
    ]),
  ], { xmlns: JPK_NS, "xmlns:etd": ETD_NS });
  return `<?xml version="1.0" encoding="UTF-8"?>\n${render(root, "")}`;
}
