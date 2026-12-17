// Late-payment interest (odsetki za zwłokę) and the reduced-rate test. Spec: docs/legal/korekty.md.
// Ordynacja podatkowa (Dz.U. 2026 poz. 622): art. 53 § 4 (from the day after the due date), art. 54 § 1 pkt 5
// (no interest up to 3x the registered-letter fee), art. 56 (200% of the NBP lombard rate + 2%, at least 8%),
// art. 56a (50% after a correction within 6 months, paid within 7 days), art. 56b (150% for VAT after a control),
// art. 56c (a new rate from the day the lombard rate changes), art. 63 § 1 (whole złoty).
// MF regulation of 22.08.2005 (Dz.U. 2021 poz. 703) § 2: Kz × L × O / 365, each rate period apart, round the sum.
// ZUS: ustawa o sus art. 23 ust. 1 (same rules but without art. 56a) and ust. 1a (none up to 1% of the least wage).
import { addDays, deadline, type IsoDate } from "./dates";
import { gr, type Grosze } from "./money";
import { ZUS_YEARS } from "./zus";

export type RateKind = "base" | "reduced" | "raised";

/** The NBP lombard rate in basis points, from the day it applied (art. 56c). Add each change; see LOMBARD_CHECKED. */
export const LOMBARD: readonly { from: IsoDate; bp: number }[] = [
  { from: "2025-12-04", bp: 450 }, // 11.00% interest
  { from: "2026-03-05", bp: 425 }, // 10.50% interest, M.P. 2026 poz. 269; RPP kept it at the 2026-12-02 meeting
];
/** The day we last checked LOMBARD against the MF notices in Monitor Polski. */
export const LOMBARD_CHECKED: IsoDate = "2026-12-08";

/** Art. 54 § 1 pkt 5: 3 × 2.90 zł (Poczta Polska fee for a registered letter since 2024-01-01). */
export const TAX_INTEREST_FLOOR = gr(870);

/** The yearly interest rate in basis points on day d (1050 = 10.50%). */
export function lateRateBp(d: IsoDate, kind: RateKind = "base"): number {
  const row = LOMBARD.filter((r) => r.from <= d).at(-1);
  if (!row) throw new RangeError(`no lombard rate for ${d}: LOMBARD starts ${LOMBARD[0]!.from}`);
  const base = Math.max(800, 2 * row.bp + 200);
  return kind === "base" ? base : kind === "reduced" ? base / 2 : (base * 3) / 2;
}

export interface InterestPart { from: IsoDate; to: IsoDate; days: number; rateBp: number }

export interface Interest {
  days: number;
  parts: InterestPart[];
  /** Before rounding, in grosze (rounded to the grosz for display only). */
  exact: Grosze;
  /** What to pay: whole złoty, or 0 when at or under the floor. */
  due: Grosze;
  /** The floor that applied, so the caller can say why it is 0. */
  floor: Grosze;
  /** True when `paid` is after LOMBARD_CHECKED: a newer rate may exist. */
  rateUnchecked: boolean;
}

/**
 * Interest on `amount` due on `due` (the real deadline, already moved past days off) and paid on `paid`.
 * Counts calendar days from the day after `due` up to and including `paid`.
 * payer "zus": no reduced rate (sus art. 23 ust. 1), floor 1% of the least wage of the year paid.
 */
export function lateInterest(o: { amount: Grosze; due: IsoDate; paid: IsoDate; kind?: RateKind; payer?: "tax" | "zus" }): Interest {
  const kind = o.kind ?? "base", payer = o.payer ?? "tax";
  if (payer === "zus" && kind === "reduced") throw new RangeError("ZUS has no reduced rate (ustawa o sus art. 23 ust. 1)");
  if (o.amount < 0) throw new RangeError("amount must not be negative");
  const floor = payer === "zus" ? zusFloor(o.paid) : TAX_INTEREST_FLOOR;
  const parts: InterestPart[] = [];
  let num = 0n;
  for (let from = addDays(o.due, 1); from <= o.paid;) {
    const next = LOMBARD.find((r) => r.from > from)?.from;
    const to = next && next <= o.paid ? addDays(next, -1) : o.paid;
    const days = dayCount(from, to);
    const rateBp = lateRateBp(from, kind);
    parts.push({ from, to, days, rateBp });
    num += BigInt(o.amount) * BigInt(days) * BigInt(rateBp);
    from = addDays(to, 1);
  }
  const den = 365n * 10_000n; // num / den = grosze
  const exact = gr(Number((num * 2n + den) / (2n * den)));
  const zl = (num * 2n + den * 100n) / (den * 200n); // half up to whole złoty (art. 63 § 1)
  const due = num <= BigInt(floor) * den ? gr(0) : gr(Number(zl) * 100);
  return { days: parts.reduce((s, p) => s + p.days, 0), parts, exact, due, floor, rateUnchecked: o.paid > LOMBARD_CHECKED };
}

function zusFloor(paid: IsoDate): Grosze {
  const y = ZUS_YEARS[Number(paid.slice(0, 4))];
  if (!y) throw new RangeError(`ZUS_YEARS has no least wage for ${paid.slice(0, 4)}`);
  return gr(Math.floor(y.minWage / 100));
}

const dayCount = (from: IsoDate, to: IsoDate) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** The same day n months later; the month's last day when it has no such day (Ordynacja art. 12 § 1). */
export function addMonthsToDate(d: IsoDate, n: number): IsoDate {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const t = y * 12 + (m - 1) + n;
  const yy = Math.floor(t / 12), mm = (t % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

export interface ReducedRateCheck { ok: boolean; correctBy: IsoDate; payBy?: IsoDate; reasons: string[] }

/**
 * Art. 56a: the 50% rate needs a correction filed within 6 months after the filing deadline and the tax paid
 * within 7 days after the correction, and no control notice or checking acts first. Ends move past days off (art. 12 § 5).
 */
export function reducedRate(o: { filingDeadline: IsoDate; corrected: IsoDate; paid?: IsoDate; control?: boolean }): ReducedRateCheck {
  const correctBy = deadline(addMonthsToDate(o.filingDeadline, 6));
  const payBy = deadline(addDays(o.corrected, 7));
  const reasons: string[] = [];
  if (o.corrected > correctBy) reasons.push(`correction on ${o.corrected} is after ${correctBy} (6 months after the deadline)`);
  if (o.paid && o.paid > payBy) reasons.push(`paid on ${o.paid}, after ${payBy} (7 days after the correction)`);
  if (o.control) reasons.push("filed after a control notice or as a result of checking acts (art. 56a § 3)");
  return { ok: reasons.length === 0, correctBy, payBy, reasons };
}
