import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planLines, planNotes, saveLines } from "./plan-notes";
import type { PlanStep } from "./plan-route";

const st = (title: string, o: Partial<PlanStep> = {}): PlanStep => ({ title, state: "todo", lines: [], group: "Teraz", when: "teraz", ...o });
const today = "2027-01-04" as const;

test("planLines: each timeline step from its first day till done, marked by its due day", () => {
  const lines = planLines([
    st("Odejście bez dni", { when: undefined }), // the leave list: its dated steps come again below
    st("Konto firmowe w mBanku", { from: "2027-01-01", when: "od 1.01" }),
    st("Jutro", { due: "2027-01-05", when: "do 5.01" }),
    st("Dziś", { due: today, when: "do 4.01" }),
    st("Po terminie", { from: "2026-12-01", due: "2027-01-02", when: "do 2.01" }),
    st("Za tydzień", { due: "2027-01-11", when: "do 11.01" }),
    st("Teraz bez dni"),
    st("Jeszcze nie", { from: "2027-02-15", when: "od 15.02" }),
    st("Zrobione", { state: "done" }),
    st("Spis z natury na 31 grudnia 2026", { from: "2026-12-31", due: "2027-01-05", when: "31.12–5.01" }),
    st("Forma opodatkowania w 2027: ryczałt", { from: "2027-01-01", when: "1.01–22.02" }),
  ], today);
  expect(lines).toEqual([
    "2027-01-01 Konto firmowe w mBanku (od 1.01): aplikacja > Kontrola",
    "TOMORROW 2027-01-05 Jutro (do 5.01): aplikacja > Kontrola",
    "TODAY 2027-01-04 Dziś (do 4.01): aplikacja > Kontrola",
    "LATE 2027-01-02 Po terminie (do 2.01): aplikacja > Kontrola",
    "2027-01-11 Za tydzień (do 11.01): aplikacja > Kontrola",
    "2027-01-04 Teraz bez dni (teraz): aplikacja > Kontrola",
  ]);
});

test("saveLines: the note file while there is something, gone when not", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "plan-notes-")), "plan");
  expect(saveLines(dir, ["a", "b"])).toBe("a\nb");
  expect(readFileSync(join(dir, "note.txt"), "utf8")).toBe("a\nb\n");
  expect(saveLines(dir, [])).toBe("plan: nothing to remind of");
  expect(existsSync(join(dir, "note.txt"))).toBe(false);
  expect(saveLines(dir, [])).toBe("plan: nothing to remind of");
});

test("planNotes: the plan of an app built here, with no books yet: nothing", async () => {
  const home = mkdtempSync(join(tmpdir(), "plan-home-"));
  expect(await planNotes(home)).toBe("plan: nothing to remind of");
});
