import { describe, expect, test } from "bun:test";
import { healthCap19 } from "./forms";
import { healthOnLiniowy, liniowyMonths, pit36l } from "./liniowy";
import { gr, parsePln } from "./money";

const zl = (s: string) => parsePln(s);
const m = (period: string, income: string, costs: string, socialPaid = "0", healthPaid = "0") =>
  ({ period, income: zl(income), costs: zl(costs), socialPaid: zl(socialPaid), healthPaid: zl(healthPaid) });

describe("liniowyMonths", () => {
  test("19% of the gain so far, less social ZUS and the health paid, less the advances due", () => {
    const r = liniowyMonths([m("2027-01", "20000", "1000"), m("2027-02", "20000", "0", "1000", "931")]);
    expect(r.map((x) => [x.base, x.taxSoFar, x.toPay])).toEqual([
      [zl("19000"), zl("3610"), zl("3610")],
      [zl("37069"), zl("7043"), zl("3433")], // 38,000 - 931 = 37,069; 19% = 7,043.11
    ]);
    expect(r[1]!.due).toBe("2027-03-22"); // the 20th is a Saturday
  });

  test("health comes off up to the year's cap (14,100 zł in 2026)", () => {
    expect(healthCap19(2026)).toBe(zl("14100"));
    expect(healthCap19(2027)).toBe(zl("15100"));
    expect(healthCap19(2030)).toBe(zl("15100"));
    expect(healthCap19(2025)).toBe(zl("12900"));
    const r = liniowyMonths([m("2026-03", "100000", "0", "0", "15000")]);
    expect(r[0]!.healthOff).toBe(zl("14100"));
    expect(r[0]!.base).toBe(zl("85900"));
  });

  test("a loss gives no tax, and a later gain pays only what is due on the sum", () => {
    const r = liniowyMonths([m("2026-01", "0", "5000"), m("2026-02", "10000", "0")]);
    expect(r.map((x) => x.toPay)).toEqual([gr(0), zl("950")]);
    expect(pit36l(r)).toEqual({ gain: zl("5000"), healthOff: gr(0), base: zl("5000"), tax: zl("950"), advances: zl("950"), rest: gr(0) });
  });
});

describe("healthOnLiniowy", () => {
  test("4.9% of last month's gain, at least the floor", () => {
    const floor = zl("432.54");
    expect(healthOnLiniowy(zl("10000"), floor)).toBe(zl("490"));
    expect(healthOnLiniowy(zl("5000"), floor)).toBe(floor);
    expect(healthOnLiniowy(zl("-100"), floor)).toBe(floor);
  });
});
