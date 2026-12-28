import { expect, test } from "bun:test";
import { Hono } from "hono";
import { calendar, planOf, planRoute, whenOf } from "./plan-route";
import type { Step, Steps } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

const st = (title: string, o: Partial<Step> = {}): Step => ({ title, state: "todo", lines: [], ...o });
const list = (title: string, steps: Step[]): Steps => ({ title, intro: "", steps, warnings: [], source: "" });
const today = "2026-12-13" as const;

test("whenOf: now, by a day, from a day, or both; a start already past counts as now", () => {
  expect(whenOf(st("a"), today)).toBe("teraz");
  expect(whenOf(st("a", { due: "2027-01-05" }), today)).toBe("do 5.01");
  expect(whenOf(st("a", { from: "2027-02-15" }), today)).toBe("od 15.02");
  expect(whenOf(st("a", { from: "2027-02-15", due: "2027-04-30" }), today)).toBe("15.02–30.04");
  expect(whenOf(st("a", { from: "2026-12-01", due: "2027-01-05" }), today)).toBe("do 5.01");
});

test("calendar: only steps to do, by start then due, each under its month; those of today under Teraz", () => {
  const c = calendar([st("later", { from: "2027-02-15", due: "2027-04-30" }), st("done", { state: "done" }), st("info", { state: "info" }),
    st("now"), st("soon", { due: "2027-01-05" }), st("pit11", { from: "2027-02-15", due: "2027-03-01" }), st("spis", { from: "2026-12-31" })], today);
  expect(c.map((s) => [s.group, s.when, s.title])).toEqual([
    ["Teraz", "do 5.01", "soon"], ["Teraz", "teraz", "now"], ["Grudzień 2026", "od 31.12", "spis"],
    ["Luty 2027", "15.02–1.03", "pit11"], ["Luty 2027", "15.02–30.04", "later"]]);
});

test("calendar: each step says how long it takes, a quarter of an hour when it has no shorter time of its own", () => {
  expect(calendar([st("spis", { minutes: 10 }), st("mail")], today).map((s) => s.minutes)).toEqual([10, 15]);
});

test("planOf: the leave list first, then the year's steps, the bank's next step, the notice and clean-up", () => {
  const leave = list("Odejście", [st("1"), st("2", { from: "2027-02-15" }), st("3"), st("4"), st("5"), st("notice", { from: "2027-02-15" }), st("after")]);
  const p = planOf({ today, leave, yearEnd: list("Koniec roku", [st("mail", { due: "2027-01-05" })]),
    bank: list("Bank", [st("account", { state: "done" }), st("ceidg"), st("client")]),
    alerts: ["ZUS skoczył"], diffs: ["2026-10"] });
  expect(p.steps.map((s: any) => `${s.group}: ${s.title}`)).toEqual([...["1", "2", "3", "4", "5", "notice", "after"].map((t) => `Odejście od biura: ${t}`),
    "Teraz: mail", "Teraz: ceidg", "Luty 2027: notice"]);
  expect(p.warnings).toEqual(["ZUS skoczył", "2026-10: RÓŻNICA wobec biura (szczegóły: ksiegowosc check 2026-10)."]);
  const none = planOf({ today, bank: list("Bank", [st("a", { state: "done" })]) });
  expect([none.steps, none.warnings]).toEqual([[], []]);
});

test("GET /api/plan asks this server's lists with your request; a list that is off is left out", async () => {
  const app = new Hono(), seen: (string | null)[] = [];
  app.get("/api/leave-provider", (c) => (seen.push(c.req.header("cookie") ?? null), c.json(list("Odejście", [st("1", { state: "done" })]))));
  app.get("/api/year-end", (c) => c.json(list("Koniec roku", [st("spis", { from: "2026-12-31" })])));
  app.get("/api/check", (c) => c.json({ alerts: [] }));
  app.get("/api/gate", (c) => c.json({ months: [{ period: "2026-11", state: "clean" }, { period: "2026-10", state: "diff" }] }));
  planRoute(app, { today: () => today });
  const r = await app.request("/api/plan", { headers: { cookie: "s=1" } });
  expect(r.headers.get("cache-control")).toBe("no-store");
  const j: any = await r.json();
  expect(seen).toEqual(["s=1"]);
  expect(j.steps.map((s: any) => [s.group, s.title])).toEqual([["Odejście od biura", "1"], ["Grudzień 2026", "spis"]]);
  expect(j.warnings).toEqual(["2026-10: RÓŻNICA wobec biura (szczegóły: ksiegowosc check 2026-10)."]);
  const bare = new Hono();
  planRoute(bare, { today: () => today });
  expect(((await (await bare.request("/api/plan")).json()) as any).steps).toEqual([]);
});
