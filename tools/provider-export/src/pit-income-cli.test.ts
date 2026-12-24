// pit-income-cli: made-up returns (the ZUS test-set PESEL, made-up sums) in a temp Downloads; nothing opens, no network.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PitIncomeDeps, pdfToText, run, xdgOpen } from "./pit-income-cli";

const ME = "18111193241", SPOUSE = "02070803628";
const pit37 = (o: { cel?: string; rok?: number; own?: string; spouse?: boolean } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<Deklaracja><Naglowek><KodFormularza kodSystemowy="PIT-37 (31)" wersjaSchemy="1-0E">PIT-37</KodFormularza>
<CelZlozenia poz="P_7">${o.cel ?? "1"}</CelZlozenia><Rok>${o.rok ?? 2025}</Rok></Naglowek>
<Podmiot1><PESEL>${o.spouse ? SPOUSE : ME}</PESEL></Podmiot1><Podmiot2><PESEL>${o.spouse ? ME : SPOUSE}</PESEL></Podmiot2>
<PozycjeSzczegolowe><P_85>${o.spouse ? "1.00" : o.own ?? "100.00"}</P_85><P_122>${o.spouse ? o.own : "2.00"}</P_122></PozycjeSzczegolowe></Deklaracja>`;
const PDF_TEXT = [
  "PIT-37                Zeznanie o wysokości osiągniętego dochodu (poniesionej straty)",
  "                              za rok podatkowy          5. Rok",
  "                                                        2025",
  "6. RAZEM                  85.                     86.                    87.",
  "                          123 456,78              3 000,00               120 456,78",
  "PIT-37(31)   1/5",
].join("\n");

const tmp = mkdtempSync(join(tmpdir(), "pit-income-cli-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** A fresh Downloads and tax.json; no browser, no real wait. */
const deps = (o: Partial<PitIncomeDeps> = {}) => {
  const dir = join(tmp, String(++n)), out: string[] = [], opened: string[] = [];
  mkdirSync(join(dir, ".config"), { recursive: true });
  let clock = Date.now(); // a fake clock: each nap moves it on, so a wait never spins for real
  const d: Partial<PitIncomeDeps> = {
    downloads: join(dir, "Downloads"), settings: join(dir, ".config/tax.json"), today: "2027-03-01", log: (s) => out.push(s),
    open: (u) => opened.push(u), pdfToText: () => PDF_TEXT, now: () => clock, sleep: async (ms) => void (clock += ms), ...o,
  };
  return { d, out, opened, put: (f: string, s: string, t?: number) => {
    mkdirSync(d.downloads!, { recursive: true });
    writeFileSync(join(d.downloads!, f), s);
    if (t) utimesSync(join(d.downloads!, f), t / 1000, t / 1000);
  }, pit: () => JSON.parse(readFileSync(d.settings!, "utf8")).pitIncome };
};

test("a typed sum, or none, goes into tax.json (mode 600) for the year asked, else the one the gate needs", async () => {
  const t = deps();
  expect(await run(["2025", "12 345,67"], t.d)).toBe(0);
  expect(t.pit()).toEqual({ 2025: "12345.67" });
  expect(statSync(t.d.settings!).mode & 0o777).toBe(0o600);
  expect(t.out[0]).toBe(`saved "pitIncome": {"2025": "12345.67"} in ${t.d.settings} (typed)`);
  expect(await run(["none"], t.d)).toBe(0); // on 2027-03-01 a send signs with 2025's
  expect(t.pit()).toEqual({ 2025: "0.00" });
  expect(t.out[1]).toEndWith("(no PIT filed for that year)");
  expect(t.opened).toEqual([]);
});

test("from Downloads: a korekta first, then the newest; other years, other forms and junk are skipped", async () => {
  const t = deps();
  // tax.json missing: no PESEL to tell the spouse by
  const old = Date.now() - 60_000;
  t.put("first.xml", pit37({ own: "100.00" }), old);
  t.put("newer.xml", pit37({ own: "200.00" }));
  t.put("other-year.xml", pit37({ rok: 2024, own: "300.00" }));
  t.put("junk.xml", "<html/>");
  t.put("notes.txt", "PIT-37 (31)");
  expect(await run(["2025"], t.d)).toBe(0);
  expect(t.pit()).toEqual({ 2025: "200.00" });
  expect(t.out[0]).toEndWith(`(PIT-37 (31), box 85, ${join(t.d.downloads!, "newer.xml")})`);
  t.put("fix.xml", pit37({ cel: "2", own: "150.00" }), old);
  await run(["2025"], t.d);
  expect(t.out[1]).toContain("(PIT-37 (31) korekta, box 85, ");
});

test("as the spouse on a joint return: your own box, by the PESEL in tax.json (never shown)", async () => {
  const t = deps();
  writeFileSync(t.d.settings!, JSON.stringify({ firmStart: "2026-02-02", pesel: ME }));
  t.put("joint.XML", pit37({ spouse: true, own: "777.00" }));
  await run(["2025"], t.d);
  expect(t.pit()).toEqual({ 2025: "777.00" });
  expect(t.out[0]).toContain("box 122 (you as the spouse)");
  expect(t.out.join("\n")).not.toContain(ME);
  expect(JSON.parse(readFileSync(t.d.settings!, "utf8")).firmStart).toBe("2026-02-02");
});

test("a PDF is read through pdftotext; one of another year is skipped", async () => {
  const t = deps();
  t.put("pit.pdf", "%PDF");
  await run(["2025"], t.d);
  expect(t.pit()).toEqual({ 2025: "123456.78" });
  const u = deps({ pdfToText: () => PDF_TEXT.replace("2025", "2024") });
  u.put("pit.pdf", "%PDF");
  let calls = 0;
  expect(await run(["2025"], { ...u.d, now: () => (calls++ ? 31 * 60_000 : 0) })).toBe(1);
  expect(u.out.at(-1)).toStartWith("Nothing read in 30 minutes.");
});

test("none there: opens e-Urząd Skarbowy, then saves the file as it lands; gives up after 30 minutes", async () => {
  const t = deps();
  let slept = 0;
  t.d.sleep = async () => void (++slept === 2 && t.put("pit.xml", pit37({ own: "42.00" })));
  expect(await run(["2025"], t.d)).toBe(0);
  expect(t.opened).toEqual(["https://www.podatki.gov.pl/e-urzad-skarbowy/"]);
  expect(t.out[0]).toStartWith(`No PIT for 2025 in ${t.d.downloads}. Opening e-Urząd Skarbowy:`);
  expect([slept, t.pit()]).toEqual([2, { 2025: "42.00" }]);

  const g = deps();
  let clock = 1_000_000;
  const naps: number[] = [];
  expect(await run(["2025"], { ...g.d, now: () => clock, sleep: async (ms) => { naps.push(ms); clock += 10 * 60_000; } })).toBe(1);
  expect(naps).toEqual([3_000, 3_000, 3_000]);
  expect(g.out.at(-1)).toBe("Nothing read in 30 minutes. If the file is there, type the sum from the RAZEM row of your income\n"
    + "(PIT-37: box 85; PIT-36: box 135): ksiegowosc pit-income 2025 123456.78");
});

test("the helpers: xdg-open detached and quiet; pdftotext of a file that is no PDF gives no text", () => {
  const seen: unknown[] = [];
  let unref = false;
  xdgOpen("https://example.invalid/", (cmd, o) => (seen.push(cmd, o), { unref: () => void (unref = true) }));
  expect(seen).toEqual([["xdg-open", "https://example.invalid/"], { stdout: "ignore", stderr: "ignore" }]);
  expect(unref).toBe(true);
  const f = join(tmp, "not.pdf");
  writeFileSync(f, "not a pdf");
  expect(pdfToText(f)).toBe("");
});
