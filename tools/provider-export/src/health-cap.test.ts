import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { capFromText, capNote, findCapNotice, yearsToCheck, type Get } from "./health-cap";

// The notice as published (a public act): data/ is private, so a fresh clone has none.
const MP_2026_1163 = readFileSync(join(import.meta.dir, "MP_2026_1163.txt"), "utf8");
const TITLE_2027 = "Obwieszczenie Ministra Finansów i Gospodarki z dnia 16 listopada 2026 r. w sprawie wysokości kwoty składki na ubezpieczenie zdrowotne zaliczanej do kosztów uzyskania przychodów lub odliczanej od dochodu, w roku 2027";
const res = (status: number, body: string) => ({ status, text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer });

test("capFromText reads the real M.P. 2026 poz. 1163: 2027, 15 100 zł", () => {
  expect(capFromText(MP_2026_1163)).toEqual({ year: 2027, amount: gr(1_510_000) });
  expect(capFromText("w roku 2028 nie może\n przekroczyć 16 250,50 zł.")).toEqual({ year: 2028, amount: gr(1_625_050) });
  expect(capFromText("no such line")).toBeUndefined();
});

test("findCapNotice: search, then the PDF; only api.sejm.gov.pl; a firewall page is an error", async () => {
  const urls: string[] = [];
  const f: Get = async (u) => {
    urls.push(u);
    if (u.includes("/search?")) return res(200, JSON.stringify({ items: [{ ELI: "MP/2025/1", title: "w roku 2026" }, { ELI: "MP/2026/1163", title: TITLE_2027, displayAddress: "M.P. 2026 poz. 1163" }] }));
    return res(200, "%PDF");
  };
  expect(await findCapNotice(2027, f, () => MP_2026_1163)).toEqual({ year: 2027, eli: "MP/2026/1163", cite: "M.P. 2026 poz. 1163", amount: gr(1_510_000) });
  expect(urls.every((u) => u.startsWith("https://api.sejm.gov.pl/eli/acts/"))).toBe(true);
  expect(urls[1]).toBe("https://api.sejm.gov.pl/eli/acts/MP/2026/1163/text.pdf");
  expect(await findCapNotice(2028, f, () => "")).toBeUndefined();
  await expect(findCapNotice(2027, f, () => "w roku 2026 nie może przekroczyć 14 100 zł")).rejects.toThrow("no \"w roku 2027");
  await expect(findCapNotice(2027, async () => res(200, "<html>Request Rejected</html>"), () => "")).rejects.toThrow("firewall");
  await expect(findCapNotice(2027, async () => res(503, ""), () => "")).rejects.toThrow("HTTP 503");
});

test("yearsToCheck: a missing cap of this year now, of next year from 1 October", () => {
  const t = { 2026: gr(1_410_000), 2027: gr(1_510_000) };
  expect(yearsToCheck("2027-09-30", t)).toEqual([]);
  expect(yearsToCheck("2027-10-01", t)).toEqual([2028]);
  expect(yearsToCheck("2028-01-02", t)).toEqual([2028]);
  expect(yearsToCheck("2028-11-15", t)).toEqual([2028, 2029]);
});

test("capNote: new, different, missing in its own year, or nothing", () => {
  const t = { 2027: gr(1_510_000) };
  const n = { year: 2028, eli: "MP/2027/900", cite: "M.P. 2027 poz. 900", amount: gr(1_625_000) };
  expect(capNote(2028, n, "2027-11-20", t)).toBe("NEW health cap 2028 on 19%: 16250.00 zł (M.P. 2027 poz. 900). Add 2028: gr(1625000) to HEALTH_CAP_19 in packages/domain/src/forms.ts");
  expect(capNote(2027, { ...n, year: 2027 }, "2027-11-20", t)).toMatch(/^WARN health cap 2027: M.P. 2027 poz. 900 says 16250.00 zł, the tool has 15100.00 zł/);
  expect(capNote(2027, { ...n, year: 2027, amount: gr(1_510_000) }, "2027-11-20", t)).toBe("");
  expect(capNote(2028, undefined, "2027-11-20", t)).toBe("");
  expect(capNote(2028, undefined, "2028-01-05", t)).toBe("WARN health cap 2028: not found on api.sejm.gov.pl yet; the tool uses 2027's 15100.00 zł");
});
