// Cases from docs/legal/vat-jpk.md, on made-up books.
import { describe, expect, test } from "bun:test";
import { gr, toPln } from "./money";
import { type Purchase, type Sale, deductionPeriod, rowMark, salePeriod, vatMonth, vatMonths } from "./vat";

const client = { name: "Acme Inc.", country: "US" };
const sale = (number: string, issueDate: string, workEnd: string, ksefOn?: string): Sale => ({
  number, issueDate, workEnd, buyer: client, kind: "np-28b", net: gr(1_000_000),
  ksef: ksefOn ? { mode: ksefOn === issueDate ? "ksef" : "outside", number: `0000000000-${ksefOn.replace(/-/g, "")}-X-00`, assignedOn: ksefOn }
    : { mode: "outside" },
});
const fee = (number: string, day: string): Purchase => ({
  number, issueDate: day, receivedOn: day, seller: { name: "PROVIDER", country: "PL", taxId: "2785454916" },
  ksef: { mode: "outside" }, kind: "domestic", net: gr(25000), vat: gr(5750),
});
const cloud: Purchase = {
  number: "OCI615G4-3336", issueDate: "2026-08-10", receivedOn: "2026-08-10", taxPoint: "2026-08-10",
  seller: { name: "Cloud Tools Ltd", country: "IE", taxId: "0000000X" }, ksef: { mode: "outside" },
  kind: "import-28b", net: toPln(10000, "4.3010"), rate: 23,
};

describe("tax point", () => {
  test("the month of the work holds the sale, even if the invoice comes later", () => {
    expect(salePeriod(sale("1/07/2026", "2026-07-03", "2026-06-30"))).toBe("2026-06");
    expect(salePeriod(sale("1/11/2026", "2026-11-30", "2026-11-30"))).toBe("2026-11");
  });
  test("a full payment before the work moves the sale to the month of pay", () => {
    expect(salePeriod({ ...sale("x", "2026-08-01", "2026-08-31"), prepaidOn: "2026-07-20" })).toBe("2026-07");
  });
});

describe("KSeF marks", () => {
  test("1/07/2026 got its KSeF number after the June JPK, so that row bears BFK", () => {
    const s = sale("1/07/2026", "2026-07-03", "2026-06-30", "2026-07-28");
    expect(rowMark(s.ksef, "2026-07-27")).toEqual({ mark: "BFK" });
    expect(rowMark(s.ksef, "2026-07-28")).toEqual({ NrKSeF: s.ksef.number! });
  });
  test("offline24 without a number yet is DI; a failure invoice is OFF", () => {
    expect(rowMark({ mode: "offline24" }, "2026-07-27")).toEqual({ mark: "DI" });
    expect(rowMark({ mode: "awaria" }, "2026-07-27")).toEqual({ mark: "OFF" });
    expect(() => rowMark({ mode: "ksef" }, "2026-07-27")).toThrow();
  });
});

describe("a month", () => {
  test("one np sale: K_11 = 10000.00, P_11 = 10000, nothing to pay", () => {
    const m = vatMonth("2026-11", [sale("1/11/2026", "2026-11-30", "2026-11-30", "2026-11-30")], []);
    expect(m.sales[0]!.K_11).toBe(gr(1_000_000));
    expect(m.sales[0]!.saleDate).toBeUndefined(); // same as the issue date
    expect(m.decl.P_11).toBe(gr(1_000_000));
    expect(m.decl.P_51).toBe(gr(0));
    expect(m.due).toBe("2026-12-28");
  });
  test("the sale date shows when it differs from the issue date", () => {
    const m = vatMonth("2026-06", [sale("1/07/2026", "2026-07-03", "2026-06-30")], []);
    expect(m.sales[0]!.saleDate).toBe("2026-06-30");
  });
  test("the accounting fee: K_42 = 250.00 and K_43 = 57.50 (P_43 rounds up to 58)", () => {
    const m = vatMonth("2026-09", [], [fee("44516/09/2026", "2026-09-01")]);
    expect(m.purchases[0]).toMatchObject({ K_42: gr(25000), K_43: gr(5750) });
    expect(m.decl).toMatchObject({ P_42: gr(25000), P_43: gr(5800), P_48: gr(5800), P_53: gr(5800), P_62: gr(5800) });
  });
  test("import from Ireland: 100 EUR at 4.3010 gives K_29 430.10, K_30 98.92, and the same back in K_42/K_43", () => {
    const m = vatMonth("2026-08", [], [cloud]);
    expect(m.sales[0]).toMatchObject({ K_29: gr(43010), K_30: gr(9892) });
    expect(m.purchases[0]).toMatchObject({ K_42: gr(43010), K_43: gr(9892) });
    expect(m.sales[0]!.saleDate).toBeUndefined();
    expect(m.decl).toMatchObject({ P_29: gr(43000), P_30: gr(9900), P_38: gr(9900), P_43: gr(9900), P_51: gr(0), P_53: gr(0) });
    expect(m.outputVat).toBe(gr(9892));
  });
  test("P_ fields round the column sum, not each row", () => {
    const a = { ...fee("a", "2026-09-01"), net: gr(1049), vat: gr(241) }; // 10.49 + 2.41
    const b = { ...fee("b", "2026-09-02"), net: gr(1049), vat: gr(241) };
    const m = vatMonth("2026-09", [], [a, b]);
    expect(m.decl.P_42).toBe(gr(2100)); // 20.98 -> 21, not 10 + 10
    expect(m.decl.P_43).toBe(gr(500)); // 4.82 -> 5
  });
});

describe("carry forward and refund", () => {
  const months = ["2026-07", "2026-08", "2026-09"];
  const buys = [fee("4407/07/2026", "2026-07-01"), fee("49162/08/2026", "2026-08-03"), cloud, fee("44516/09/2026", "2026-09-01")];
  test("each P_62 becomes the next P_39", () => {
    const [jul, aug, sep] = vatMonths(months, [], buys);
    expect(jul!.decl.P_62).toBe(gr(5800));
    expect(aug!.decl).toMatchObject({ P_39: gr(5800), P_43: gr(15600), P_48: gr(21400), P_38: gr(9900), P_53: gr(11500), P_62: gr(11500) });
    expect(sep!.decl).toMatchObject({ P_39: gr(11500), P_62: gr(17300) });
  });
  test("asking for a refund empties the carry forward and sets the 40-day term", () => {
    const [, , sep] = vatMonths(months, [], buys, (p) => (p === "2026-09" ? { refund: "all" } : {}));
    expect(sep!.decl).toMatchObject({ P_54: gr(17300), P_62: gr(0), refund: "40d" });
    expect(() => vatMonth("2026-09", [], buys, { refund: gr(5900) })).toThrow(); // more than the 58 zł excess
    expect(() => vatMonth("2026-09", [], buys, { refund: gr(150) })).toThrow(); // not whole zł
  });
});

describe("deduction period", () => {
  test("a domestic cost: the month we got it, or up to three months on", () => {
    expect(deductionPeriod(fee("f", "2026-11-01"))).toBe("2026-11");
    expect(deductionPeriod({ ...fee("f", "2026-11-01"), deductIn: "2027-02" })).toBe("2027-02");
    expect(() => deductionPeriod({ ...fee("f", "2026-11-01"), deductIn: "2027-03" })).toThrow(/86 ust. 13/);
  });
  test("an import: always the month of its tax point", () => {
    expect(deductionPeriod(cloud)).toBe("2026-08");
    expect(() => deductionPeriod({ ...cloud, deductIn: "2026-09" })).toThrow();
  });
});
