import { describe, expect, test } from "bun:test";
import { gr } from "./money";
import { addMonthsToDate, lateInterest, lateRateBp, reducedRate, TAX_INTEREST_FLOOR } from "./interest";
import { correctionRoute, czynnyZalDraft } from "./czynny-zal";

describe("rates (art. 56, M.P. 2026 poz. 269)", () => {
  test("10.50%, reduced 5.25%, raised 15.75% from 2026-03-05", () => {
    expect([lateRateBp("2026-03-05"), lateRateBp("2026-03-05", "reduced"), lateRateBp("2026-12-08", "raised")]).toEqual([1050, 525, 1575]);
  });
  test("11.00% the day before", () => expect(lateRateBp("2026-03-04")).toBe(1100));
  test("no rate before the table starts", () => expect(() => lateRateBp("2025-01-01")).toThrow(/lombard/));
});

describe("lateInterest (MF regulation § 2: Kz × L × O / 365, whole złoty)", () => {
  test("worked example: 10,000 zł, 31 days at 10.50% = 89.18 → 89 zł", () => {
    const r = lateInterest({ amount: gr(1_000_000), due: "2026-10-26", paid: "2026-11-26" });
    expect([r.days, r.exact, r.due]).toEqual([31, gr(8918), gr(8900)]);
  });
  test("paid on time or early: nothing", () => {
    expect(lateInterest({ amount: gr(1_000_000), due: "2026-11-20", paid: "2026-11-20" }).due).toBe(gr(0));
  });
  test("a rate change splits the days; the sum is rounded once", () => {
    // Feb 21..Mar 4 = 12 days at 11%: 36.16; Mar 5..10 = 6 days at 10.5%: 17.26; sum 53.42 → 53 zł
    const r = lateInterest({ amount: gr(1_000_000), due: "2026-02-20", paid: "2026-03-10" });
    expect(r.parts.map((p) => [p.days, p.rateBp])).toEqual([[12, 1100], [6, 1050]]);
    expect([r.exact, r.due]).toEqual([gr(5342), gr(5300)]);
  });
  test("a PIT advance of 1,170 zł, 18 days late: 6.06 zł is under 8.70 zł, so 0", () => {
    const r = lateInterest({ amount: gr(117_000), due: "2026-11-20", paid: "2026-12-08" });
    expect([r.days, r.exact, r.due, r.floor]).toEqual([18, gr(606), gr(0), TAX_INTEREST_FLOOR]);
  });
  test("half a złoty rounds up; the floor is checked before rounding", () => {
    // 2,000 zł × 15 days × 10.5% / 365 = 8.630 → under 8.70: 0. 16 days = 9.205 → 9 zł.
    expect(lateInterest({ amount: gr(200_000), due: "2026-11-01", paid: "2026-11-16" }).due).toBe(gr(0));
    expect(lateInterest({ amount: gr(200_000), due: "2026-11-01", paid: "2026-11-17" }).due).toBe(gr(900));
    // 1,825 zł × 20 days × 10.5% / 365 = 10.50 exactly → 11 zł
    expect(lateInterest({ amount: gr(182_500), due: "2026-11-01", paid: "2026-11-21" }).due).toBe(gr(1100));
  });
  test("reduced rate halves it", () => {
    const r = lateInterest({ amount: gr(1_000_000), due: "2026-10-26", paid: "2026-11-26", kind: "reduced" });
    expect([r.exact, r.due]).toEqual([gr(4459), gr(4500)]);
  });
  test("ZUS: no reduced rate; floor 1% of the least wage (48.06 zł in 2026)", () => {
    expect(() => lateInterest({ amount: gr(1), due: "2026-11-20", paid: "2026-12-01", payer: "zus", kind: "reduced" })).toThrow(/ZUS/);
    // 800 zł × 30 days × 10.5% / 365 = 6.90 zł: none for ZUS
    const z = lateInterest({ amount: gr(80_000), due: "2026-11-20", paid: "2026-12-20", payer: "zus" });
    expect([z.due, z.floor]).toEqual([gr(0), gr(4806)]);
  });
  test("a pay day after the checked date warns", () => {
    expect(lateInterest({ amount: gr(100), due: "2027-01-20", paid: "2027-02-01" }).rateUnchecked).toBe(true);
  });
});

describe("reducedRate (art. 56a)", () => {
  test("6 months after the deadline, the same day; 7 days to pay, past days off", () => {
    const r = reducedRate({ filingDeadline: "2026-11-25", corrected: "2027-01-10", paid: "2027-01-18" });
    expect(r).toEqual({ ok: true, correctBy: "2027-05-25", payBy: "2027-01-18", reasons: [] });
  });
  test("too late, paid late, or after a control: no", () => {
    const r = reducedRate({ filingDeadline: "2026-11-25", corrected: "2027-05-26", paid: "2027-06-10", control: true });
    expect(r.ok).toBe(false);
    expect(r.reasons).toHaveLength(3);
  });
  test("month ends clamp (art. 12 § 1)", () => {
    expect(addMonthsToDate("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonthsToDate("2027-08-31", 6)).toBe("2028-02-29");
  });
});

describe("czynny żal", () => {
  test("a wrong return needs a correction, not a draft (art. 16a KKS)", () => {
    expect(correctionRoute("wrong-return").draft).toBe(false);
    expect(correctionRoute("late-filing").draft).toBe(true);
  });
  test("the draft names the form, the period, the dates and the sums", () => {
    const t = czynnyZalDraft({
      place: "Warszawa", date: "2026-12-29", who: ["Jan Testowy", "NIP 111-111-11-11"], office: "Naczelnik Urzędu Skarbowego Warszawa-Test",
      kind: "late-filing", form: "JPK_V7M", period: "2026-11", dueDate: "2026-12-28", fixedOn: "2026-12-29",
      tax: gr(123_456), interest: gr(0), reason: "awaria komputera w dniu terminu.",
    });
    expect(t).toContain("nie złożyłem w terminie, który upłynął 2026-12-28, JPK_V7M za okres 2026-11.");
    expect(t).toContain("kwocie 1234,56 zł");
    expect(t).toContain("art. 54 § 1 pkt 5");
    expect(t).toContain("art. 16 § 1");
    expect(t.split("\n").at(-3)).toBe("Jan Testowy");
  });
});
