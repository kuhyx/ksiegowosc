import { describe, expect, test } from "bun:test";
import { add, formatPln, gr, mulDiv, parsePln, roundToZloty, toPln } from "./money";

describe("money", () => {
  test("parse and format round-trip exactly", () => {
    expect(parsePln("10000.00")).toBe(gr(1_000_000));
    expect(parsePln("1 234,5")).toBe(gr(123450));
    expect(parsePln("-0.07")).toBe(gr(-7));
    expect(formatPln(parsePln("877.51"))).toBe("877.51");
    expect(formatPln(gr(-7))).toBe("-0.07");
    expect(() => parsePln("1.234")).toThrow();
    expect(() => parsePln("abc")).toThrow();
  });

  test("no float drift: 0.1 + 0.2 zł", () => {
    expect(formatPln(add(parsePln("0.10"), parsePln("0.20")))).toBe("0.30");
  });

  test("rejects non-integer grosze", () => {
    expect(() => gr(1.5)).toThrow();
  });

  test("mulDiv rounds half away from zero", () => {
    expect(mulDiv(gr(10005), 23, 100)).toBe(gr(2301)); // 2301.15
    expect(mulDiv(gr(50), 1, 100)).toBe(gr(1)); // 0.5 → 1
    expect(mulDiv(gr(-50), 1, 100)).toBe(gr(-1));
    expect(mulDiv(gr(49), 1, 100)).toBe(gr(0));
    expect(mulDiv(gr(1_000_000), 9, 100)).toBe(gr(90000)); // 9% of 10,000 zł
    expect(mulDiv(gr(50), 1, -100)).toBe(gr(-1)); // a negative denominator flips the sign
  });

  test("mulDiv refuses a zero or unsafe ratio", () => {
    expect(() => mulDiv(gr(1), 1, 0)).toThrow(RangeError);
    expect(() => mulDiv(gr(1), 0.5, 1)).toThrow(/bad ratio/);
    expect(() => mulDiv(gr(1), 1, 2 ** 60)).toThrow(/bad ratio/);
  });

  test("roundToZloty: under 50 gr down, 50 gr and more up", () => {
    expect(roundToZloty(parsePln("1064.49"))).toBe(parsePln("1064.00"));
    expect(roundToZloty(parsePln("1169.50"))).toBe(parsePln("1170.00"));
  });
});

test("toPln: a foreign amount at an NBP rate, exact to the grosz", () => {
  expect(toPln(10000, "4.3010")).toBe(gr(43010));
  expect(toPln(1, "4.25")).toBe(gr(4)); // 0.0425 zł -> 4 gr
  expect(toPln(10, "0.05")).toBe(gr(1)); // 0.005 zł rounds up to 1 gr
  expect(() => toPln(1, "4,30")).toThrow();
});
