// Transfers for each due (docs/legal/przelewy.md). Tax goes to the mikrorachunek podatkowy, built from the NIP
// (podatki.gov.pl: LK 10100071 222 Y id, zeros to 26 digits; Y=2 for NIP). Title fields from Dz.U. 2026 poz. 537
// (pole 10 type N, pole 11 period 26M11 / 26R, pole 12 symbol) and the symbols of Dz.U. 2025 poz. 1305 and
// 2026 poz. 1510: PIT (monthly advance), PIT-36 (yearly return), JPK-V7M (VAT month).
// ZUS goes to the payer's own NRS from ZUS, one transfer for social and health.
import type { Obligation } from "./calendar";
import type { Grosze } from "./money";

/** IBAN check (ISO 13616, mod 97) of a 26-digit Polish NRB, with or without "PL" and spaces. */
export function nrbValid(nrb: string): boolean {
  const d = nrb.replace(/\s+/g, "").replace(/^PL/i, "");
  if (!/^\d{26}$/.test(d)) return false;
  return mod97(d.slice(2) + "2521" + d.slice(0, 2)) === 1; // P=25, L=21
}

function mod97(digits: string): number {
  let r = 0;
  for (const c of digits) r = (r * 10 + Number(c)) % 97;
  return r;
}

export function nipValid(nip: string): boolean {
  if (!/^\d{10}$/.test(nip)) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = w.reduce((s, x, i) => s + x * Number(nip[i]), 0) % 11;
  return sum !== 10 && sum === Number(nip[9]);
}

/** The mikrorachunek podatkowy of a NIP. Check it once against the MF generator (see przelewy.md). */
export function taxMicroAccount(nip: string): string {
  if (!nipValid(nip)) throw new Error(`not a valid NIP: ${nip}`);
  const bban = ("10100071" + "222" + "2" + nip).padEnd(24, "0");
  const check = String(98 - mod97(bban + "252100")).padStart(2, "0");
  return check + bban;
}

/** 26 digits in groups of four after the first two, as banks print them. */
export const formatNrb = (nrb: string) => {
  const d = nrb.replace(/\s+/g, "").replace(/^PL/i, "");
  return d.slice(0, 2) + " " + d.slice(2).replace(/(\d{4})(?=\d)/g, "$1 ");
};

export interface Transfer {
  due: string;
  to: "mikrorachunek" | "ZUS";
  account: string;
  amount: Grosze;
  /** Fields of the tax transfer form; absent for ZUS. */
  tax?: { idType: "N"; id: string; period: string; symbol: string };
  /** One line for a plain transfer; for tax it carries the same fields in the /TI/ form. */
  title: string;
  what: string;
}

/** Period field: 26M11 for a month, 26R for a year. */
export const monthField = (period: string) => `${period.slice(2, 4)}M${period.slice(5, 7)}`;
export const yearField = (year: number) => `${String(year).slice(2)}R`;

// PPE: the monthly ryczałt (ryczałt od przychodów ewidencjonowanych); PIT-28 its yearly rest. PPL: the 19% advance; PIT-36L its yearly rest.
const SYMBOL: Partial<Record<Obligation["kind"], string>> = { "JPK_V7M": "JPK-V7M", "PIT-5": "PIT", "PIT-36": "PIT-36", "ryczałt": "PPE", "PIT-28": "PIT-28", "PIT-5L": "PPL", "PIT-36L": "PIT-36L" };

/**
 * The transfer for one due, or undefined when it needs no money (forms, a zero sum, or a sum we do not know).
 * yearOf: the tax year of a PIT-36, PIT-28 or PIT-36L due (the year before its April deadline).
 */
export function transferFor(o: Obligation, ids: { nip: string; zusAccount?: string }): Transfer | undefined {
  if (!o.amount || o.amount <= 0) return undefined;
  if (o.kind === "ZUS") {
    if (!ids.zusAccount) throw new Error("set zusAccount (your NRS from ZUS) to pay ZUS");
    if (!nrbValid(ids.zusAccount)) throw new Error(`zusAccount fails the IBAN check: ${ids.zusAccount}`);
    return { due: o.date, to: "ZUS", account: ids.zusAccount.replace(/\s+/g, "").replace(/^PL/i, ""), amount: o.amount,
      title: `Skladki ZUS ${o.period}`, what: o.what };
  }
  const symbol = SYMBOL[o.kind];
  if (!symbol) return undefined;
  const period = o.kind === "PIT-36" || o.kind === "PIT-28" || o.kind === "PIT-36L" ? yearField(Number(o.date.slice(0, 4)) - 1) : monthField(o.period!);
  const tax = { idType: "N" as const, id: ids.nip, period, symbol };
  return { due: o.date, to: "mikrorachunek", account: taxMicroAccount(ids.nip), amount: o.amount, tax,
    title: `/TI/N${ids.nip}/OKR/${period}/SFP/${symbol}/TXT/${symbol} ${period}`, what: o.what };
}
