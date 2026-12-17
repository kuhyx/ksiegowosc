// The form simulator (docs/simulate.md): (1) official worked examples (ZUS guides, the PIT act's table, M.P.) run
// through our domain code; (2) a made-up year through the real dry runs (pit36DryRun, pit36lDryRun, pit28DryRun),
// draFor and jpkYear, set against a reference written here on its own, straight from the law, that imports no tax
// code. Nothing is read from the provider and nothing is sent: the books, the account and the addresses are made up.
import {
  type Purchase, type Sale, gr, healthCap19, healthMinimum, healthOnLiniowy, healthRyczalt, healthYearParts, skalaTax,
  socialZus,
} from "@ksiegowosc/domain";
import { draFor } from "./dra";
import { jpkYear } from "./jpk-year";
import { pit28DryRun } from "./pit28-dry";
import { pit36DryRun } from "./pit36-dry";
import { pit36lDryRun } from "./liniowy-dry";
import type { Settings } from "./snapshot";
import { saleFromProvider } from "./to-domain";

export interface Check { what: string; ours: number; ref: number; source: string }
export const ok = (c: Check) => c.ours === c.ref;

const c = (what: string, ours: number, ref: number, source: string): Check => ({ what, ours, ref, source });
const DRA = "ZUS DRA guide 2026 (data/sources/zus-poradnik-dra.txt)";

/** Official worked examples, each with the sum its source prints (in grosze). */
export function officialChecks(): Check[] {
  const pref = socialZus("2026-03", "preferential", true);
  return [
    c("preferential social base 2026", pref.base, 144_180, `${DRA}: 30% of 4806 zł`),
    c("preferential pension 2026", pref.pension, 28_144, `${DRA}, field 04: 1441,80 x 19,52%`),
    c("preferential disability 2026", pref.disability, 11_534, `${DRA}, field 05: 1441,80 x 8%`),
    c("preferential sickness 2026", pref.sickness, 3_532, `${DRA}, field 19`),
    c("health floor Feb 2026 - Jan 2027", healthMinimum("2026-03"), 43_254, `${DRA}: 4806 zł x 9%`),
    c("health floor January 2027", healthMinimum("2027-01"), 43_254, `${DRA}: to January 2027, 4806 zł x 9%`),
    c("19% health on 15,000 zł", healthOnLiniowy(gr(1_500_000), healthMinimum("2026-03")), 73_500, `${DRA}: 15 000 x 4,9% = 735 zł`),
    c("19% health on 4,000 zł: the floor", healthOnLiniowy(gr(400_000), healthMinimum("2026-03")), 43_254, `${DRA}: 196 zł is below 432,54 zł`),
    c("ryczałt health, up to 60,000 zł", healthRyczalt("2026-03", gr(5_000_000)), 49_835, `${DRA}: 5537,18 x 9%`),
    c("ryczałt health, up to 300,000 zł", healthRyczalt("2026-03", gr(10_000_000)), 83_058, `${DRA}: 9228,64 x 9%`),
    c("ryczałt health, above 300,000 zł", healthRyczalt("2026-03", gr(40_000_000)), 149_504, `${DRA}: 1495,04 zł`),
    ...(() => {
      const y = healthYearParts("liniowy", gr(2_100_000), ["2022-08", "2022-09", "2022-10", "2022-11", "2022-12"], []);
      const src = "ZUS guide for firms 2026, example 71 (data/sources/zus-poradnik-dzialalnosc-2026.txt)";
      return [c("19% yearly health base, 5 months of 2022", y.base, 1_505_000, `${src}: 5 x 3010 zł`), c("19% yearly health, 5 months of 2022", y.due, 135_450, `${src}: 9% x 15 050 zł`)];
    })(),
    c("skala tax on 30,000 zł", skalaTax(gr(3_000_000), true), 0, "art. 27 ust. 1 PIT: 12% less 3600 zł"),
    c("skala tax on 120,000 zł", skalaTax(gr(12_000_000), true), 1_080_000, "art. 27 ust. 1 PIT: 10 800 zł"),
    c("skala tax on 150,000 zł", skalaTax(gr(15_000_000), true), 2_040_000, "art. 27 ust. 1 PIT: 10 800 zł + 32% of 30 000 zł"),
    c("19% health cap 2027", healthCap19(2027), 1_510_000, "M.P. 2026 poz. 1163 (data/sources/MP_2026_1163.txt)"),
  ];
}

// ---- The reference: plain numbers from the law, no tax code imported. ----

/** Least wage (art. 2 ustawy o minimalnym wynagrodzeniu): 2026 per the DRA guide, 2027 Dz.U. 2026 poz. 1213. */
const MIN_WAGE: Record<number, number> = { 2026: 480_600, 2027: 495_000 };
/** The Q4 2025 average wage for ryczałt health (DRA guide 2026: 9228,64 zł); 2027's comes out in January 2027. */
const AVG_WAGE = 922_864;
const CAP_19: Record<number, number> = { 2027: 1_510_000 };
const round = (n: number, d: number) => Math.round(n / d); // n, d > 0 here: half up
const zl = (g: number) => Math.round(g / 100) * 100; // art. 63 § 1 Ordynacji podatkowej
const prevMonth = (p: string) => { const [y, m] = p.split("-").map(Number) as [number, number]; return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

export type Form = "skala" | "liniowy" | "ryczalt12";
export interface RefMonth { period: string; income: number; costs: number; social: number; health: number }

/**
 * ZUS month by month from the firm's first month, one form all along. Ulga na start: the start month and 6 more
 * (art. 18 Prawa przedsiębiorców); then preferential: 30% of the least wage, each part rounded to the grosz.
 * Health (art. 81 usus): skala 9%, 19% 4.9% of last month's gain less the social ZUS paid in it, at least 9% of the
 * least wage of 1 February (January: last year's); ryczałt 9% of 60/100/180% of the average wage by the revenue so far.
 */
export function refZus(form: Form, months: { period: string; income: number; costs: number }[]): RefMonth[] {
  const out: RefMonth[] = [];
  months.forEach((m, i) => {
    const y = Number(m.period.slice(0, 4)), floorWage = MIN_WAGE[m.period.endsWith("-01") ? y - 1 : y]!;
    const base = round(MIN_WAGE[y]! * 30, 100);
    const social = i <= 6 ? 0 : round(base * 1952, 10_000) + round(base * 800, 10_000) + round(base * 167, 10_000);
    let health: number;
    if (form === "ryczalt12") {
      const so = months.filter((x) => x.period.slice(0, 4) === m.period.slice(0, 4) && x.period <= m.period).reduce((t, x) => t + x.income, 0);
      health = round(round(AVG_WAGE * (so <= 6_000_000 ? 60 : so <= 30_000_000 ? 100 : 180), 100) * 9, 100);
    } else {
      const p = months[i - 1], paid = i >= 2 ? out[i - 2]!.social : 0, gain = p ? p.income - p.costs - paid : 0;
      const h = gain > 0 ? round(gain * (form === "skala" ? 90 : 49), 1000) : 0, floor = round(floorWage * 9, 100);
      health = h > floor ? h : floor;
    }
    out.push({ ...m, social, health });
  });
  return out;
}

/**
 * The yearly health of `prev`, set right on the April DRA after it (+ pay, - back; art. 81 ust. 2b-2c, 2h usus).
 * Skala and 19%: the calendar year's gain less the social ZUS paid in it, against the months of the ZUS year
 * (February to January) times the least wage; skala 9% of the larger; 19% 4.9% of the gain, at least 9% of that
 * floor. Ryczałt: each month of the year at the tier of the whole year's revenue.
 */
export function refHealthYear(form: Form, zus: RefMonth[], prev: string): number {
  const inY = zus.filter((m) => m.period.startsWith(prev));
  if (form === "ryczalt12") {
    const rev = inY.reduce((t, m) => t + m.income, 0);
    const one = round(round(AVG_WAGE * (rev <= 6_000_000 ? 60 : rev <= 30_000_000 ? 100 : 180), 100) * 9, 100);
    return inY.length * one - inY.reduce((t, m) => t + m.health, 0);
  }
  const zy = zus.filter((m) => m.period >= `${prev}-02` && m.period <= `${Number(prev) + 1}-01`);
  const paidSocial = (m: RefMonth) => zus.find((x) => x.period === prevMonth(m.period))?.social ?? 0;
  const gain = Math.max(0, inY.reduce((t, m) => t + m.income - m.costs - paidSocial(m), 0));
  const floor = zy.reduce((t, m) => t + MIN_WAGE[m.period.endsWith("-01") ? Number(m.period.slice(0, 4)) - 1 : Number(m.period.slice(0, 4))]!, 0);
  const due = form === "skala" ? round(Math.max(gain, floor) * 9, 100) : Math.max(round(gain * 49, 1000), round(floor * 9, 100));
  return due - zy.reduce((t, m) => t + m.health, 0);
}

/** The year's return by the reference: base, tax, the monthly advances and the rest (+ pay, - back). */
export function refYear(form: Form, zus: RefMonth[], year: string) {
  const inY = zus.filter((m) => m.period.startsWith(year));
  const paidIn = (m: RefMonth, f: (x: RefMonth) => number) => { const p = zus.find((x) => x.period === prevMonth(m.period)); return p ? f(p) : 0; };
  let gain = 0, health = 0, advances = 0, carry = 0;
  for (const m of inY) {
    const social = paidIn(m, (x) => x.social), hp = paidIn(m, (x) => x.health);
    if (form === "ryczalt12") { // art. 21 ust. 1: each month on its own, what it cannot take off rolls on
      const can = social + hp / 2 + carry, off = Math.min(can, m.income);
      carry = can - off;
      advances += zl(round(zl(m.income - off) * 12, 100));
      continue;
    }
    gain += m.income - m.costs - social;
    health += hp;
    const base = zl(Math.max(0, form === "liniowy" ? gain - Math.min(health, CAP_19[Number(year)]!) : gain));
    const soFar = form === "liniowy" ? zl(round(base * 19, 100)) : zl(round(Math.min(base, 12_000_000) * 12, 100) + round(Math.max(0, base - 12_000_000) * 32, 100));
    advances += Math.max(0, soFar - advances); // art. 44 ust. 3a: the tax so far less the advances due before
  }
  const social = inY.reduce((t, m) => t + paidIn(m, (x) => x.social), 0), hp = inY.reduce((t, m) => t + paidIn(m, (x) => x.health), 0);
  const revenue = inY.reduce((t, m) => t + m.income, 0), costs = inY.reduce((t, m) => t + m.costs, 0);
  let base: number, tax: number;
  if (form === "ryczalt12") { base = zl(revenue - Math.min(revenue, social + hp / 2)); tax = zl(round(base * 12, 100)); }
  else if (form === "liniowy") { base = zl(revenue - costs - social - Math.min(hp, CAP_19[Number(year)]!)); tax = zl(round(base * 19, 100)); }
  else {
    base = zl(revenue - costs - social);
    tax = Math.max(0, zl(round(Math.min(base, 12_000_000) * 12, 100) + round(Math.max(0, base - 12_000_000) * 32, 100) - 360_000));
  }
  return { base, tax, advances, rest: tax - advances };
}

// ---- A made-up firm: started 2026-06-08, bills 15,000 zł net a month abroad (np), pays 200 zł + VAT a month. ----

export const SIM = { firmStart: "2026-06-08", income: 1_500_000, costs: 20_000, year: 2027, today: "2028-01-15" };
const periods = () => { const ps: string[] = []; for (let p = "2026-06"; p <= "2027-12"; p = next(p)) ps.push(p); return ps; };
const next = (p: string) => { const [y, m] = p.split("-").map(Number) as [number, number]; return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const lastDay = (p: string) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5)), 0)).toISOString().slice(0, 10);

export function simBooks() {
  const invoices = periods().map((p, i) => ({
    number: `${i + 1}/${p.slice(5)}/${p.slice(0, 4)}`, currency: "PLN", tax_price: 0, net_price: SIM.income, invoice_date: lastDay(p), sale_date: lastDay(p),
    services: [{ tax_symbol: "np", name: "Usługi programistyczne" }], client_company_name: "Client Inc", client_country: "US", client_tax_code: null, ksef_number: null,
  }));
  const buys: Purchase[] = periods().map((p, i) => ({
    number: `K/${i + 1}`, issueDate: `${p}-05`, receivedOn: `${p}-05`, kind: "domestic", net: gr(SIM.costs), vat: gr(4_600),
    seller: { name: "Biuro Rachunkowe", country: "PL", taxId: "5260250274" }, ksef: { mode: "outside" },
  }));
  const sales: Sale[] = invoices.map(saleFromProvider);
  return { invoices, costs: buys.map((b) => ({ number: b.number, category: "Usługi księgowe" })), sales, buys };
}

export const simSettings = (form: Form): Settings => ({
  taxOffice: "1471", firmStart: SIM.firmStart, sickness: false, cut: {}, pit11From: {}, jobs: {}, pesel: "44051401359", form: { 2026: form },
});
/** The simulator's fetch: every address is given, so a call would be a bug, and it must not go out. */
export const noNetwork = (): Promise<Response> => Promise.reject(new Error("no network in the simulator"));
const ACCOUNT = [{ company_data: { tax_id: "5260250274", owner_name: "Jan", owner_surname: "Próba", email: "" } }];

/** The made-up year on each form through the real code, against the reference. */
export async function syntheticChecks(): Promise<Check[]> {
  const b = simBooks(), y = String(SIM.year), out: Check[] = [];
  const kp = periods().map((period) => ({ period, income: SIM.income, costs: SIM.costs }));
  for (const form of ["skala", "liniowy", "ryczalt12"] as const) {
    const s = simSettings(form), zus = refZus(form, kp), ref = refYear(form, zus, y), src = `reference (${form})`;
    for (const z of zus.filter((m) => m.period.startsWith(y))) {
      const d = draFor(b, [], ACCOUNT, s, SIM.today, z.period);
      // April: plus last year's health set right, when we owe more (what ZUS owes back is not netted here)
      const year = z.period.endsWith("-04") ? Math.max(0, refHealthYear(form, zus, String(SIM.year - 1))) : 0;
      out.push(c(`${form} DRA ${z.period} social`, d.sums.social, z.social, src), c(`${form} DRA ${z.period} health`, d.sums.health, z.health + year, src));
    }
    const r = form === "skala" ? (() => { const x = pit36DryRun(b, s, SIM.year, SIM.today).result; return { base: x.base, tax: x.tax, advances: x.advances, rest: x.balance }; })()
      : (form === "liniowy" ? pit36lDryRun : pit28DryRun)(b, s, SIM.year, SIM.today).result;
    const name = form === "skala" ? "PIT-36" : form === "liniowy" ? "PIT-36L" : "PIT-28";
    out.push(c(`${name} ${y} base`, r.base, ref.base, src), c(`${name} ${y} tax`, r.tax, ref.tax, src),
      c(`${name} ${y} advances`, r.advances, ref.advances, src), c(`${name} ${y} rest`, r.rest, ref.rest, src));
    const j = await jpkYear({ year: SIM.year, invoices: b.invoices, costs: b.costs, buys: b.buys, account: ACCOUNT, books: [] }, s, `${SIM.today}T10:00:00`,
      { addresses: { "5260250274": "ul. Prosta 1, 00-001 Warszawa" }, fetch: noNetwork });
    out.push(c(`${j.kind} ${y} income`, j.income, 12 * SIM.income, src), c(`${j.kind} ${y} costs`, j.costs, 12 * SIM.costs, src),
      c(`${j.kind} ${y} lines`, j.lines, form === "ryczalt12" ? 12 : 24, src));
  }
  return out;
}

export function formatChecks(cs: Check[]): string {
  const z = (g: number) => (g / 100).toFixed(2).padStart(12);
  const bad = cs.filter((x) => !ok(x));
  const n = (x: Check, v: number) => (x.what.endsWith(" lines") ? String(v).padStart(12) : z(v)); // a count, not money
  return [...cs.map((x) => `${ok(x) ? "ok  " : "DIFF"} ${x.what.padEnd(40)} ours ${n(x, x.ours)}  ref ${n(x, x.ref)}  ${x.source}`),
    bad.length ? `${bad.length} of ${cs.length} differ` : `all ${cs.length} match`].join("\n");
}
