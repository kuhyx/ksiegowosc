// ZUS DRA (deklaracja rozliczeniowa) for one month, as a KEDU 5.7 file to import into eZUS (PUE ZUS) and send there.
// For a firm owner who pays only for himself, on skala, liniowy (19%) or ryczałt. Field rules: ZUS EWD spec 2.27, annex 1 (ZUS DRA), and the
// ZUS guide "Jak wypełnić deklarację rozliczeniową ZUS DRA" (examples for a self-payer). Mapping: docs/dra-kedu.md.
import {
  type Grosze, type IsoDate, type ZusMonth, ZUS_RATES, add, formatPln, gr, healthMinBase, mulDiv, nipValid,
} from "@ksiegowosc/domain";

export const KEDU_NS = "http://www.zus.pl/2026/KEDU_5_7";

export interface DraPayer {
  nip: string;
  regon?: string;
  pesel: string;
  firstName: string;
  lastName: string;
}

export interface DraOptions {
  /** The day the file is made; also the date in block XIII. */
  createdOn: IsoDate;
  /** NN of the declaration ID: 01 for the first DRA of the month, 02... only by ZUS rules for more. */
  number?: number;
  /** A month on ryczałt: block XI takes the revenue since 1 January and the base of its band (p12-p17). */
  ryczalt?: { revenueSoFar: Grosze; base: Grosze };
  /** A month on 19%: block XI takes last month's gain, the base and the health in p5-p8 (4.9%, same floor). */
  liniowy?: boolean;
  /** The April DRA after a ryczałt year: block XII sets that year's health right (p1, p21-p29). */
  ryczaltYear?: { year: number; revenue: Grosze; base: Grosze; due: Grosze; monthly: Grosze };
  /** The April DRA after a skala year (XII p4-p12) or a liniowy one (p13-p20): the year's gain, base and health. */
  skalaYear?: YearPart;
  liniowyYear?: YearPart;
  /** The April DRA of a firm that ran no month of last year: no block XII. */
  noYearBefore?: boolean;
}

export interface YearPart { year: number; income: Grosze; base: Grosze; due: Grosze; monthly: Grosze }

/** Title codes in block X p1: scheme (4 digits), then 0 = no pension, 0 = no disability ruling (zus-forms.ts). */
const TITLE: Record<ZusMonth["scheme"], string> = { ulgaNaStart: "0540", preferential: "0570", full: "0510" };

export function peselValid(p: string): boolean {
  if (!/^\d{11}$/.test(p)) return false;
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = w.reduce((s, x, i) => s + x * Number(p[i]), 0);
  return (10 - (sum % 10)) % 10 === Number(p[10]);
}

/** Birth date from a PESEL: the month carries the century (+80 1800s, +0 1900s, +20 2000s, +40 2100s, +60 2200s). */
export function peselBirthDate(p: string): IsoDate {
  if (!peselValid(p)) throw new Error("PESEL fails its check digit");
  const mm = Number(p.slice(2, 4));
  const century = [1900, 2000, 2100, 2200, 1800][Math.floor(mm / 20)]!;
  const y = century + Number(p.slice(0, 2));
  return `${y}-${String(mm % 20).padStart(2, "0")}-${p.slice(4, 6)}` as IsoDate;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const kw = (g: Grosze) => {
  if (g < 0) throw new Error(`a DRA amount cannot be below zero: ${g} gr`);
  return formatPln(g);
};
/** <p1>..</p1><p2>..</p2>... from a list; undefined skips the field (it stays out of the file). */
const ps = (vals: (string | undefined)[]) =>
  vals.map((v, i) => (v === undefined ? "" : `<p${i + 1}>${v}</p${i + 1}>`)).join("");

/**
 * The health base the month's health contribution was taken from: the gain, or the least base when 9% of it is more
 * than the rate on the gain (skala 9%, 19%: 4.9%, in per mille).
 */
export function healthBaseUsed(z: ZusMonth, ratePerMille = 90): Grosze {
  const least = healthMinBase(z.period);
  return z.healthBase !== null && z.healthBase > 0 && mulDiv(z.healthBase, ratePerMille, 1000) > mulDiv(least, 9, 100) ? z.healthBase : least;
}

export interface DraSums { social: Grosze; health: Grosze; labourFund: Grosze; toPay: Grosze }

const parts = (o: DraOptions) => [o.skalaYear, o.liniowyYear, o.ryczaltYear].filter((x) => x !== undefined);
/** The rest of the year: what we pay on top, or what ZUS owes us (+ pay, - back). */
const yearRest = (o: DraOptions) => parts(o).reduce((r, x) => r + x.due - x.monthly, 0);

/**
 * Block XII (EWD 2.27 zał. 1; ZUS DRA guide, example 10): p1 the year, p2-p3 no change in 2022, then each form's part:
 * skala p4-p12 (p6 no sale of assets, p7 only after an art. 82 ust. 10 cut: left out), liniowy p13-p20, ryczałt
 * p21-p27; p28-p29 the total. The guide fills both "pay" and "back", one of them at zero.
 */
function blockXII(o: DraOptions): string | undefined {
  const all = parts(o);
  if (!all.length) return undefined;
  const year = all[0]!.year;
  if (all.some((x) => x.year !== year)) throw new Error("block XII: the parts name different years");
  const split = (r: number) => [kw(gr(r > 0 ? r : 0)), kw(gr(r < 0 ? -r : 0))];
  const sums = (x: { due: Grosze; monthly: Grosze }) => [kw(x.due), kw(x.monthly), ...split(x.due - x.monthly)];
  const sk = o.skalaYear;
  const li = o.liniowyYear;
  const ry = o.ryczaltYear;
  return ps([String(year), "false", "false",
    ...(sk ? ["true", kw(sk.income), "false", undefined, kw(sk.base), ...sums(sk)] : Array(9).fill(undefined)),
    ...(li ? ["true", kw(li.income), "false", kw(li.base), ...sums(li)] : Array(8).fill(undefined)),
    ...(ry ? ["true", kw(ry.revenue), kw(ry.base), ...sums(ry)] : Array(7).fill(undefined)),
    ...split(yearRest(o))]);
}

/** The KEDU file with one ZUS DRA for `z.period`, plus the sums in it (to check against the transfer). */
export function draXml(z: ZusMonth, payer: DraPayer, o: DraOptions): { xml: string; sums: DraSums } {
  const xii = blockXII(o);
  if (z.period.endsWith("-04") && !xii && !o.noYearBefore) {
    throw new Error("the April DRA carries the yearly health settlement (block XII): give last year's part");
  }
  if (xii && !z.period.endsWith("-04")) throw new Error("block XII goes in the April DRA only");
  if (!nipValid(payer.nip)) throw new Error("NIP fails its check digit");
  if (payer.regon !== undefined && !/^(\d{9}|\d{14})$/.test(payer.regon)) throw new Error("REGON must have 9 or 14 digits");
  if (!payer.firstName || payer.firstName.length > 22 || !payer.lastName || payer.lastName.length > 31) {
    throw new Error("first name 1-22 and last name 1-31 characters (ZUS limits)");
  }
  const zero = gr(0);
  const z0 = kw(zero);
  // Block IV: a self-payer finances all of it himself, so the totals (01-03, 19-21) equal the "ubezpieczonych"
  // columns (04-06, 22-24); payer, budget, PFRON and church fund columns stay at zero.
  const pr = add(z.pension, z.disability);
  const sa = add(z.sickness, z.accident);
  const p37 = add(pr, sa);
  if (add(p37, z.labourFund) !== z.social) throw new Error("social ZUS parts do not add up");
  const iv = [z.pension, z.disability, pr, z.pension, z.disability, pr, ...Array(12).fill(zero),
    z.sickness, z.accident, sa, z.sickness, z.accident, sa, ...Array(12).fill(zero), p37].map(kw);
  // A top-up from the yearly settlement goes with April's health into blocks VI and IX (ZUS DRA guide);
  // a refund is not netted here: it needs a request to ZUS (RZS-R).
  const rest = yearRest(o), topUp = gr(rest > 0 ? rest : 0);
  const health = add(z.health, topUp);
  const toPay = add(p37, health, z.labourFund);
  const ulga = z.scheme === "ulgaNaStart";
  if (o.ryczalt && o.liniowy) throw new Error("a month is on ryczałt or on 19%, not both");
  const base = o.ryczalt ? o.ryczalt.base : healthBaseUsed(z, o.liniowy ? 49 : 90);
  const prevGain = z.healthBase !== null && z.healthBase > 0 ? z.healthBase : zero;
  const ym = z.period;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<KEDU wersja_schematu="1" xmlns="${KEDU_NS}">
<naglowek.KEDU><program><producent>ksiegowosc</producent><symbol>ksiegowosc-dra</symbol><wersja>1</wersja></program><data_utworzenia_KEDU>${o.createdOn}</data_utworzenia_KEDU></naglowek.KEDU>
<ZUSDRA id_dokumentu="1">
<I><p1>6</p1><p2><p1>${String(o.number ?? 1).padStart(2, "0")}</p1><p2>${ym}</p2></p2></I>
<II>${ps([payer.nip, payer.regon, payer.pesel, undefined, undefined, undefined, esc(payer.lastName.toUpperCase()),
    esc(payer.firstName.toUpperCase()), peselBirthDate(payer.pesel)])}</II>
<III><p1>1</p1><p3>${(ZUS_RATES.accident / 100).toFixed(2)}</p3></III>
<IV>${ps(iv)}</IV>
<V>${ps([z0, z0, z0, z0, z0])}</V>
<VI>${ps([z0, kw(health), z0, z0, kw(health), z0, kw(health)])}</VI>
<VII>${ps([kw(z.labourFund), undefined, kw(z.labourFund)])}</VII>
<IX>${ps([z0, kw(toPay)])}</IX>
<X><p1><p1>${TITLE[z.scheme]}</p1><p2>0</p2><p3>0</p3></p1>${ps([undefined,
    ulga ? undefined : kw(z.base), z.sickness === 0 ? undefined : kw(z.base), ulga ? undefined : kw(z.base), kw(base)])}</X>
<XI>${o.ryczalt ? ps([...Array(11).fill(undefined), "true", kw(o.ryczalt.revenueSoFar), "false", undefined, kw(o.ryczalt.base), kw(z.health)])
    : o.liniowy ? ps([undefined, undefined, undefined, undefined, "true", kw(prevGain), kw(base), kw(z.health)])
    : ps(["true", kw(prevGain), kw(base), kw(z.health)])}</XI>
${xii ? `<XII>${xii}</XII>\n` : ""}<XIII><p1>${o.createdOn}</p1></XIII>
</ZUSDRA>
</KEDU>
`;
  return { xml, sums: { social: z.social, health, labourFund: z.labourFund, toPay } };
}
