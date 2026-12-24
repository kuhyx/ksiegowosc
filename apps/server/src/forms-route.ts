// GET /api/forms: "Co się bardziej opłaca": skala, 19% and ryczałt for a year of revenue, costs and social ZUS; the
// costs at which skala or 19% meet ryczałt; what is left "na rękę". Inputs in złoty, per month or per year; left out:
// the contract's rates (~/.config/ksiegowosc/contract.json) and the social ZUS of your settings for that year.
import type { Hono } from "hono";
import {
  FORM_YEARS, RYCZALT_RATES, breakEvenCosts, gr, parsePln, socialZus, taxForms, zusScheme, type Grosze, type TaxForm,
} from "@ksiegowosc/domain";
import { type Contract, rateFor } from "@ksiegowosc/provider-export/contract";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";

const LABELS: Record<TaxForm, string> = { skala: "Skala (12% i 32%)", liniowy: "Liniowy (19%)", ryczalt12: "Ryczałt" };

/** The year's revenue at the contract's rates and the year's social ZUS by your settings, in grosze. */
export function formsDefaults(year: number, s: Pick<Settings, "firmStart" | "sickness">, c: Contract | undefined) {
  let revenue = 0, social = 0;
  for (let m = 1; m <= 12; m++) {
    const p = `${year}-${String(m).padStart(2, "0")}`;
    revenue += (c && rateFor(c, p)?.net) || 0;
    social += socialZus(p, zusScheme(p, s.firmStart), s.sickness).social;
  }
  return { revenue: gr(revenue), social: gr(social) };
}

export interface FormsQuery { year: number; per: "month" | "year"; revenue?: string; costs?: string; social?: string; rate?: string }

/** The answer of /api/forms; throws Error on a bad input (the route answers 400). */
export function formsAnswer(q: FormsQuery, s: Pick<Settings, "firmStart" | "sickness">, c: Contract | undefined) {
  if (!Number.isInteger(q.year) || q.year < 2024 || q.year > 2100) throw new Error("year must be 2024-2100");
  const times = q.per === "month" ? 12 : 1, d = formsDefaults(q.year, s, c);
  const zl = (v: string | undefined, name: string): Grosze | undefined => {
    if (v === undefined || v.trim() === "") return undefined;
    const g = parsePln(v); // throws on a non-sum
    if (g < 0) throw new Error(`${name} must be a sum of 0 zł or more`);
    return gr(g * times);
  };
  const revenue = zl(q.revenue, "revenue") ?? d.revenue, costs = zl(q.costs, "costs") ?? gr(0);
  const social = zl(q.social, "social") ?? d.social, rate = q.rate ? Number(q.rate.replace(",", ".")) : 12;
  if (!RYCZALT_RATES.includes(rate)) throw new Error(`rate must be one of ${RYCZALT_RATES.join(", ")}`);
  const o = { ryczaltRate: rate };
  const forms = taxForms(revenue, costs, social, q.year, o).map((f) => ({
    ...f, label: f.form === "ryczalt12" ? `Ryczałt (${String(rate).replace(".", ",")}%)` : LABELS[f.form],
    onHand: gr(revenue - costs - social - f.total),
  }));
  const be = (from: TaxForm) => breakEvenCosts(revenue, social, q.year, from, "ryczalt12", o) ?? null;
  const notes = [
    "Koszty nie zmniejszają ryczałtu, a wydane pieniądze też znikają: porównuj kwotę na rękę.",
    "Szacunek roczny: podatek od całego roku, składka zdrowotna jako 12 miesięcy.",
  ];
  if (!(q.year in FORM_YEARS)) notes.push(`Płaca minimalna i przeciętna z ${Math.max(...Object.keys(FORM_YEARS).map(Number))} (brak danych na ${q.year}).`);
  return { year: q.year, per: q.per, revenue, costs, social, rate, rates: RYCZALT_RATES, forms, breakEven: { skala: be("skala"), liniowy: be("liniowy") }, notes };
}

export function formsRoute(app: Hono, load: () => Promise<{ settings: Settings }>, today: () => string, contract: () => Contract | undefined) {
  app.get("/api/forms", async (c) => {
    const { settings } = await load(), q = c.req.query();
    try {
      return c.json(formsAnswer({
        year: Number(q.year ?? Number(today().slice(0, 4)) + 1), per: q.per === "month" ? "month" : "year",
        revenue: q.revenue, costs: q.costs, social: q.social, rate: q.rate,
      }, settings, contract()));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
}
