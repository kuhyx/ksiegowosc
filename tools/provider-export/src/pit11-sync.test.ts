import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findPit11s, syncPit11 } from "./pit11-sync";
import { defaultDirs, run } from "./pit11-cli";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Made-up PIT-11 (29) XML: boxes 58 (przychód) and 61 (zaliczka) of the umowa zlecenie row.
const xml = (pay: string, o: { cel?: string; nip?: string; pesel?: string; rok?: number } = {}) =>
  `<D><KodFormularza kodSystemowy="PIT-11 (29)"/><CelZlozenia>${o.cel ?? "1"}</CelZlozenia><Rok>${o.rok ?? 2026}</Rok>
<Podmiot1><NIP>${o.nip ?? "5250000000"}</NIP><PelnaNazwa>Firma X</PelnaNazwa></Podmiot1><Podmiot2><PESEL>${o.pesel ?? "90010100000"}</PESEL></Podmiot2>
<P_58>${pay}</P_58><P_61>10.00</P_61></D>`;

function place() {
  const home = mkdtempSync(join(tmpdir(), "pit11-")), down = join(home, "Downloads"), phone = join(home, "phone");
  mkdirSync(down);
  const settings = join(home, "tax.json"), texts: Record<string, string> = {};
  const put = (dir: string, name: string, body: string, age = 0) => {
    const f = join(dir, name);
    writeFileSync(f, body);
    const t = Date.now() / 1000 - age;
    utimesSync(f, t, t);
    return f;
  };
  return { home, down, phone, settings, put, texts, d: { dirs: [down, phone], settings, pdfToText: (f: string) => {
    if (f.endsWith("broken-pit11.pdf")) throw new Error("pdftotext failed");
    return texts[f] ?? "";
  } },
    jobs: () => JSON.parse(readFileSync(settings, "utf8")).jobs };
}

test("findPit11s: per year and payer, a korekta wins, then the newest; junk, other people and old files skipped", () => {
  const p = place();
  writeFileSync(p.settings, JSON.stringify({ pesel: "90010100000" }));
  p.put(p.down, "a.xml", xml("100.00"), 60);
  p.put(p.down, "b.xml", xml("200.00"), 30);
  p.put(p.down, "fix.xml", xml("150.00", { cel: "2" }), 90);
  p.put(p.down, "older-fix.xml", xml("140.00", { cel: "2" }), 120);
  p.put(p.down, "other.xml", xml("999.00", { pesel: "80010100000" }));
  p.put(p.down, "y.xml", xml("5.00", { nip: "1111111111" }), 30);
  p.put(p.down, "junk.xml", "<html");
  p.put(p.down, "faktura.pdf", "%PDF");
  p.put(p.down, "broken-pit11.pdf", "%PDF");
  p.texts[p.put(p.down, "PIT-11 2025.pdf", "%PDF")] = "PIT-11 (29) INFORMACJA O PRZYCHODACH\n 4. Rok 2025\n";
  const found = findPit11s(p.d).map((x) => [x.p.year, x.p.nip, x.p.pay, x.p.korekta]).sort();
  expect(found).toEqual([[2025, "", "0.00", false], [2026, "1111111111", "5.00", false], [2026, "5250000000", "150.00", true]]);
  expect(findPit11s(p.d, Date.now() + 1000)).toEqual([]);
  writeFileSync(p.settings, "not json");
  expect(findPit11s(p.d).length).toBe(3); // tax.json unreadable: no PESEL to sort by, read on
});

test("syncPit11 saves each new one into tax.json (600) once; the same again changes nothing", () => {
  const p = place();
  const f = p.put(p.down, "pit11.xml", xml("100.00"));
  expect(syncPit11(p.d).map((x) => x.file)).toEqual([f]);
  expect(p.jobs()[2026][0]).toMatchObject({ payer: "Firma X", pay: "100.00", advance: "10.00", file: f });
  expect(statSync(p.settings).mode & 0o777).toBe(0o600);
  expect(syncPit11(p.d)).toEqual([]);
});

test("defaultDirs: Downloads and the phone's folder", () => {
  expect(defaultDirs("/h")).toEqual(["/h/Downloads", "/h/.local/share/ksiegowosc/documents/z-telefonu"]);
});

test("pit11: one already there is saved at once; else e-US opens and the download is waited for", async () => {
  const p = place(), out: string[] = [], opened: string[] = [];
  p.put(p.down, "pit11.xml", xml("100.00", { rok: 2026 }));
  p.put(p.down, "y.xml", xml("1.00", { nip: "1111111111" }).replace("<P_58>1.00</P_58>", "<P_58>1.00</P_58><P_62>500.00</P_62>"));
  const base = { ...p.d, log: (s: string) => void out.push(s), open: (u: string) => void opened.push(u) };
  expect(await run(base)).toBe(0);
  expect(out.join("\n")).toContain("saved the PIT-11 2026 of Firma X: przychód 100.00, koszty 0.00, ZUS 0.00, zaliczka 10.00 zł");
  expect(out.join("\n")).toContain("it also shows 500.00 zł tax-free");
  out.length = 0;
  let t = Date.now(), ticks = 0;
  const later = await run({ ...base, now: () => t, sleep: async () => {
    t += 3_000;
    if (++ticks === 2) p.put(p.down, "fix.xml", xml("120.00", { cel: "2" }));
  } });
  expect([later, opened]).toEqual([0, ["https://www.podatki.gov.pl/e-urzad-skarbowy/"]]);
  expect(out.at(-1)).toContain("saved the PIT-11 2026 (korekta) of Firma X: przychód 120.00");
  out.length = 0;
  expect(await run({ ...base, now: () => t, sleep: async () => void (t += 600_000) })).toBe(1);
  expect(out.at(-1)).toBe("Nothing read in 30 minutes. The app reads the file by itself whenever it lands there.");
});
