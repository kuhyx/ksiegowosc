// The yearly JPK of the income-tax books (docs/jpk-year.md), for a JPK_V7M filer from the 2026 books on
// (art. 24a ust. 1e PIT; art. 15 ust. 12 of the ryczałt act), sent by the PIT-36 / PIT-28 day (30 April):
//   JPK_PKPIR(3) the KPiR on skala or liniowy: schema http://jpk.mf.gov.pl/wzor/2024/10/30/10302/
//   JPK_EWP(4)   the ewidencja przychodów on ryczałt: schema http://jpk.mf.gov.pl/wzor/2024/10/30/10301/
// Both from the MF page "Struktury JPK w podatkach dochodowych" (gov.pl/web/kas), checked by jpk-pd.test.ts.
import { type Grosze, type IsoDate, add, formatPln, gr, sub } from "@ksiegowosc/domain";
import type { Taxpayer } from "./jpk";

export const JPK_PKPIR_NS = "http://jpk.mf.gov.pl/wzor/2024/10/30/10302/";
export const JPK_EWP_NS = "http://jpk.mf.gov.pl/wzor/2024/10/30/10301/";
const ETD = "http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/";

export interface YearHeader {
  generatedAt: string; // DataWytworzeniaJPK, e.g. 2027-03-21T09:30:47Z
  /** 1 = first filing, 2 = a correction; 0 = on a tax office's demand. */
  purpose: 0 | 1 | 2;
  taxOffice: string; // KodUrzedu, four digits
  from: IsoDate; // DataOd: the tax year, e.g. 2026-01-01
  to: IsoDate; // DataDo: e.g. 2026-12-31
}

/** One line of the books: a sale (income) or a cost. */
export interface BookLine {
  date: IsoDate;
  doc: string;
  ksef?: string;
  /** The party's tax ID and the country that gave it (K_4A/K_4B; K_6/K_7 in the EWP). */
  country?: string;
  taxId?: string;
  party: string;
  address: string;
  what: string;
  income: Grosze;
  cost: Grosze;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tag = (n: string, v: string | undefined) => (v === undefined || v === "" ? "" : `<${n}>${esc(v)}</${n}>`);
const kw = (g: Grosze) => formatPln(g);
/** TZnakowyJPK: 1-256 characters, no blank. */
const text = (s: string, what: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t) throw new Error(`${what} is empty`);
  return t.slice(0, 256);
};

function head(kind: "PKPIR" | "EWP", h: YearHeader): string {
  if (!/^\d{4}$/.test(h.taxOffice)) throw new Error("KodUrzedu must be the four-digit tax office code");
  if (h.from > h.to) throw new Error("DataOd after DataDo");
  const [code, ver] = kind === "PKPIR" ? ["JPK_PKPIR (3)", "3"] : ["JPK_EWP (4)", "4"];
  return `<Naglowek><KodFormularza kodSystemowy="${code}" wersjaSchemy="1-0">JPK_${kind}</KodFormularza>`
    + `<WariantFormularza>${ver}</WariantFormularza><CelZlozenia>${h.purpose}</CelZlozenia>`
    + `<DataWytworzeniaJPK>${h.generatedAt}</DataWytworzeniaJPK><DataOd>${h.from}</DataOd><DataDo>${h.to}</DataDo>`
    + `<KodUrzedu>${h.taxOffice}</KodUrzedu></Naglowek>`;
}

function who(t: Taxpayer, cash: boolean): string {
  return `<Podmiot1 rola="Podatnik"><OsobaFizyczna><etd:NIP>${t.nip}</etd:NIP>`
    + `<etd:ImiePierwsze>${esc(t.firstName)}</etd:ImiePierwsze><etd:Nazwisko>${esc(t.lastName)}</etd:Nazwisko>`
    + `<etd:DataUrodzenia>${t.birthDate}</etd:DataUrodzenia>${tag("Email", t.email)}${tag("Telefon", t.phone)}</OsobaFizyczna>`
    + `${cash ? "<Kasowy_PIT>1</Kasowy_PIT>" : ""}</Podmiot1>`;
}

const inYear = (h: YearHeader, l: BookLine) => {
  if (l.date < h.from || l.date > h.to) throw new Error(`${l.doc}: ${l.date} is outside ${h.from}..${h.to}`);
};
/** The party's tax ID: K_4A/K_4B (EWP K_6/K_7) go as a pair. */
const tin = (l: BookLine, a: string, b: string) => (l.taxId?.trim() && l.country ? tag(a, l.country) + tag(b, l.taxId.trim()) : "");

/** JPK_PKPIR(3): sales in K_7 (and K_9), costs in K_13 (and K_14); P_3 and P_4 from the year's sums. */
export function buildJpkPkpir(h: YearHeader, t: Taxpayer, lines: BookLine[], o: { cash?: boolean; stockStart?: Grosze; stockEnd?: Grosze } = {}): string {
  if (!lines.length) throw new Error("no lines: LiczbaWierszy must be 1 or more");
  const rows = [...lines].sort((a, b) => a.date.localeCompare(b.date) || a.doc.localeCompare(b.doc));
  const income = add(...rows.map((l) => l.income)), costs = add(...rows.map((l) => l.cost));
  const s0 = o.stockStart ?? gr(0), s1 = o.stockEnd ?? gr(0);
  // KPiR explanations: income less costs, the costs set right by the stock at the start and at the end of the year.
  const gain = sub(income, add(costs, sub(s0, s1)));
  const body = rows.map((l, i) => {
    inYear(h, l);
    if ((l.income !== 0) === (l.cost !== 0)) throw new Error(`${l.doc}: a line is either a sale or a cost`);
    const money = l.income !== 0 ? tag("K_7", kw(l.income)) + tag("K_9", kw(l.income)) : tag("K_13", kw(l.cost)) + tag("K_14", kw(l.cost));
    return `<PKPIRWiersz><K_1>${i + 1}</K_1><K_2>${l.date}</K_2>${tag("K_3A", text(l.doc, "doc"))}${tag("K_3B", l.ksef)}`
      + `${tin(l, "K_4A", "K_4B")}${tag("K_5A", text(l.party, `${l.doc} party`))}${tag("K_5B", text(l.address, `${l.doc} address`))}`
      + `${tag("K_6", text(l.what, `${l.doc} what`))}${money}</PKPIRWiersz>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<JPK xmlns="${JPK_PKPIR_NS}" xmlns:etd="${ETD}">${head("PKPIR", h)}${who(t, !!o.cash)}`
    + `<PKPIRInfo><P_1>${kw(s0)}</P_1><P_2>${kw(s1)}</P_2><P_3>${kw(costs)}</P_3><P_4>${kw(gain)}</P_4></PKPIRInfo>\n`
    + body.join("\n") + (body.length ? "\n" : "")
    + `<PKPIRCtrl><LiczbaWierszy>${rows.length}</LiczbaWierszy><SumaPrzychodow>${kw(income)}</SumaPrzychodow></PKPIRCtrl></JPK>\n`;
}

/** The ryczałt rates the EWP takes (TStawkaPodatku); code work is 12 (art. 12 ust. 1 pkt 2b). */
export const EWP_RATES = ["17", "15", "14", "12.5", "12", "10", "8.5", "5.5", "3"] as const;

/** JPK_EWP(4): each sale with its ryczałt rate. K_2 the day of the entry, K_3 the day the revenue came (both `date`). */
export function buildJpkEwp(h: YearHeader, t: Taxpayer, lines: BookLine[], ratePct: (typeof EWP_RATES)[number] = "12", o: { cash?: boolean } = {}): string {
  const rows = lines.filter((l) => l.income !== 0).sort((a, b) => a.date.localeCompare(b.date) || a.doc.localeCompare(b.doc));
  if (!rows.length) throw new Error("no sales: LiczbaWierszy must be 1 or more");
  const body = rows.map((l, i) => {
    inYear(h, l);
    return `<EWPWiersz><K_1>${i + 1}</K_1><K_2>${l.date}</K_2><K_3>${l.date}</K_3>${tag("K_4", text(l.doc, "doc"))}${tag("K_5", l.ksef)}`
      + `${tin(l, "K_6", "K_7")}<K_8>${kw(l.income)}</K_8><K_9>${ratePct}</K_9></EWPWiersz>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<JPK xmlns="${JPK_EWP_NS}" xmlns:etd="${ETD}">${head("EWP", h)}${who(t, !!o.cash)}\n`
    + body.join("\n") + (body.length ? "\n" : "")
    + `<EWPCtrl><LiczbaWierszy>${rows.length}</LiczbaWierszy><SumaPrzychodow>${kw(add(...rows.map((l) => l.income)))}</SumaPrzychodow></EWPCtrl></JPK>\n`;
}
