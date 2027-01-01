import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { askAgain } from "./jpk-mail";
import { jpkLines, planLines, planNotes, saveLines } from "./plan-notes";
import type { PlanStep } from "./plan-route";

const st = (title: string, o: Partial<PlanStep> = {}): PlanStep => ({ title, state: "todo", lines: [], group: "Teraz", when: "teraz", ...o });
const today = "2027-01-04" as const;

test("planLines: each timeline step from its first day till done, marked by its due day", () => {
  const lines = planLines([
    st("Odejście bez dni", { when: undefined }), // the leave list: its dated steps come again below
    st("Konto firmowe w banku", { from: "2027-01-01", when: "od 1.01" }),
    st("Jutro", { due: "2027-01-05", when: "do 5.01" }),
    st("Dziś", { due: today, when: "do 4.01" }),
    st("Po terminie", { from: "2026-12-01", due: "2027-01-02", when: "do 2.01" }),
    st("Za tydzień", { due: "2027-01-11", when: "do 11.01" }),
    st("Teraz bez dni"),
    st("Jeszcze nie", { from: "2027-02-15", when: "od 15.02" }),
    st("Zrobione", { state: "done" }),
    st("Spis z natury na 31 grudnia 2026", { from: "2026-12-31", due: "2027-01-05", when: "31.12–5.01" }),
    st("Forma w 2027", { from: "2027-01-01", when: "1.01–22.02" }),
  ], today);
  expect(lines).toEqual([
    "2027-01-01 Konto firmowe w banku (od 1.01): aplikacja > Kontrola",
    "TOMORROW 2027-01-05 Jutro (do 5.01): aplikacja > Kontrola",
    "TODAY 2027-01-04 Dziś (do 4.01): aplikacja > Kontrola",
    "LATE 2027-01-02 Po terminie (do 2.01): aplikacja > Kontrola",
    "2027-01-11 Za tydzień (do 11.01): aplikacja > Kontrola",
    "2027-01-04 Teraz bez dni (teraz): aplikacja > Kontrola",
  ]);
});

test("planLines: only what the Tasks app has for today, and what is due today or late", () => {
  const steps = [st("Konto"), st("Forma", { due: "2027-02-22" }), st("Jutro", { due: "2027-01-05" }), st("Dziś", { due: today }), st("Po", { due: "2027-01-02" })];
  const lines = (tasks: string[]) => planLines(steps, today, (k) => tasks.includes(k as string)).map((l) => l.split(" (")[0]);
  expect(lines(["step Forma"])).toEqual(["2027-02-22 Forma", "TODAY 2027-01-04 Dziś", "LATE 2027-01-02 Po"]);
  expect(lines([])).toEqual(["TODAY 2027-01-04 Dziś", "LATE 2027-01-02 Po"]);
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

test("jpkLines: the office's file came, none the day before the last one, the UPO to send back, nothing once answered", async () => {
  const h = mkdtempSync(join(tmpdir(), "plan-jpk-")), documents = join(h, "documents"), x = { config: h, documents };
  mkdirSync(documents);
  const sale = { number: "1", issueDate: "2026-11-28", workEnd: "2026-11-28", kind: "np-28b", net: gr(1_000_000), buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" } };
  const d = (saf: object[] = []) => ({ snapshot: "s", settings: { taxOffice: "0202", firmStart: "2026-11-02", sickness: false, cut: {}, pit11From: {}, jobs: {} }, books: { sales: [sale], buys: [] }, account: {}, inf: { saf, pit: [], zus: [] } }) as any;
  let inbox = "", sent = "";
  const jpk = { file: join(h, "jpk-mail.json"), documents, gmail: async (a: string[]) => {
    if (a[0] === "save") writeFileSync(join(a[2]!, "jpk_v7m_2026-11-01_1.xml"), "x");
    return a[0] === "save" ? "" : a[1]!.startsWith("in:sent") ? sent : inbox;
  } };
  const hit = (id: string, day: string) => `${id}  ${day}\n  from x\n  JPK 1126  (thread ${id})\n`;
  const at = (day: string, text?: (f: string) => string, data = d(), tasks?: (k: string | RegExp) => boolean) => { askAgain(); return jpkLines(data, day as any, x, jpk, text, tasks); };
  expect(await at("2026-12-22")).toEqual([]); // no address of the office: nobody to look for
  writeFileSync(join(h, "accountant.json"), JSON.stringify({ email: "ksiegowa@example.com" }));
  expect(await at("2026-12-10")).toEqual([]);
  expect(await at("2026-12-22")).toEqual([]); // the office sends it unasked: nothing for you to do
  expect(await at("2026-12-27")).toEqual(["TOMORROW 2026-12-28 JPK 2026-11: plik z biura jeszcze nie przyszedł, aplikacja pobierze go sama: aplikacja > Terminy"]);
  // Your own file: it is here, whoever made it.
  const own = join(documents, "jpk_v7m_2026-11-01_own.xml");
  writeFileSync(own, "x");
  expect(await at("2026-12-22")).toEqual(["2026-12-28 JPK 2026-11: plik jest, wyślij go: aplikacja > Terminy"]);
  unlinkSync(own);
  inbox = hit("7", "Mon, 21 Dec 2026 09:00:00 +0100");
  expect(await at("2026-12-27")).toEqual(["TOMORROW 2026-12-28 JPK 2026-11: plik z biura jest, wyślij go: aplikacja > Terminy"]);
  expect(await at("2026-12-27", undefined, d(), () => false)).toEqual([]); // the Tasks app has it for another day
  expect(await at("2026-12-27", undefined, d(), (k) => k === "due JPK_V7M 2026-11")).toHaveLength(1);
  expect(await at("2026-12-28", undefined, d(), () => false)).toHaveLength(1); // its last day
  writeFileSync(join(documents, "upo.pdf"), "x");
  const upo = () => `Identyfikator dokumentu ${"a1".repeat(16)}\nCzęść deklaracyjna: 11/2026`;
  expect((await at("2026-12-28", upo))[0]).toBe("TODAY 2026-12-28 JPK 2026-11: UPO jest, odeślij je do biura gotowym e-mailem: aplikacja > Terminy");
  sent = hit("9", "Mon, 28 Dec 2026 10:00:00 +0100");
  expect(await at("2026-12-28", upo)).toEqual([]);
});
