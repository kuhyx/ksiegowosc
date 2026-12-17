import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MONTH_CHECKLIST, type Period, anomalies, gr } from "@ksiegowosc/domain";
import { type MonthCheck, NEEDS_YOU, NOT_IN_PROVIDER, cleanStreak, formatGate, gateOpen, gatePoints, monthState } from "./gate";
import type { Check } from "./month";

const ok: Check = { what: "PIT-5", ours: "1", theirs: "1", ok: true };
const diff: Check = { what: "PIT-5", ours: "1", theirs: "2", ok: false };
const notYet: Check = { what: "JPK", ours: "0", theirs: NOT_IN_PROVIDER, ok: false };
const you: Check = { what: "DRA", ours: "add pesel", theirs: NEEDS_YOU, ok: false };
const m = (period: string, ...checks: Check[]): MonthCheck => ({ period: period as Period, state: monthState(checks), checks });

test("a month is clean, pending (the provider not yet, or your input) or DIFF", () => {
  expect(monthState([ok, ok])).toBe("clean");
  expect(monthState([ok, notYet])).toBe("pending");
  expect(monthState([ok, you])).toBe("pending");
  expect(monthState([notYet, diff])).toBe("diff");
});

test("the streak skips the newest months the provider has not done, and stops at a DIFF", () => {
  const ms = [m("2026-06", diff), m("2026-07", ok), m("2026-08", ok), m("2026-09", ok), m("2026-10", ok), m("2026-11", notYet)];
  expect(cleanStreak(ms)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10"]);
  expect(cleanStreak([m("2026-09", ok), m("2026-10", diff), m("2026-11", ok)])).toEqual(["2026-11"]);
  expect(cleanStreak([m("2026-10", you), m("2026-11", you)])).toEqual([]);
});

const base = { runs: [], confirms: {}, today: "2026-12-08" as const, firstYear: 2026 };
const clean3 = [m("2026-09", ok), m("2026-10", ok), m("2026-11", ok)];

test("the gate opens only when each point holds", () => {
  const all = gatePoints({ ...base, months: clean3, runs: [{ period: "2026-11", when: "2026-12-07", ok: true }],
    restore: { when: "2026-12-01T03:30:00Z", files: 132, missing: 0 }, confirms: { pit36: "2027-04-20" }, firmBank: "mBank S.A." });
  expect(all.map((p) => p.ok)).toEqual([true, true, true, true, true]);
  expect(gateOpen(all)).toBe(true);
  expect(gateOpen(gatePoints({ ...base, months: clean3 }))).toBe(false);
  const bank = (firmBank?: string, confirms = {}) => gatePoints({ ...base, months: [], firmBank, confirms })[4]!;
  expect(bank("Provider usługi bankowe od UniCredit").ok).toBe(false);
  expect(bank(undefined).ok).toBe(false);
  expect(bank("mBank S.A.").ok).toBe(true);
  expect(bank("Provider usługi bankowe od UniCredit", { bank: "2027-01-02" }).ok).toBe(true);
});

test("a restore test must be recent and lose nothing; a failed test run does not count", () => {
  const p = (restore: { when: string; files: number; missing: number }) => gatePoints({ ...base, months: [], restore })[3]!;
  expect(p({ when: "2026-12-01", files: 9, missing: 0 }).ok).toBe(true);
  expect(p({ when: "2026-10-01", files: 9, missing: 0 }).detail).toContain("too old");
  expect(p({ when: "2026-12-01", files: 9, missing: 1 }).ok).toBe(false);
  expect(gatePoints({ ...base, months: [], runs: [{ period: "2026-11", when: "2026-12-07", ok: false }] })[2]!.ok).toBe(false);
});

test("the detail names DIFF months and what you must add", () => {
  const d = gatePoints({ ...base, months: [m("2026-06", diff), m("2026-07", you)] })[0]!.detail;
  expect(d).toContain("DIFF in 2026-06");
  expect(d).toContain("waiting for you: add pesel");
});

test("formatGate marks each point and says if the gate is open", () => {
  const closed = formatGate(gatePoints({ ...base, months: [] }));
  expect(closed).toContain("NO   1. 3 clean months in a row vs the provider");
  expect(closed).toContain("NO   5. the firm's bank account outlives the provider");
  expect(closed).toMatch(/The gate is closed: stay on the provider\.$/);
  const open = formatGate(gatePoints({ ...base, months: clean3, runs: [{ period: "2026-10", when: "2026-11-07", ok: true }, { period: "2026-11", when: "2026-12-07", ok: true }],
    restore: { when: "2026-12-01", files: 1, missing: 0 }, confirms: { pit36: "2027-04-20" }, firmBank: "mBank S.A." }));
  expect(open).toContain("OK   5. the firm's bank account outlives the provider");
  expect(open).toContain("The gate is open");
  expect(open).toContain("2026-11 ran OK on 2026-12-07");
});

test("the app's Polish (apps/app/lib/pl.dart) knows each Kontrola text: one of each shape is in its test file", () => {
  // A new or changed text fails here: put it in apps/app/test/server_texts.json ("kontrola"), and its Polish in pl.dart.
  const pesel: Check = { what: "DRA 2026-11", ours: 'add "pesel" to ~/.config/ksiegowosc/tax.json for the DRA', theirs: NEEDS_YOU, ok: false };
  const runs = [{ period: "2026-11", when: "2026-12-07", ok: true }];
  const sets = [
    gatePoints({ ...base, months: [] }),
    gatePoints({ ...base, months: [m("2026-08", diff), ...clean3, m("2026-12", pesel)], runs, restore: { when: "2026-10-01", files: 9, missing: 1 },
      confirms: { pit36: "2027-04-20", bank: "2027-01-02" } }),
    gatePoints({ ...base, months: [], restore: { when: "2026-12-01", files: 9, missing: 0 }, firmBank: "Provider usługi bankowe od UniCredit" }),
    gatePoints({ ...base, months: [], firmBank: "mBank S.A." }),
  ];
  const texts = sets.flatMap((ps) => ps.flatMap((p) => [p.what, p.detail]));
  const rows = [{ kind: "PIT-5", period: "2026-10", amount: gr(100_000) }, { kind: "PIT-5", period: "2026-11", amount: gr(150_000) },
    { kind: "ZUS", period: "2026-10", amount: gr(0) }, { kind: "ZUS", period: "2026-11", amount: gr(150_000) }];
  texts.push(...anomalies(rows as never).map((a) => a.text), ...MONTH_CHECKLIST, pesel.ours, NOT_IN_PROVIDER, NEEDS_YOU);
  const seen = new Map(texts.map((t) => [t.replace(/\d/g, "9"), t]));
  const file = JSON.parse(readFileSync(new URL("../../../apps/app/test/server_texts.json", import.meta.url), "utf8"));
  expect([...seen.values()].sort()).toEqual(file.kontrola);
});
