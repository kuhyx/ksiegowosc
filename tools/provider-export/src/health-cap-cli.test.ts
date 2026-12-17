// health-cap-cli: the note for `remind` and the look-up, with a fake api.sejm.gov.pl and a temp HOME (no network).
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Get } from "./health-cap";
import { pdfText, run } from "./health-cap-cli";

const home = mkdtempSync(join(tmpdir(), "hc-cli-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const DIR = join(home, ".local/share/ksiegowosc/health-cap");
const NOTE = join(DIR, "note.txt"), STATE = join(DIR, "state.json");
const TITLE = "Obwieszczenie Ministra Finansów i Gospodarki w sprawie wysokości kwoty składki na ubezpieczenie zdrowotne zaliczanej do kosztów uzyskania przychodów lub odliczanej od dochodu, w roku";
const res = (status: number, body: string) => ({ status, text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer });
/** A fake sejm API: a notice for each year in `caps` (zł), none for the rest. */
const sejm = (caps: Record<number, string>, urls: string[] = []): Get => async (u) => {
  urls.push(u);
  if (u.includes("/search?")) {
    return res(200, JSON.stringify({ items: Object.keys(caps).map((y) => ({ ELI: `MP/${Number(y) - 1}/9${y}`, title: `${TITLE} ${y}` })) }));
  }
  const y = Object.keys(caps).find((k) => u.includes(`/9${k}/`))!;
  return res(200, `w roku ${y} nie może przekroczyć ${caps[Number(y)]} zł`);
};
const asText = (pdf: Uint8Array) => new TextDecoder().decode(pdf);

test("pdfText runs pdftotext on a temp copy, and says so when it fails", () => {
  let seen: string[] = [];
  expect(pdfText(new Uint8Array([1]), (cmd) => ((seen = cmd), { exitCode: 0, stdout: "the text" }))).toBe("the text");
  expect(seen.slice(0, 2)).toEqual(["pdftotext", "-layout"]);
  expect(existsSync(seen[2]!)).toBe(false); // the temp copy is gone
  expect(() => pdfText(new Uint8Array([1]), () => ({ exitCode: 1, stdout: "" }))).toThrow(/pdftotext failed/);
});

test("quiet: nothing to look for clears the note; a clean check rests 3 days; news is written", async () => {
  const urls: string[] = [];
  expect(await run(["quiet"], { home, today: "2027-06-01", get: sejm({}, urls), pdfText: asText })).toBe(0);
  expect(urls).toEqual([]); // 2027 is in the table, 2028 not before October
  expect(await run(["quiet"], { home, today: "2027-10-05", get: sejm({}, urls), pdfText: asText })).toBe(0);
  expect(urls).toHaveLength(1);
  expect(existsSync(NOTE)).toBe(false);
  expect(JSON.parse(readFileSync(STATE, "utf8"))).toEqual({ checked: "2027-10-05" });
  await run(["quiet"], { home, today: "2027-10-07", get: sejm({}, urls), pdfText: asText });
  expect(urls).toHaveLength(1); // two days on: rests
  await run(["quiet"], { home, today: "2027-10-08", get: sejm({ 2028: "16 000" }, urls), pdfText: asText });
  expect(readFileSync(NOTE, "utf8")).toMatch(/^NEW health cap 2028 on 19%: 16000.00 zł/);
  await run(["quiet"], { home, today: "2027-12-01", get: sejm({}), pdfText: asText });
  expect(existsSync(NOTE)).toBe(false);
});

test("quiet: a refusal keeps the old note and tries again tomorrow; a missing cap in its own year warns", async () => {
  await run(["quiet"], { home, today: "2028-01-05", get: sejm({ 2028: "16 000" }), pdfText: asText });
  const before = readFileSync(STATE, "utf8");
  const down: Get = async () => res(503, "");
  await run(["quiet"], { home, today: "2028-01-09", get: down, pdfText: asText });
  expect(readFileSync(STATE, "utf8")).toBe(before);
  expect(readFileSync(NOTE, "utf8")).toContain("NEW health cap 2028");
  await run(["quiet"], { home, today: "2028-02-01", get: sejm({}), pdfText: asText });
  expect(readFileSync(NOTE, "utf8")).toMatch(/^WARN health cap 2028: not found/);
  expect(JSON.parse(readFileSync(STATE, "utf8"))).toEqual({ checked: "2028-02-01" });
});

test("the look-up prints the table and each year: same, new, not out, or can't check", async () => {
  const lines: string[] = [];
  const log = (s: string) => lines.push(s);
  await run([], { home, today: "2027-03-01", get: sejm({ 2027: "15 100" }), pdfText: asText, log });
  expect(lines[0]).toMatch(/^the tool's 19% health caps \(zł\): 2024: /);
  expect(lines[1]).toMatch(/^ok {3}health cap 2027: 15100.00 zł \(M\.P\. 2026 poz\. 92027\), the same in the tool\n {5}health cap 2028: not out yet/);
  lines.length = 0;
  await run([], { home, today: "2027-03-01", get: sejm({ 2027: "15 000" }), pdfText: asText, log });
  expect(lines[1]).toMatch(/^WARN health cap 2027: M\.P\. 2026 poz\. 92027 says/);
});

test("by default it asks api.sejm.gov.pl through fetch (stubbed here) and reads the PDF with pdftotext", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    asked.push(`${u} ${init.redirect}`);
    if (u.includes("/search?")) return new Response(JSON.stringify({ items: [{ ELI: "MP/2026/1", title: `${TITLE} 2027` }] }));
    return new Response("not a pdf");
  }) as never;
  const lines: string[] = [];
  try {
    await run([], { home, today: "2027-03-01", log: (s) => lines.push(s) });
  } finally {
    globalThis.fetch = real;
  }
  expect(asked.every((u) => u.startsWith("https://api.sejm.gov.pl/") && u.endsWith(" error"))).toBe(true);
  expect(lines[1]).toContain("WARN health cap 2027: can't check now (pdftotext failed");
});
