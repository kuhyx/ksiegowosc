// Validates our JPK_V7M(3) output against the official MF schema (fetched + checksummed by xsd.ts) with xmllint.
import { describe, expect, test } from "bun:test";
import { type Purchase, type Sale, gr, toPln, vatMonth, vatMonths } from "@ksiegowosc/domain";
import { buildJpkV7m, type JpkHeader, type Taxpayer } from "./jpk";
import { ensureJpkXsd } from "./xsd";

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureJpkXsd().catch((e) => (console.warn(`JPK schema tests skipped: ${e}`), "")) : "";

function validate(xml: string): { ok: boolean; out: string } {
  const p = Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: Buffer.from(xml) });
  return { ok: p.exitCode === 0, out: p.stderr.toString() };
}

/** The rest of each test holds without the schema too, which the ministry's server does not give to everybody. */
function expectValid(xml: string): void {
  if (!XSD) return;
  const v = validate(xml);
  expect(v.out).toContain("validates");
  expect(v.ok).toBe(true);
}

const h: JpkHeader = { generatedAt: "2026-12-20T10:00:00Z", systemName: "ksiegowosc", purpose: 1, taxOffice: "0202" };
const t: Taxpayer = { nip: "1234567890", firstName: "Jan", lastName: "Kowalski", birthDate: "1990-01-01", email: "jan@example.com" };
const KSEF = "1234567890-20261130-000000000000-00";
const sale = (n: string, issue: string, end: string, ksef?: string): Sale => ({
  number: n, issueDate: issue, workEnd: end, kind: "np-28b", net: gr(1_000_000), buyer: { name: "Example Client Ltd", country: "GB" },
  ksef: ksef ? { mode: "ksef", number: ksef, assignedOn: issue } : { mode: "outside" },
});
const fee = (n: string, day: string): Purchase => ({
  number: n, issueDate: day, receivedOn: day, seller: { name: "Biuro & Co <sp. z o.o.>", country: "PL", taxId: "1111111111" },
  ksef: { mode: "outside" }, kind: "domestic", net: gr(10000), vat: gr(2300),
});
const imp: Purchase = {
  number: "INV-1", issueDate: "2026-08-12", receivedOn: "2026-08-13", taxPoint: "2026-08-12", kind: "import-28b",
  seller: { name: "Cloud Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" }, net: toPln(10000, "4.3000"), rate: 23,
};

describe("JPK_V7M(3) schema", () => {
  test.skipIf(!XSD)("the validator rejects a broken file", () => {
    const xml = buildJpkV7m(h, t, vatMonth("2026-11", [], [])).replace("<P_51>", "<P_99>").replace("</P_51>", "</P_99>");
    expect(validate(xml).ok).toBe(false);
  });

  test("a month with one KSeF sale and no costs is valid", () => {
    const xml = buildJpkV7m(h, t, vatMonth("2026-11", [sale("1/11/2026", "2026-11-30", "2026-11-30", KSEF)], []));
    expect(xml).toContain(`<NrKSeF>${KSEF}</NrKSeF>`);
    expect(xml).toContain("<NrKontrahenta>BRAK</NrKontrahenta>");
    expect(xml).toContain("<K_11>10000.00</K_11>");
    expect(xml).toContain("<P_11>10000</P_11>");
    expectValid(xml);
  });

  test("import of services, carry forward in and out, BFK rows, escaping: valid", () => {
    const [, aug] = vatMonths(["2026-07", "2026-08"], [sale("1/05/2026", "2026-05-04", "2026-04-30"),
      sale("FV 2/2026", "2026-07-31", "2026-07-31"), sale("FV 3/2026", "2026-08-31", "2026-08-31")],
    [fee("FEE/1/07", "2026-07-01"), fee("FEE/2/08", "2026-08-03"), imp]);
    const xml = buildJpkV7m(h, t, aug!);
    expect(xml).toContain("<K_29>430.00</K_29>");
    expect(xml).toContain("<DataWplywu>2026-08-13</DataWplywu>");
    expect(xml).toContain("<P_39>23</P_39>");
    expect(xml).toContain("Biuro &amp; Co &lt;sp. z o.o.&gt;");
    expectValid(xml);
  });

  test("a refund in 40 days, as a correction: valid", () => {
    const m = vatMonth("2026-09", [], [fee("FEE/3/09", "2026-09-01")], { refund: "all" });
    const xml = buildJpkV7m({ ...h, purpose: 2, correctionReason: "Zwrot nadwyżki" }, t, m);
    expect(xml).toContain("<P_54>23</P_54>");
    expect(xml).toContain("<P_560>1</P_560>");
    expectValid(xml);
  });
});

test("refuses periods before 2026-02 and bad headers", () => {
  const m = vatMonth("2026-01", [], []);
  expect(() => buildJpkV7m(h, t, m)).toThrow(/2026-02/);
  const n = vatMonth("2026-11", [], []);
  expect(() => buildJpkV7m({ ...h, taxOffice: "12" }, t, n)).toThrow();
  expect(() => buildJpkV7m({ ...h, purpose: 2 }, t, n)).toThrow(/reason/);
});
