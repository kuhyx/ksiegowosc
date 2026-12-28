import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { GatePoint } from "@ksiegowosc/test-month/gate";
import { SHOTS } from "./guide-pictures";
import type { Step } from "./steps";
import { leaveOf, leaveRoute } from "./leave-route";

const pts = (ok: boolean[]): GatePoint[] => ok.map((o, i) => ({ n: i + 1, what: "x", ok: o, detail: "-" }));
// The step of pit36-file.ts as it comes once the PIT-36 is ready (its own tests are in pit36-file.test.ts).
const ready: Step = { title: "PIT-36 za 2026", state: "todo", lines: ["Gotowy do wysłania: zwrot 100,00 zł."],
  action: { label: "Wysłałem PIT-36", path: "/api/pit36/filed/2026" }, links: [{ label: "e-Urząd", url: "https://x" }],
  guide: { label: "Krok po kroku", pages: [{ title: "Zaloguj się do e-Urzędu Skarbowego", shot: "eus-start", lines: [] }, { title: "Wyślij", lines: [] }] } };
const base = { months: [], confirms: {}, today: "2026-12-05" as const, firstYear: 2026, pit36: ready };

test("each step still to do has a guide; done ones have none; the bank opens its own list", () => {
  const s = leaveOf({ ...base, points: pts([true, false, true, true, false]) });
  expect(s.steps.map((x) => x.state)).toEqual(["done", "todo", "done", "done", "todo", "todo", "todo", "todo", "todo", "todo"]);
  for (const x of s.steps) if (x.state === "todo" && !x.open?.path.includes("bank")) expect(x.guide?.pages.length).toBeGreaterThan(0);
  expect(s.steps[0]!.guide).toBeUndefined();
  expect(s.steps[4]!.open).toEqual({ label: "Zmiana konta firmowego", path: "/api/bank-switch", title: "Zmiana konta firmowego" });
  // Step 2 is our PIT-36 to send, with its title and the gate's day.
  expect(s.steps[1]!).toMatchObject({ title: "PIT-36 za 2026 wysłany", state: "todo", due: "2027-04-30", action: ready.action });
  // No notice before the gate is open; the clean-up waits for the notice.
  expect(s.steps[5]!.action).toBeUndefined();
  expect(s.steps[6]!.action).toBeUndefined();
  // Every photo a guide asks for is one the server can take.
  const shots = s.steps.flatMap((x) => x.guide?.pages ?? []).flatMap((p) => (p.shot ? [p.shot] : []));
  expect(shots.length).toBeGreaterThan(4);
  for (const n of shots) expect(Object.hasOwn(SHOTS, n)).toBe(true);
});

test("after the notice: the last month booked and the app's access; ZUS-PEL only when the provider sends the DRA", () => {
  const s = leaveOf({ ...base, points: pts([true, true, true, true, true]), confirms: { pit36: "2027-03-01", cancelled: "2027-03-10" }, draByAccountant: true });
  expect(s.steps[5]!.lines[0]).toBe("Złożone 10 marca 2027. Biuro księguje jeszcze marzec 2027; dostęp do biura masz do 30 kwietnia 2027.");
  expect(s.steps[6]!.action?.path).toBe("/api/leave-provider/upl1");
  // Sent: the day, no key, no guide.
  expect(s.steps[1]).toMatchObject({ state: "done", lines: ["Wysłany 1 marca 2027."], action: undefined, guide: undefined, links: undefined });
  expect(s.steps[7]!.guide!.pages.some((p) => p.shot === "ezus-start")).toBe(true);
  const noPel = leaveOf({ ...base, points: pts([true, true, true, true, true]) });
  expect(noPel.steps.some((x) => x.guide?.pages.some((p) => p.shot === "ezus-start"))).toBe(false);
  expect(noPel.steps[5]!.action?.path).toBe("/api/leave-provider/cancelled");
});

test("POST notes today in gate.json and keeps what was there", async () => {
  const f = join(mkdtempSync(join(tmpdir(), "leave-")), "gate.json"), app = new Hono();
  await Bun.write(f, JSON.stringify({ bank: "2027-01-02" }));
  leaveRoute(app, { confirms: f, today: () => "2027-03-10", facts: async () => ({ points: pts([true, true, true, true, true]), months: [], firstYear: 2026 }) });
  expect((await (await app.request("/api/leave-provider/cancelled", { method: "POST" })).json()).said).toContain("wypowiedzenie");
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ bank: "2027-01-02", cancelled: "2027-03-10" });
  expect((await app.request("/api/leave-provider/nope", { method: "POST" })).status).toBe(404);
  const got = await (await app.request("/api/leave-provider")).json();
  expect(got.steps[5].state).toBe("done");
});

test("points not done yet: each has its guide; with no books of the year, step 2 says so; a failed load is an error", async () => {
  const months = [{ period: "2026-10" as const, state: "diff" as const, checks: [] }, { period: "2026-11" as const, state: "clean" as const, checks: [] }];
  const s = leaveOf({ ...base, months, points: pts([false, false, false, false, false]) });
  expect(s.steps.slice(0, 4).map((x) => x.guide?.pages[0]?.title)).toEqual(["Co sprawdza aplikacja", "Zaloguj się do e-Urzędu Skarbowego", "Na komputerze", "Na komputerze"]);
  expect(s.steps[0]!.lines.slice(0, 2)).toEqual(["Czyste z rzędu: 2026-11.", "RÓŻNICA w: 2026-10."]);
  const none = leaveOf({ ...base, months, points: pts([false, false, false, false, false]), pit36: undefined });
  expect(none.steps[1]).toMatchObject({ title: "PIT-36 za 2026 wysłany", lines: ["Brak ksiąg roku albo rok nie jest na skali."] });
  expect(s.steps[2]!.copies?.[0]?.value).toBe("bun tools/test-month/src/cli.ts run");
  const app = new Hono();
  leaveRoute(app, { confirms: "/nonexistent/gate.json", today: () => "2026-12-05", facts: async () => { throw new Error("no snapshot"); } });
  const r = await app.request("/api/leave-provider");
  expect(r.status).toBe(400);
  expect(await r.json()).toEqual({ error: "no snapshot" });
});

test("the calendar's days: the notice when the PIT-36 can go, or today once 1–5 are done; the clean-up after the provider's last month", () => {
  const days = (s: ReturnType<typeof leaveOf>) => {
    const [notice, ...after] = s.steps.slice(5).map((x) => x.from);
    expect(new Set(after).size).toBe(1); // all that is left after leaving opens on one day
    return [notice, after[0]];
  };
  expect(days(leaveOf({ ...base, points: pts([true, false, true, true, true]), pit36: { ...ready, from: "2027-03-01" } }))).toEqual(["2027-03-01", "2027-05-01"]);
  expect(days(leaveOf({ ...base, points: pts([true, false, true, true, true]) }))).toEqual([undefined, undefined]);
  expect(days(leaveOf({ ...base, points: pts([true, true, true, true, false]) }))).toEqual([undefined, undefined]);
  expect(days(leaveOf({ ...base, points: pts([true, true, true, true, true]) }))).toEqual(["2026-12-05", "2027-02-01"]);
  expect(days(leaveOf({ ...base, points: pts([true, true, true, true, true]), confirms: { cancelled: "2027-03-10" } }))).toEqual([undefined, "2027-05-01"]);
  expect(days(leaveOf({ ...base, points: pts([true, true, true, true, true]), confirms: { cancelled: "2027-03-10", cleaned: "2027-05-02" } }))).toEqual([undefined, undefined]);
});

test("what is left after leaving is cut into steps of a quarter of an hour, each with its own tick; the office's account last", () => {
  const all = { ...base, points: pts([true, true, true, true, true]), draByAccountant: true };
  const after = (confirms: Parameters<typeof leaveOf>[0]["confirms"], more = {}) =>
    leaveOf({ ...all, ...more, confirms }).steps.slice(6).map((s) => [s.title, s.state, s.action?.path.split("/").at(-1)]);
  const names = ["Po odejściu: odwołaj UPL-1", "Po odejściu: odwołaj ZUS-PEL", "Po odejściu: unieważnij certyfikat biura w KSeF",
    "Po odejściu: zamknij konto bankowe biura", "Po odejściu: zamknij konto w biurze"];
  expect(after({ cancelled: "2027-03-10" })).toEqual(names.map((n, i) => [n, "todo", ["upl1", "pel", "ksef", "officeBank", undefined][i]]));
  expect(after({ cancelled: "2027-03-10", upl1: "2027-05-01", pel: "2027-05-02", ksef: "2027-05-03", officeBank: "2027-05-04" }).at(-1)).toEqual([names[4], "todo", "cleaned"]);
  // Ticked as a whole, before it was cut: all of it is done.
  expect(after({ cancelled: "2027-03-10", cleaned: "2027-05-05" }).every(([, state]) => state === "done")).toBe(true);
  expect(after({ cancelled: "2027-03-10" }, { draByAccountant: false }).map(([n]) => n)).toEqual(names.filter((n) => !n.includes("PEL")));
});
