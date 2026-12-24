import { expect, test } from "bun:test";
import type { Obligation } from "./calendar";
import { gr } from "./money";
import { formatNrb, monthField, nipValid, nrbValid, taxMicroAccount, transferFor, yearField } from "./payments";

// 1234563218 is the sample NIP the Ministry of Finance uses; its check digit is right.
const NIP = "1234563218";
// The common IBAN sample, standing in for an NRS from ZUS.
const ZUS = "61109010140000071219812874";

test("NIP check digit", () => {
  expect(nipValid(NIP)).toBe(true);
  expect(nipValid("1234563219")).toBe(false);
  expect(nipValid("123456321")).toBe(false);
});

test("NRB check: the common IBAN sample passes, one changed digit fails", () => {
  expect(nrbValid("PL61 1090 1014 0000 0712 1981 2874")).toBe(true);
  expect(nrbValid("61109010140000071219812874")).toBe(true);
  expect(nrbValid("61109010140000071219812875")).toBe(false);
  expect(nrbValid("6110901014000007121981287")).toBe(false);
});

test("mikrorachunek: 1010 0071 222, 2 for NIP, the NIP, zeros to 26 digits, right IBAN check", () => {
  const a = taxMicroAccount(NIP);
  expect(a).toHaveLength(26);
  expect(a.slice(2)).toBe("101000712222" + NIP + "00");
  expect(nrbValid(a)).toBe(true);
  expect(formatNrb(a)).toBe(`${a.slice(0, 2)} 1010 0071 2222 1234 5632 1800`);
  expect(() => taxMicroAccount("1234563219")).toThrow();
});

test("period fields: 26M11 for a month, 26R for a year", () => {
  expect(monthField("2026-11")).toBe("26M11");
  expect(yearField(2026)).toBe("26R");
});

const ob = (o: Partial<Obligation>): Obligation => ({ date: "2026-12-29", kind: "JPK_V7M", what: "x", ...o }) as Obligation;

test("VAT for 2026-11: mikrorachunek, symbol JPK-V7M, period 26M11", () => {
  const t = transferFor(ob({ kind: "JPK_V7M", period: "2026-11", amount: gr(123456) }), { nip: NIP })!;
  expect(t.to).toBe("mikrorachunek");
  expect(t.account).toBe(taxMicroAccount(NIP));
  expect(t.amount).toBe(gr(123456));
  expect(t.tax).toEqual({ idType: "N", id: NIP, period: "26M11", symbol: "JPK-V7M" });
  expect(t.title).toBe(`/TI/N${NIP}/OKR/26M11/SFP/JPK-V7M/TXT/JPK-V7M 26M11`);
});

test("PIT-5 advance uses the symbol PIT; PIT-36 for 2026 (due 2027) uses PIT-36 and 26R", () => {
  expect(transferFor(ob({ kind: "PIT-5", period: "2026-11", date: "2026-12-21", amount: gr(10000) }), { nip: NIP })!.tax)
    .toEqual({ idType: "N", id: NIP, period: "26M11", symbol: "PIT" });
  expect(transferFor(ob({ kind: "PIT-36", period: undefined, date: "2027-04-30", amount: gr(5000) }), { nip: NIP })!.tax)
    .toEqual({ idType: "N", id: NIP, period: "26R", symbol: "PIT-36" });
});

test("ryczałt: PPE for a month, PIT-28 and the year for the rest", () => {
  expect(transferFor(ob({ kind: "ryczałt", period: "2027-01", date: "2027-02-22", amount: gr(174_900) }), { nip: NIP })!.tax)
    .toEqual({ idType: "N", id: NIP, period: "27M01", symbol: "PPE" });
  expect(transferFor(ob({ kind: "PIT-28", period: undefined, date: "2028-05-02", amount: gr(100) }), { nip: NIP })!.tax)
    .toEqual({ idType: "N", id: NIP, period: "27R", symbol: "PIT-28" });
});

test("ZUS: one transfer to the NRS; needs a valid account", () => {
  const o = ob({ kind: "ZUS", period: "2026-11", date: "2026-12-21", amount: gr(100000) });
  const t = transferFor(o, { nip: NIP, zusAccount: formatNrb(ZUS) })!;
  expect(t.to).toBe("ZUS");
  expect(t.account).toBe(ZUS);
  expect(t.tax).toBeUndefined();
  expect(() => transferFor(o, { nip: NIP })).toThrow(/zusAccount/);
  expect(() => transferFor(o, { nip: NIP, zusAccount: "61109010140000071219812875" })).toThrow(/IBAN/);
});

test("no transfer for a zero sum, an unknown sum, or a form", () => {
  expect(transferFor(ob({ amount: gr(0), period: "2026-11" }), { nip: NIP })).toBeUndefined();
  expect(transferFor(ob({ period: "2026-11" }), { nip: NIP })).toBeUndefined();
  expect(transferFor(ob({ kind: "ZUS-forms", period: "2027-01", amount: gr(1) }), { nip: NIP })).toBeUndefined();
});
