// /api/forms ("Co się bardziej opłaca"): made-up sums only.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type Data, createApp } from "./app";
import { createAuth } from "./auth";
import { formsAnswer, formsDefaults } from "./forms-route";

const settings: Settings = { taxOffice: "", firmStart: "2026-02-09", sickness: false, cut: {}, pit11From: {}, jobs: {} };
const contract = { client: "X", rates: [{ from: "2026-02" as const, net: "10000", source: "umowa" }] };
const data = { snapshot: "/fake", settings, books: { sales: [], buys: [] }, account: [], inf: { saf: [], pit: [], zus: [] } } as Data;
const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), "ks-forms-")), "p.json"), localOrigins: ["http://localhost:8787"] });
const open = { ...auth, guard: async (_c: unknown, next: () => Promise<void>) => next() } as typeof auth;
const H = { host: "localhost:8787", origin: "http://localhost:8787" };
const app = (c?: typeof contract) => createApp({ load: async () => data, today: () => "2026-12-09" }, open, c ? { contract: () => c } : {});
const get = async (p: string, c = contract) => { const r = await app(c).request(p, { headers: H }); return { status: r.status, body: (await r.json()) as any }; };

test("formsDefaults: a year at the contract's rate; social ZUS by the settings (none in the ulga months)", () => {
  const d = formsDefaults(2027, settings, contract);
  expect(d.revenue).toBe(gr(12 * 1_000_000));
  expect(d.social).toBeGreaterThan(0);
  const first = formsDefaults(2026, { ...settings, firmStart: "2026-08-03" }, undefined);
  expect(first).toEqual({ revenue: gr(0), social: gr(0) }); // ulga na start all year
});

test("formsAnswer: monthly inputs x 12, na rękę, break-even costs against ryczałt, the rate's label", () => {
  const a = formsAnswer({ year: 2027, per: "month", revenue: "15000", costs: "250", social: "433,47", rate: "8,5" }, settings, contract);
  expect(a.revenue).toBe(gr(18_000_000));
  expect(a.costs).toBe(gr(300_000));
  expect(a.social).toBe(gr(520_164));
  const r = a.forms.find((f) => f.form === "ryczalt12")!;
  expect(r.label).toBe("Ryczałt (8,5%)");
  expect(r.onHand).toBe(gr(a.revenue - a.costs - a.social - r.total));
  expect(a.forms.find((f) => f.form === "skala")!.label).toBe("Skala (12% i 32%)");
  expect(a.breakEven.skala).toBeGreaterThan(0);
  expect(a.notes.some((n) => n.includes("brak danych na 2027"))).toBe(true);
  // a year: the sums as given; left out: the defaults, no costs, 12%
  const y = formsAnswer({ year: 2026, per: "year", revenue: "", costs: " " }, settings, contract);
  expect(y).toMatchObject({ rate: 12, costs: gr(0), revenue: gr(11 * 1_000_000) });
  expect(y.notes.some((n) => n.includes("brak danych"))).toBe(false);
});

test("formsAnswer: skala already cheaper gives 0 costs; bad inputs throw", () => {
  const a = formsAnswer({ year: 2026, per: "year", revenue: "10000", social: "0", rate: "17" }, settings, undefined);
  expect(a.breakEven.skala).toBe(gr(0));
  expect(() => formsAnswer({ year: 2020, per: "year" }, settings, undefined)).toThrow("year must be 2024-2100");
  expect(() => formsAnswer({ year: 2026, per: "year", costs: "-5" }, settings, undefined)).toThrow("costs must be a sum of 0 zł or more");
  expect(() => formsAnswer({ year: 2026, per: "year", revenue: "abc" }, settings, undefined)).toThrow("not a PLN amount");
  expect(() => formsAnswer({ year: 2026, per: "year", rate: "11" }, settings, undefined)).toThrow("rate must be one of");
});

test("GET /api/forms: defaults to next year; 400 on a bad input; no contract: revenue 0", async () => {
  const r = await get("/api/forms?per=month&revenue=15000");
  expect(r.status).toBe(200);
  expect(r.body.year).toBe(2027);
  expect(r.body.forms).toHaveLength(3);
  expect((await get("/api/forms?year=1999")).status).toBe(400);
  const none = await app().request("/api/forms?year=2026", { headers: H });
  expect(((await none.json()) as any).revenue).toBe(0);
});
