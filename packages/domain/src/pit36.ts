// PIT-36 on skala for one year: the firm (PIT/B) plus pay from jobs (PIT-11). Notes: docs/legal/pit-skala.md.
import { type Grosze, add, gr, roundToZloty, sub } from "./money";
import { skalaTax } from "./pit";

/** One PIT-11: pay, its costs (20% for an umowa zlecenie), social ZUS the payer took off, tax it took. */
export interface JobIncome { payer: string; pay: Grosze; costs: Grosze; socialZus: Grosze; advance: Grosze }

export interface Pit36Input {
  firmGain: Grosze; // KPiR income less costs for the year
  firmSocialZus: Grosze; // social ZUS of the firm paid in the year
  firmAdvances: Grosze; // PIT-5 paid for the year (December's too)
  jobs: JobIncome[];
  useCut?: boolean; // the 3,600 zł cut; default yes (once a year, art. 27 ust. 1)
  ikze?: Grosze; // paid into an IKZE in the year (art. 26 ust. 1 pkt 2b), capped at ikzeLimit
}

/** IKZE cap for one who runs a firm: 1.8 x the forecast average wage (MRPiPS notice, Monitor Polski). */
export const IKZE_LIMIT_FIRM: Record<number, Grosze> = { 2026: gr(1695600) };
export const ikzeLimit = (year: number): Grosze | undefined => IKZE_LIMIT_FIRM[year];

export interface Pit36 {
  gains: Grosze; // sum of the gains of each source; a loss of one source does not cut another (art. 9 ust. 3)
  socialZus: Grosze;
  ikze: Grosze; // the IKZE cut used (never more than the gain left after ZUS)
  base: Grosze; // whole zł
  tax: Grosze; // whole zł
  advances: Grosze;
  /** Positive: we pay by 30 April. Negative: the tax office gives it back. */
  balance: Grosze;
}

export function pit36(i: Pit36Input): Pit36 {
  const pos = (g: Grosze) => (g > 0 ? g : gr(0));
  const gains = add(pos(i.firmGain), ...i.jobs.map((j) => pos(sub(j.pay, j.costs))));
  const socialZus = add(i.firmSocialZus, ...i.jobs.map((j) => j.socialZus));
  const left = pos(sub(gains, socialZus));
  const ikze = (i.ikze ?? 0) > left ? left : pos(i.ikze ?? gr(0));
  const base = roundToZloty(sub(left, ikze));
  const tax = skalaTax(base, i.useCut ?? true);
  const advances = add(i.firmAdvances, ...i.jobs.map((j) => j.advance));
  return { gains, socialZus, ikze, base, tax, advances, balance: sub(tax, advances) };
}
