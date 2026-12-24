// VAT registers and the monthly JPK_V7M(3) sums. Law notes: docs/legal/vat-jpk.md.
// Scope: sales of services outside Poland (art. 28b, K_11), domestic costs (K_42/K_43) and
// import of services under art. 28b (K_29/K_30, deducted back in K_42/K_43). Anything else
// throws, so we never fill a field we have not researched.
import { type Grosze, add, gr, mulDiv, roundToZloty, sub } from "./money";
import { type IsoDate, type Period, addMonths, dueInNextMonth, periodOf } from "./dates";

/** How the invoice was issued: in KSeF, outside it (no duty yet, or total failure, art. 106ng),
 *  offline24 / during unavailability (art. 106nda, 106nh), or during a KSeF failure (art. 106nf). */
export type IssueMode = "ksef" | "outside" | "offline24" | "awaria";
export interface KsefState { mode: IssueMode; number?: string; assignedOn?: IsoDate }
export type RowMark = { NrKSeF: string } | { mark: "BFK" | "OFF" | "DI" };

/** Each JPK row shows its KSeF state on the day we send the JPK (MF brochure JPK_VAT(3), p. 17). */
export function rowMark(k: KsefState, filedOn: IsoDate): RowMark {
  if (k.number && k.assignedOn && k.assignedOn <= filedOn) return { NrKSeF: k.number };
  switch (k.mode) {
    case "outside": return { mark: "BFK" };
    case "awaria": return { mark: "OFF" };
    case "offline24": return { mark: "DI" }; // to be replaced by the KSeF number later
    case "ksef": throw new Error("a KSeF invoice has no KSeF number on the filing day");
  }
}

/** taxId without the country prefix; empty means none (the JPK then says "BRAK"). */
export interface Party { name: string; country: string; taxId?: string }

export interface Sale {
  number: string;
  issueDate: IsoDate;
  /** The day the work ended; for monthly billing the last day of the month (art. 19a ust. 1, 3). */
  workEnd: IsoDate;
  /** Set when the client paid in full before workEnd (art. 19a ust. 8). */
  prepaidOn?: IsoDate;
  buyer: Party;
  kind: "np-28b";
  net: Grosze;
  ksef: KsefState;
}

export interface Purchase {
  number: string;
  issueDate: IsoDate;
  receivedOn: IsoDate;
  seller: Party;
  ksef: KsefState;
  /** domestic: a Polish invoice with VAT. import-28b: a foreign service we pay VAT on (art. 17 ust. 1 pkt 4). */
  kind: "domestic" | "import-28b";
  net: Grosze; // in zł; for imports already converted (toPln at the NBP rate of workDayBefore(taxPoint))
  /** domestic: VAT on the invoice. import-28b: leave out; we compute it at `rate` percent. */
  vat?: Grosze;
  rate?: 23 | 8 | 5;
  /** import-28b only: when the service ended, or the earlier day we paid (art. 19a ust. 1, 3, 8). */
  taxPoint?: IsoDate;
  /** domestic only: deduct later, up to three months on (art. 86 ust. 11). */
  deductIn?: Period;
  /** Part of what we paid is not deductible (e.g. a car): not supported yet. */
  fixedAsset?: false;
}

export function saleTaxPoint(s: Sale): IsoDate {
  return s.prepaidOn && s.prepaidOn < s.workEnd ? s.prepaidOn : s.workEnd;
}

export function salePeriod(s: Sale): Period {
  if (s.kind !== "np-28b") throw new Error(`sale kind ${s.kind} not supported yet`);
  return periodOf(saleTaxPoint(s));
}

export function importVat(p: Purchase): Grosze {
  if (p.kind !== "import-28b") throw new Error("not an import");
  if (p.vat !== undefined) throw new Error(`${p.number}: give the rate, not the VAT, for an import`);
  return mulDiv(p.net, p.rate ?? 23, 100);
}

/** The month we deduct the input VAT in. */
export function deductionPeriod(p: Purchase): Period {
  if (p.kind === "import-28b") {
    // art. 86 ust. 10b pkt 3: the same month as the VAT we owe on it.
    if (!p.taxPoint) throw new Error(`${p.number}: an import needs its tax point`);
    if (p.deductIn) throw new Error(`${p.number}: an import is deducted in its own month`);
    return periodOf(p.taxPoint);
  }
  // art. 86 ust. 10 and 10b pkt 1: not before the month we got the invoice.
  const first = periodOf(p.receivedOn > p.issueDate ? p.receivedOn : p.issueDate);
  if (!p.deductIn) return first;
  if (p.deductIn < first || p.deductIn > addMonths(first, 3)) {
    throw new Error(`${p.number}: deduct in ${first} .. ${addMonths(first, 3)}, else fix the old JPK (art. 86 ust. 13)`);
  }
  return p.deductIn;
}

export interface SaleRow {
  doc: string; issueDate: IsoDate; saleDate?: IsoDate; party: Party; mark: RowMark;
  K_11?: Grosze; K_29?: Grosze; K_30?: Grosze;
}
export interface PurchaseRow {
  doc: string; issueDate: IsoDate; receivedOn?: IsoDate; party: Party; mark: RowMark;
  K_42: Grosze; K_43: Grosze;
}

/** The declaration part (VAT-7(23)) in whole zł, as grosze multiples of 100. Unused fields are 0. */
export interface Declaration {
  P_11: Grosze; P_29: Grosze; P_30: Grosze; P_37: Grosze; P_38: Grosze; P_39: Grosze;
  P_42: Grosze; P_43: Grosze; P_48: Grosze; P_51: Grosze; P_53: Grosze; P_54: Grosze; P_62: Grosze;
  /** Refund term when P_54 > 0: 40 days, the default since 2026-02 (art. 87 ust. 2 and 5). */
  refund?: "40d";
}

export interface VatMonth {
  period: Period;
  due: IsoDate; // JPK and payment, day 25 (art. 99 ust. 1, art. 103 ust. 1, OP art. 12 § 5)
  sales: SaleRow[];
  purchases: PurchaseRow[];
  /** SprzedazCtrl / ZakupCtrl, in grosze. */
  outputVat: Grosze;
  inputVat: Grosze;
  decl: Declaration;
}

export interface MonthOptions {
  /** P_62 of the previous month (whole zł). */
  carriedIn?: Grosze;
  /** Ask for this much of the excess back instead of moving it on (whole zł). "all" = all of it. */
  refund?: Grosze | "all";
  /** The day we send the JPK: it sets each row's KSeF mark. Default: the due date. */
  filedOn?: IsoDate;
}

const sum = (xs: (Grosze | undefined)[]) => add(...xs.map((x) => x ?? gr(0)));
const z = gr(0);

export function vatMonth(period: Period, sales: Sale[], purchases: Purchase[], o: MonthOptions = {}): VatMonth {
  const due = dueInNextMonth(period, 25);
  const filedOn = o.filedOn ?? due;
  const saleRows: SaleRow[] = [];
  const buyRows: PurchaseRow[] = [];

  for (const s of sales) {
    if (salePeriod(s) !== period) continue;
    const saleDate = saleTaxPoint(s) === s.issueDate ? undefined : saleTaxPoint(s);
    saleRows.push({ doc: s.number, issueDate: s.issueDate, saleDate, party: s.buyer, mark: rowMark(s.ksef, filedOn), K_11: s.net });
  }
  for (const p of purchases) {
    if (p.fixedAsset) throw new Error("fixed assets not supported yet");
    if (deductionPeriod(p) !== period) continue;
    const mark = rowMark(p.ksef, filedOn);
    if (p.kind === "import-28b") {
      const vat = importVat(p);
      const saleDate = p.taxPoint === p.issueDate ? undefined : p.taxPoint;
      saleRows.push({ doc: p.number, issueDate: p.issueDate, saleDate, party: p.seller, mark, K_29: p.net, K_30: vat });
      buyRows.push({ doc: p.number, issueDate: p.issueDate, receivedOn: p.receivedOn, party: p.seller, mark, K_42: p.net, K_43: vat });
    } else {
      if (p.vat === undefined) throw new Error(`${p.number}: a domestic cost needs its VAT`);
      buyRows.push({ doc: p.number, issueDate: p.issueDate, receivedOn: p.receivedOn, party: p.seller, mark, K_42: p.net, K_43: p.vat });
    }
  }

  const outputVat = sum(saleRows.map((r) => r.K_30));
  const inputVat = sum(buyRows.map((r) => r.K_43));
  // Each P_ field rounds the sum of its K_ column to whole zł (OP art. 63 § 1).
  const P_11 = roundToZloty(sum(saleRows.map((r) => r.K_11)));
  const P_29 = roundToZloty(sum(saleRows.map((r) => r.K_29)));
  const P_30 = roundToZloty(outputVat);
  const P_42 = roundToZloty(sum(buyRows.map((r) => r.K_42)));
  const P_43 = roundToZloty(inputVat);
  const P_39 = o.carriedIn ?? z;
  if (P_39 % 100 !== 0 || P_39 < 0) throw new Error("carriedIn must be whole zł and not negative");
  const P_37 = add(P_11, P_29);
  const P_38 = P_30;
  const P_48 = add(P_39, P_43);
  const P_51 = P_38 > P_48 ? sub(P_38, P_48) : z;
  const P_53 = P_48 > P_38 ? sub(P_48, P_38) : z;
  const P_54 = o.refund === "all" ? P_53 : (o.refund ?? z);
  if (P_54 % 100 !== 0 || P_54 < 0 || P_54 > P_53) throw new Error(`refund must be whole zł within 0..${P_53 / 100}`);
  const P_62 = sub(P_53, P_54);
  const decl: Declaration = { P_11, P_29, P_30, P_37, P_38, P_39, P_42, P_43, P_48, P_51, P_53, P_54, P_62 };
  if (P_54 > 0) decl.refund = "40d";
  return { period, due, sales: saleRows, purchases: buyRows, outputVat, inputVat, decl };
}

/** Months in a row, each carrying its P_62 into the next P_39. */
export function vatMonths(periods: Period[], sales: Sale[], purchases: Purchase[],
  opts: (p: Period) => Omit<MonthOptions, "carriedIn"> = () => ({}), carriedIn: Grosze = z): VatMonth[] {
  const out: VatMonth[] = [];
  for (const p of periods) {
    const m = vatMonth(p, sales, purchases, { ...opts(p), carriedIn });
    out.push(m);
    carriedIn = m.decl.P_62;
  }
  return out;
}
