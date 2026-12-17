// Validates our FA(3) output against the official MF schema (fetched + checksummed by xsd.ts) with xmllint.
import { describe, expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { buildFa3, type Fa3Invoice } from "./fa3";
import { ensureFa3Xsd } from "./xsd";

const xmllint = Bun.which("xmllint");
// Cached after the first run; needs the network once. Skip only when offline with an empty cache.
const XSD = xmllint ? await ensureFa3Xsd().catch((e) => (console.warn(`FA(3) schema tests skipped: ${e}`), "")) : "";

function validate(xml: string): { ok: boolean; out: string } {
  const p = Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });
  return { ok: p.exitCode === 0, out: p.stderr.toString() };
}

const base: Fa3Invoice = {
  generatedAt: "2026-11-30T03:36:59Z", systemInfo: "ksiegowosc",
  seller: { nip: "1234567890", name: "Jan Kowalski", country: "PL", addressL1: "ul. Prosta 1, 00-001 Warszawa" },
  buyer: { name: "Acme Inc.", country: "US", addressL1: "1 Main St, 10001 New York" }, currency: "PLN",
  issueDate: "2026-11-30", number: "1/11/2026", saleDate: "2026-11-30",
  lines: [{ name: "IT services", unit: "szt.", quantity: 1, unitNet: gr(1_000_000), net: gr(1_000_000), rate: "np I" }],
  reverseCharge: true, notes: [{ key: "Uwagi", value: "Odwrotne obciążenie – usługa poza Polską" }],
  payment: { due: "2026-12-14", form: 6, account: "12345678901234567890123456", bankName: "Bank" },
};

describe.skipIf(!xmllint || !XSD)("FA(3) schema", () => {
  test("a typical invoice is valid", () => {
    const r = validate(buildFa3(base));
    expect(r.out).toContain("validates");
    expect(r.ok).toBe(true);
  });

  test("a paid invoice, many lines, grosze amounts, no notes: valid", () => {
    const r = validate(buildFa3({
      ...base, notes: [],
      lines: [
        { name: "A", unit: "h", quantity: 3, unitNet: gr(15050), net: gr(45150), rate: "np I" },
        { name: "B & <C>", unit: "szt.", quantity: 1, unitNet: gr(1), net: gr(1), rate: "np I" },
      ],
      payment: { ...base.payment, paidOn: "2026-12-01" },
    }));
    expect(r.out).toContain("validates");
    expect(r.ok).toBe(true);
  });

  test("the schema rejects a broken invoice (the check is real)", () => {
    const r = validate(buildFa3(base).replace("<tns:P_2>", "<tns:P_2x>").replace("</tns:P_2>", "</tns:P_2x>"));
    expect(r.ok).toBe(false);
  });
});
