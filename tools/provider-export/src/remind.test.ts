import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import type { DueRow } from "./due";
import { type SpisState, TIMER_UNITS, adeLetterNotes, isStale, pit11Note, pit36Note, remanentNote, remanentYear, ryczaltNote, reminders, signedRemanent, toolNotes, urgent } from "./remind";

const row = (date: string, extra: Partial<DueRow> = {}) =>
  ({ date, kind: "ZUS", period: "2026-11", amount: gr(43254), what: "x", check: "", ...extra }) as DueRow;

test("due within 5 days or late and not done; TODAY, TOMORROW and LATE are urgent", () => {
  const rows = [row("2026-12-05"), row("2026-12-07"), row("2026-12-08"), row("2026-12-12", { check: "DIFF" }), row("2026-12-13"),
    row("2026-12-01", { provider: { amount: gr(1), status: "paid", done: true } })];
  const lines = reminders(rows, "2026-12-07");
  expect(lines).toEqual(["LATE 2026-12-05 ZUS 2026-11 432.54 zł", "TODAY 2026-12-07 ZUS 2026-11 432.54 zł",
    "TOMORROW 2026-12-08 ZUS 2026-11 432.54 zł", "2026-12-12 ZUS 2026-11 432.54 zł (DIFF vs the provider)"]);
  expect(urgent(lines)).toBe(true);
  expect(urgent(reminders([row("2026-12-12")], "2026-12-07"))).toBe(false);
});

test("with the Tasks app: what it has for today, also over 5 days ahead, and what is due today or late", () => {
  const rows = [row("2026-12-05"), row("2026-12-07"), row("2026-12-08"), row("2026-12-20", { period: "2026-12" })];
  const lines = (...keys: string[]) => reminders(rows, "2026-12-07", 5, (k) => keys.includes(k as string)).map((l) => l.replace(/ ZUS.*/, ""));
  expect(lines()).toEqual(["LATE 2026-12-05", "TODAY 2026-12-07"]);
  expect(lines("due ZUS 2026-12")).toEqual(["LATE 2026-12-05", "TODAY 2026-12-07", "2026-12-20"]);
  expect(reminders([row("2026-12-09", { kind: "tax-form", period: undefined })], "2026-12-07", 5, (k) => k === "due tax-form 2026-12-09")).toHaveLength(1);
});

test("0 zł is never asked for: an advance of 0 has no line, a JPK of 0 has one with no sum", () => {
  const zero = (kind: string) => ({ ...row("2026-12-08"), kind, period: "2026-11", amount: 0 }) as unknown as DueRow;
  expect(reminders([zero("PIT-5"), zero("JPK_V7M")], "2026-12-07")).toEqual(["TOMORROW 2026-12-08 JPK_V7M 2026-11"]);
});

test("a fresh snapshot first when the newest is older than 20 hours", () => {
  const now = Date.parse("2026-12-08T08:00:00Z");
  expect(isStale([], now)).toBe(true);
  expect(isStale(["2026-12-07T19-00-00"], now)).toBe(false);
  expect(isStale(["2026-12-07T11-59-00", "2026-12-06T08-00-00"], now)).toBe(true);
});

test("timer runs daily and catches up", () => {
  expect(TIMER_UNITS["ksiegowosc-remind.timer"]()).toContain("Persistent=true");
  expect(TIMER_UNITS["ksiegowosc-remind.service"]("/r", "/b")).not.toContain("web");
  expect(TIMER_UNITS["ksiegowosc-remind.service"]("/r", "/b")).toContain("ExecStart=/b tools/provider-export/src/cli.ts remind");
});

test("toolNotes: each tool's note.txt, empty ones skipped; the timer checks the health cap first", () => {
  const root = mkdtempSync(`${tmpdir()}/notes-`);
  for (const [d, t] of [["bank", "bank link ends in 5 days\n"], ["health-cap", "NEW health cap 2028 on 19%: ...\n"], ["x", "  \n"]]) {
    mkdirSync(`${root}/${d}`);
    writeFileSync(`${root}/${d}/note.txt`, t!);
  }
  mkdirSync(`${root}/provider`);
  expect(toolNotes(root)).toEqual(["bank link ends in 5 days", "NEW health cap 2028 on 19%: ..."]);
  expect(toolNotes(`${root}/none`)).toEqual([]);
  expect(TIMER_UNITS["ksiegowosc-remind.service"]("/r", "/b")).toContain("ExecStartPre=-/b tools/provider-export/src/health-cap-cli.ts quiet");
  expect(TIMER_UNITS["ksiegowosc-remind.service"]("/r", "/b")).toContain("ExecStartPre=-/b tools/bank/src/allegro-hidden.ts\n");
  expect(TIMER_UNITS["ksiegowosc-remind.service"]("/r", "/b")).toContain("ExecStartPre=-/b apps/server/src/plan-notes.ts\nExecStart=");
});

test("remanentNote: 31 December to January, TODAY on the 5th, LATE after; none once sent, in ryczałt or other days", () => {
  const no = () => false, none = (): SpisState => "none", line = "2027-01-05 Spis z natury 2026 gotowy: podpisz w mObywatelu (Koniec roku > Spis)";
  expect(remanentNote("2026-12-30", none, no)).toBeNull();
  expect(remanentNote("2026-12-31", none, no)).toBe(line);
  expect(remanentNote("2027-01-02", none, no)).toBe(line);
  expect(remanentNote("2027-01-05", none, no)).toBe(`TODAY ${line}`);
  expect(remanentNote("2027-01-31", none, no)).toBe(`LATE ${line}`);
  expect(remanentNote("2027-02-01", none, no)).toBeNull();
  const seen: number[] = [];
  expect(remanentNote("2027-01-02", (y) => (seen.push(y), "sent"), no)).toBeNull();
  expect(seen).toEqual([2026]);
  expect(remanentNote("2027-01-06", () => "signed", no)).toBe("LATE 2027-01-05 Spis z natury 2026 podpisany, ale nie wysłany: Koniec roku > Spis > Wyślij");
  expect(remanentNote("2027-12-31", none, (y) => y === 2027)).toBeNull();
  expect([remanentYear("2026-12-31"), remanentYear("2027-01-31"), remanentYear("2027-02-01"), remanentYear("2026-12-30")]).toEqual([2026, 2026, 0, 0]);
  expect(signedRemanent(2026)).toBe("spis-z-natury-2026-12-31-podpisany.pdf");
});

test("ryczaltNote: 1 January to the deadline (20 February or the next working day) while the year is not on ryczałt", () => {
  const no = () => false, line = "2027-02-22 Forma w 2027: złóż zmianę na ryczałt w CEIDG z datą 01-01-2027 (Moja firma > Koniec roku > Forma opodatkowania > Krok po kroku)";
  expect(ryczaltNote("2026-12-31", no)).toBeNull();
  expect(ryczaltNote("2027-01-01", no)).toBe(line);
  expect(ryczaltNote("2027-02-21", no)).toBe(line);
  expect(ryczaltNote("2027-02-22", no)).toBe(`TODAY ${line}`);
  expect(ryczaltNote("2027-02-23", no)).toBeNull();
  expect(ryczaltNote("2027-01-10", (y) => y === 2027)).toBeNull();
  expect(ryczaltNote("2028-01-10", (y) => y >= 2027)).toBeNull();
  // Sent in CEIDG: quiet while it has 5 days from a work day to answer, and for good once the accountant knows.
  const sent = { filed: "2027-01-04" }, ask = "2027-02-22 Forma w 2027: CEIDG nie potwierdził wniosku z 2027-01-04. Sprawdź go na biznes.gov.pl (Moja firma)";
  expect(ryczaltNote("2027-01-10", no, sent)).toBeNull();
  expect(ryczaltNote("2027-01-11", no, sent)).toBe(ask);
  // Sent on a holiday before a weekend: the days start on Monday the 4th.
  expect(ryczaltNote("2027-01-10", no, { filed: "2027-01-01" })).toBeNull();
  expect(ryczaltNote("2027-01-11", no, { filed: "2027-01-01" })).toContain("wniosku z 2027-01-01");
  expect(ryczaltNote("2027-01-05", no, { ...sent, read: {} })).toBe(ask);
  expect(ryczaltNote("2027-01-20", no, { ...sent, told: "2027-01-05" })).toBeNull();
});

test("pit11Note: 15 February to 30 April while last year's other PIT-11 is not read; none with no other payer", () => {
  const s = { pit11From: { 2026: "Firma X" }, jobs: {} as Record<string, unknown[]> };
  const line = "2027-03-01 PIT-11 za 2026 od Firma X: pobierz go w aplikacji (Moja firma > Koniec roku > Pobierz z e-Urzędu)";
  expect(pit11Note("2027-02-14", s)).toBeNull();
  expect(pit11Note("2027-02-15", s)).toBe(line);
  expect(pit11Note("2027-04-30", s)).toBe(line);
  expect(pit11Note("2027-05-01", s)).toBeNull();
  expect(pit11Note("2027-02-20", {})).toBeNull();
  expect(pit11Note("2027-02-20", { ...s, jobs: { 2026: [{}] } })).toBeNull();
});

test("adeLetterNotes: a box letter over its last 14 days before the box deletes it; none with no cache", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ade-")), "ade-mail.json");
  expect(adeLetterNotes("2026-09-20", f)).toEqual([]);
  writeFileSync(f, JSON.stringify({ ade: "AE:PL-1", letters: [{ day: "2026-04-01", id: "P1" }, { day: "2026-01-01", id: "P2" }] }));
  const line = "2026-09-27 List w e-Doręczeniach (przyszedł 2026-04-01, AE:PL-1): jeśli go nie otworzyłeś, otwórz na edoreczenia.gov.pl "
    + "albo w mObywatelu, potem skrzynka go usuwa";
  expect(adeLetterNotes("2026-09-13", f)).toEqual([]);
  expect(adeLetterNotes("2026-09-14", f)).toEqual([line]);
  expect(adeLetterNotes("2026-09-26", f)).toEqual([`TOMORROW ${line}`]);
  expect(adeLetterNotes("2026-09-27", f)).toEqual([`TODAY ${line}`]);
  expect(adeLetterNotes("2026-09-28", f)).toEqual([]);
  const box = (ade: string) => writeFileSync(join(f, "..", "ade-box.json"), JSON.stringify({ ade, letters: [{ id: "P1", received: "2026-04-02" }, { id: "P2" }] }));
  box("AE:PL-2");
  expect(adeLetterNotes("2026-09-14", f)).toEqual([line]);
  box("AE:PL-1");
  expect(adeLetterNotes("2026-09-14", f)).toEqual([]);
  writeFileSync(f, "{}");
  expect(adeLetterNotes("2026-09-20", f)).toEqual([]);
});

test("pit36Note: 15 February to 30 April once last year's PIT-36 is ready and not said sent", () => {
  const ready = (y: number) => y === 2026;
  const line = "2027-04-30 PIT-36 za 2026 gotowy: wyślij go w Twoim e-PIT (Moja firma > Koniec roku > PIT-36 za 2026 > Krok po kroku)";
  expect(pit36Note("2027-02-14", ready, {})).toBeNull();
  expect(pit36Note("2027-02-15", ready, {})).toBe(line);
  expect(pit36Note("2027-04-30", ready, {})).toBe(line);
  expect(pit36Note("2027-05-01", ready, {})).toBeNull();
  expect(pit36Note("2027-03-01", ready, { 2026: "2027-02-20" })).toBeNull();
  expect(pit36Note("2028-03-01", ready, {})).toBeNull();
});
