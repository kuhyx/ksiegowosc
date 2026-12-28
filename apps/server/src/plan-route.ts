// GET /api/plan: the whole Kontrola tab as one list of steps (the app's StepsScreen, compact). First "Odejście od
// biura" (leave-route.ts), then the calendar: every step still to do in Koniec roku (year-end-route.ts), the next
// one of Zmiana konta firmowego (bank-switch-route.ts), and the notice and the clean-up of the leave list, by the day
// you can start (`from`, none: now), each under its month (`group`) with its days (`when`). It asks the other routes in this server with your own request, so it shows what they show; a
// list that is off (404) or fails is left out. `warnings`: only what is wrong, last month's jumps and a month that
// differs from the provider.
import type { Hono } from "hono";
import type { IsoDate } from "@ksiegowosc/domain";
import type { Step, Steps } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PlanDeps {
  today: () => IsoDate;
}

/** A step of the plan: its section and, in the calendar, its days. */
export type PlanStep = Step & { group: string; when?: string };

const MONTHS = ["", "Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
const short = (d: IsoDate) => `${Number(d.slice(8, 10))}.${d.slice(5, 7)}`;

/** "teraz", "do 5.01", "od 15.02", "15.02–30.04": the days of a step, as of today. */
export function whenOf(s: Step, today: IsoDate): string {
  const from = s.from && s.from > today ? s.from : undefined;
  if (from && s.due) return `${short(from)}–${short(s.due)}`;
  if (from) return `od ${short(from)}`;
  return s.due ? `do ${short(s.due)}` : "teraz";
}

/** The calendar: the steps to do, by the day they start, then the day they are due; those you can do now first. */
export function calendar(steps: Step[], today: IsoDate): PlanStep[] {
  const start = (s: Step) => (s.from && s.from > today ? s.from : today);
  return steps.filter((s) => s.state === "todo")
    .sort((a, b) => start(a).localeCompare(start(b)) || (a.due ?? "9").localeCompare(b.due ?? "9"))
    .map((s) => {
      const d = start(s);
      return { ...s, minutes: s.minutes ?? 15, group: d === today ? "Teraz" : `${MONTHS[Number(d.slice(5, 7))]} ${d.slice(0, 4)}`, when: whenOf(s, today) };
    });
}

export function planOf(x: { today: IsoDate; leave?: Steps; yearEnd?: Steps; bank?: Steps; alerts?: string[]; diffs?: string[] }): Steps {
  const leave = x.leave?.steps ?? [];
  const bankNext = x.bank?.steps.find((s) => s.state === "todo");
  const dated = [...(x.yearEnd?.steps ?? []), ...(bankNext ? [bankNext] : []), ...leave.slice(5).filter((s) => s.from)];
  const steps: PlanStep[] = [...leave.map((s) => ({ ...s, group: "Odejście od biura" })), ...calendar(dated, x.today)];
  return {
    title: "Kontrola", intro: "", steps, source: "",
    warnings: [...(x.alerts ?? []), ...(x.diffs ?? []).map((m) => `${m}: RÓŻNICA wobec biura (szczegóły: ksiegowosc check ${m}).`)],
  };
}

export function planRoute(app: Hono, d: PlanDeps): void {
  app.get("/api/plan", async (c) => {
    c.header("Cache-Control", "no-store");
    const ask = async (path: string): Promise<any> => {
      const r = await app.request(path, { headers: c.req.raw.headers });
      return r.ok ? r.json() : undefined;
    };
    const [leave, yearEnd, bank, check, gate] = await Promise.all(["/api/leave-provider", "/api/year-end", "/api/bank-switch", "/api/check", "/api/gate"].map(ask));
    return c.json(planOf({ today: d.today(), leave, yearEnd, bank, alerts: check?.alerts,
      diffs: (gate?.months ?? []).filter((m: any) => m.state === "diff").map((m: any) => m.period) }));
  });
}
