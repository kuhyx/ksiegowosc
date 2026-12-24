// The simulator: every official example and every check of the made-up year match; the reference itself is
// pinned to sums worked out by hand (docs/simulate.md), so a slip in both at once shows too.
import { expect, test } from "bun:test";
import { run } from "./simulate-cli";
import { SIM, formatChecks, noNetwork, officialChecks, refHealthYear, refYear, refZus, syntheticChecks } from "./simulate";

const months = (to: string) => {
  const out: { period: string; income: number; costs: number }[] = [];
  for (let y = 2026, m = 2; `${y}-${String(m).padStart(2, "0")}` <= to; m === 12 ? (y++, m = 1) : m++) {
    out.push({ period: `${y}-${String(m).padStart(2, "0")}`, income: SIM.income, costs: SIM.costs });
  }
  return out;
};

test("official examples: all match", () => {
  const cs = officialChecks();
  expect(cs.length).toBeGreaterThan(15);
  expect(cs.filter((c) => c.ours !== c.ref)).toEqual([]);
});

test("the reference by hand: 2027 social 433.47 zł; the three returns; last year's health set right", () => {
  const kp = months("2027-12");
  for (const form of ["skala", "liniowy", "ryczalt12"] as const) expect(refZus(form, kp).find((m) => m.period === "2027-03")!.social).toBe(43_347);
  expect(refYear("skala", refZus("skala", kp), "2027")).toEqual({ base: 11_361_100, tax: 1_003_300, advances: 1_363_300, rest: -360_000 });
  expect(refYear("liniowy", refZus("liniowy", kp), "2027")).toMatchObject({ base: 10_804_300, tax: 2_052_800, rest: 0 });
  expect(refYear("ryczalt12", refZus("ryczalt12", kp), "2027")).toMatchObject({ base: 11_082_400, tax: 1_329_900 });
  expect(refHealthYear("ryczalt12", refZus("ryczalt12", kp), "2026")).toBe(199_338); // 11 x 830.58 - (6 x 498.35 + 5 x 830.58)
  expect(refHealthYear("skala", refZus("skala", kp), "2026")).toBe(-43_253);
  expect(refHealthYear("liniowy", refZus("liniowy", kp), "2026")).toBe(-43_255);
});

test("the made-up year: our code matches the reference on every form", async () => {
  const cs = await syntheticChecks();
  expect(cs.filter((c) => c.ours !== c.ref)).toEqual([]);
  expect(cs.map((c) => c.what)).toContain("JPK_EWP 2027 lines");
  expect(noNetwork()).rejects.toThrow(/no network/);
});

test("formatChecks names a difference; run says so in its exit code", async () => {
  const out = formatChecks([{ what: "x", ours: 100, ref: 101, source: "s" }, { what: "y", ours: 5, ref: 5, source: "s" }]);
  expect(out).toContain("DIFF x");
  expect(out).toContain("ok   y");
  expect(out.split("\n").at(-1)).toBe("1 of 2 differ");
  const lines: string[] = [];
  expect(await run([], (s) => lines.push(s))).toBe(0);
  expect(lines.join("\n")).toMatch(/all \d+ match$/);
});
