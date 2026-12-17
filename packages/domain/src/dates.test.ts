import { expect, test } from "bun:test";
import { addMonths, deadline, dueInNextMonth, easter, isDayOff, publicHolidays, workDayBefore } from "./dates";

test("Easter Sunday", () => {
  expect(easter(2026)).toBe("2026-04-05");
  expect(easter(2027)).toBe("2027-03-28");
  expect(easter(2025)).toBe("2025-04-20");
});

test("public holidays of 2026 include Corpus Christi and, from 2025, 24 December", () => {
  const h = publicHolidays(2026);
  expect(h.has("2026-04-06")).toBe(true); // Easter Monday
  expect(h.has("2026-06-04")).toBe(true); // Corpus Christi
  expect(h.has("2026-12-24")).toBe(true);
  expect(publicHolidays(2024).has("2024-12-24")).toBe(false);
});

test("deadline moves past weekends and holidays (OP art. 12 § 5)", () => {
  expect(deadline("2026-07-25")).toBe("2026-07-27"); // Saturday
  expect(deadline("2026-10-25")).toBe("2026-10-26"); // Sunday
  expect(deadline("2026-12-25")).toBe("2026-12-28"); // Christmas, then the weekend
  expect(deadline("2026-12-24")).toBe("2026-12-28");
  expect(deadline("2026-11-25")).toBe("2026-11-25");
  expect(isDayOff("2026-11-11")).toBe(true);
});

test("JPK due dates match the provider's for June to December 2026", () => {
  const want: Record<string, string> = {
    "2026-06": "2026-07-27", "2026-07": "2026-08-25", "2026-08": "2026-09-25", "2026-09": "2026-10-26",
    "2026-10": "2026-11-25", "2026-11": "2026-12-28", "2026-12": "2027-01-25",
  };
  for (const [p, d] of Object.entries(want)) expect(dueInNextMonth(p, 25)).toBe(d);
});

test("the NBP rate day is the last work day before", () => {
  expect(workDayBefore("2026-08-10")).toBe("2026-08-07"); // Monday -> Friday
  expect(workDayBefore("2026-01-07")).toBe("2026-01-05"); // 6 January is a holiday
});

test("addMonths crosses years", () => {
  expect(addMonths("2026-11", 3)).toBe("2027-02");
  expect(addMonths("2027-01", -1)).toBe("2026-12");
});
