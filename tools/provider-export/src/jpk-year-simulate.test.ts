// The yearly JPK is never sent: the simulation builds the gate's package and checks it, with no network at all.
import { describe, expect, test } from "bun:test";
import { createCipheriv, createDecipheriv, generateKeyPairSync } from "node:crypto";
import type { YearJpk } from "./jpk-year";
import { authYear, monthDiffs, openPart, sendDay, simulateYearJpk } from "./jpk-year-simulate";

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pub = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
const months = (f: (i: number) => [number, number]) =>
  Array.from({ length: 12 }, (_, i) => ({ period: `2026-${String(i + 1).padStart(2, "0")}`, income: f(i)[0], costs: f(i)[1] }));
const r: YearJpk = {
  kind: "JPK_PKPIR", lines: 2, income: 100_000, costs: 2_000,
  xml: `<JPK><Naglowek><KodFormularza kodSystemowy="JPK_PKPIR (3)" wersjaSchemy="1-0">JPK_PKPIR</KodFormularza></Naglowek><P>zażółć</P></JPK>`,
  who: { nip: "2222222222", firstName: "Jan", lastName: "Testowy", birthDate: "1980-01-01", email: "" },
  byMonth: months((i) => (i === 1 ? [100_000, 0] : i === 2 ? [0, 2_000] : [0, 0])),
  provider: { income: 100_000, costs: 2_000, byMonth: months((i) => (i === 1 ? [100_000, 0] : i === 2 ? [0, 2_000] : [0, 0])) },
};
const pit = { "2025": "1234.56" };
const offline = () => { throw new Error("no network in a simulation"); };

describe("which PIT signs the send", () => {
  test("two years before the send; a year not ended yet is sent from 1 January after it", () => {
    expect(authYear("2027-04-01")).toBe(2025);
    expect(sendDay(2026, "2026-12-09")).toBe("2027-01-01");
    expect(sendDay(2026, "2027-12-31")).toBe("2027-12-31");
    expect(sendDay(2026, "2026-12-31")).toBe("2027-01-01");
  });
});

describe("simulateYearJpk", () => {
  test("builds what the gate would get, checks it, and fetches nothing", () => {
    const real = globalThis.fetch;
    globalThis.fetch = offline as never;
    try {
      const s = simulateYearJpk(r, 2026, "JPK_PKPIR_2026.xml", pit, { keyPem: pub, today: "2026-12-09" });
      expect(s.ok).toBe(true);
      expect(s.authYear).toBe(2025);
      expect(s.report).toEqual([
        "ok AuthData: NIP, name, birth date, przychód from your PIT for 2025",
        "ok the encrypted part opens to JPK_PKPIR_2026.xml, byte for byte",
        "ok InitUpload names the file, its size and its SHA-256",
        "ok every month's sums match the provider's KPiR",
        "ok year income 1000.00 = the provider",
      ]);
      expect(s.authXml).toContain("<podp:Kwota>1234.56</podp:Kwota>");
      expect(s.packed.initUpload).toContain("<FormCode systemCode=\"JPK_PKPIR (3)\" schemaVersion=\"1-0\">JPK_PKPIR</FormCode>");
      // The AES key goes locked by the gate's 2048-bit RSA key; with it the gate reads the same AuthData.
      const locked = /<EncryptionKey[^>]*>([^<]+)</.exec(s.packed.initUpload)![1]!;
      expect(Buffer.from(locked, "base64").length).toBe(256);
      const key = s.packed.secret.key;
      const enc = /<AuthData>([^<]+)</.exec(s.packed.initUpload)![1]!;
      const d = createDecipheriv("aes-256-cbc", key, s.packed.secret.iv);
      expect(Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8")).toBe(s.authXml!);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("no PIT sum: the package has no AuthData and the report says which year to fetch", () => {
    const s = simulateYearJpk(r, 2027, "JPK_PKPIR_2027.xml", { "2025": "" }, { keyPem: pub, today: "2028-03-01" });
    expect(s.ok).toBe(false);
    expect(s.report[0]).toBe(`MISSING the PIT przychód for 2026, the gate's proof of who you are: run "ksiegowosc pit-income 2026"`);
    expect(s.authXml).toBeUndefined();
    expect(s.packed.initUpload).not.toContain("<AuthData>");
    expect(simulateYearJpk(r, 2027, "JPK_PKPIR_2027.xml", {}, { keyPem: pub, today: "2028-03-01" }).ok).toBe(false);
  });

  test("a part that does not open to the file, or an InitUpload that does not name it, is a DIFF", () => {
    const k = new Uint8Array(32).fill(1), iv = new Uint8Array(16).fill(2);
    const bad = { ...r, xml: r.xml }, s = simulateYearJpk(bad, 2026, "JPK_PKPIR_2026.xml", pit, { keyPem: pub, today: "2027-01-05", key: k, iv, at: new Date(2027, 0, 5) });
    expect(openPart(s.packed).xml).toBe(r.xml);
    const other = { ...s.packed, part: { ...s.packed.part, bytes: simulateYearJpk({ ...r, xml: r.xml.replace("zażółć", "x") }, 2026, "JPK_PKPIR_2026.xml", pit, { keyPem: pub, today: "2027-01-05", key: k, iv }).packed.part.bytes } };
    expect(openPart(other).xml).not.toBe(r.xml);
    const notZip = { ...s.packed, part: { ...s.packed.part, bytes: (() => { const c = createCipheriv("aes-256-cbc", k, iv); return Buffer.concat([c.update(Buffer.from("not a zip at all")), c.final()]); })() } };
    expect(() => openPart(notZip)).toThrow(/not a ZIP/);
  });
});

describe("monthDiffs", () => {
  test("names each month and sum that differs; JPK_EWP checks income only", () => {
    const off = { ...r, provider: { ...r.provider!, byMonth: months((i) => (i === 1 ? [90_000, 0] : i === 2 ? [0, 2_500] : [0, 0])) } };
    expect(monthDiffs(off)).toEqual(["DIFF 2026-02 income: file 1000.00, provider 900.00", "DIFF 2026-03 costs: file 20.00, provider 25.00"]);
    expect(monthDiffs({ ...off, kind: "JPK_EWP" })).toEqual(["DIFF 2026-02 income: file 1000.00, provider 900.00"]);
    const { provider: _, ...none } = r;
    expect(monthDiffs(none)).toEqual(["MISSING the provider's KPiR sums for the year (books.json): no month-by-month check"]);
  });

  test("a year income apart from the provider's fails the simulation", () => {
    const s = simulateYearJpk({ ...r, provider: { ...r.provider!, income: 1 } }, 2026, "JPK_PKPIR_2026.xml", pit, { keyPem: pub, today: "2027-01-05" });
    expect(s.ok).toBe(false);
    expect(s.report.at(-1)).toBe("DIFF year income: file 1000.00, provider 0.01");
    const { provider: _, ...none } = r;
    expect(simulateYearJpk(none, 2026, "JPK_PKPIR_2026.xml", pit, { keyPem: pub, today: "2027-01-05" }).ok).toBe(false);
  });
});
