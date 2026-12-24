import { describe, expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { amount, buildFa3, type Fa3Invoice } from "./fa3";

test("amount: whole złoty without decimals, else two decimals", () => {
  expect(amount(gr(1_000_000))).toBe("10000");
  expect(amount(gr(1_000_050))).toBe("10000.50");
  expect(amount(gr(-7))).toBe("-0.07");
});

test("refuses what we have not researched yet", () => {
  const base = sample();
  expect(() => buildFa3({ ...base, lines: [{ ...base.lines[0]!, rate: "23" as never }] })).toThrow();
  expect(() => buildFa3({ ...base, buyer: { ...base.buyer, country: "PL" } })).toThrow();
});

test("paid invoice: Zaplacono and DataZaplaty instead of the due date", () => {
  const xml = buildFa3({ ...sample(), payment: { ...sample().payment, paidOn: "2026-12-01" } });
  expect(xml).toContain("<tns:Zaplacono>1</tns:Zaplacono><tns:DataZaplaty>2026-12-01</tns:DataZaplaty><tns:FormaPlatnosci>");
  expect(xml).not.toContain("TerminPlatnosci");
});

test("escapes XML special characters", () => {
  const xml = buildFa3({ ...sample(), buyer: { ...sample().buyer, name: `A & B <"x">` } });
  expect(xml).toContain("<tns:Nazwa>A &amp; B &lt;&quot;x&quot;&gt;</tns:Nazwa>");
});

function sample(): Fa3Invoice {
  return {
    generatedAt: "2026-11-30T08:00:00Z", systemInfo: "ksiegowosc",
    seller: { nip: "0000000000", name: "S", country: "PL", addressL1: "a" },
    buyer: { name: "B", country: "GB", addressL1: "b" }, currency: "PLN",
    issueDate: "2026-11-30", number: "1/11/2026", saleDate: "2026-11-30",
    lines: [{ name: "IT", unit: "szt.", quantity: 1, unitNet: gr(1_000_000), net: gr(1_000_000), rate: "np I" }],
    reverseCharge: true, notes: [], payment: { due: "2026-12-14", form: 6, account: "1", bankName: "x" },
  };
}
