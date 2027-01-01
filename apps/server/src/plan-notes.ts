// The daily note (tools/provider-export/src/remind.ts) for the steps of Kontrola's timeline: a step that can be done, on
// the day the Tasks app has it for (tasks-today.ts), and each day from its due day on, marked TOMORROW / TODAY / LATE. The systemd job runs this just before
// `remind` (TIMER_UNITS): it asks GET /api/plan of an app built here, in this process and never served (so no session
// is needed and no one else can reach it), and leaves the lines in ~/.local/share/ksiegowosc/plan/note.txt, which
// remind's toolNotes adds to the note for the PC and the phone; with nothing to do the file goes. The steps remind.ts
// has its own note for (it knows more: the spis signed but not sent, the PIT-36 ready) are left to it.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type IsoDate, addDays } from "@ksiegowosc/domain";
import { type Today, named, tasksToday } from "../../../tools/provider-export/src/tasks-today";
import { readAccountant } from "./accountant";
import { type Data, createApp } from "./app";
import { type JpkMailDeps, jpkMailNow, jpkUpo } from "./jpk-mail";
import { jpkOpen } from "./jpk-watch";
import { serverParts } from "./main";
import type { PlanStep } from "./plan-route";

/** Steps remind.ts reminds of by itself (remanentNote, ryczaltNote, pit11Note, pit36Note). */
export const OWN_NOTES = [/^Spis/, /^Forma w /, /^PIT-11 /, /^PIT-36 za /];

const markDay = (d: string | undefined, today: IsoDate) =>
  (!d ? "" : d < today ? "LATE " : d === today ? "TODAY " : d === addDays(today, 1) ? "TOMORROW " : "");

/** A line for each timeline step to do whose first day has come and that `tasks` has for today, or that is due. */
export function planLines(steps: PlanStep[], today: IsoDate, tasks?: Today): string[] {
  return steps
    .filter((s) => s.when && s.state === "todo" && (s.from ?? today) <= today && !OWN_NOTES.some((r) => r.test(s.title)))
    .map((s) => ({ key: `step ${s.title}`, line: `${markDay(s.due, today)}${s.due ?? s.from ?? today} ${s.title} (${s.when}): aplikacja > Kontrola` }))
    .filter(({ key, line }) => named(line, key, tasks)).map(({ line }) => line);
}

/** The month's JPK: looks in Gmail now, so the note says when the office's file is here, when a UPO waits to go back,
 *  and, from the day before the last one, that the file is still not here. Nothing once you have answered. */
export async function jpkLines(d: Data, today: IsoDate, x: { config: string; documents: string; downloads?: string }, jpk: JpkMailDeps, text?: (pdf: string) => string, tasks?: Today): Promise<string[]> {
  const office = readAccountant(x.config).email ?? null, out: string[] = [];
  if (!office) return out;
  for (const r of jpkOpen(d, today)) {
    await jpkMailNow(jpk, office, r.period!).asked;
    const { mail } = jpkMailNow(jpk, office, r.period!);
    if (mail?.answered) continue;
    const say = jpkUpo(x, r.period!, text) ? "UPO jest, odeślij je do biura gotowym e-mailem"
      : mail ? `plik ${mail.own ? "" : "z biura "}jest, wyślij go` : r.date <= addDays(today, 1) ? "plik z biura jeszcze nie przyszedł, aplikacja pobierze go sama" : "";
    const line = `${markDay(r.date, today)}${r.date} JPK ${r.period}: ${say}: aplikacja > Terminy`;
    if (say && named(line, `due ${r.kind} ${r.period}`, tasks)) out.push(line);
  }
  return out;
}

/** Writes the lines to `dir`/note.txt, or removes it when there are none; says what it did. */
export function saveLines(dir: string, lines: string[]): string {
  const f = join(dir, "note.txt");
  if (!lines.length) {
    if (existsSync(f)) rmSync(f);
    return "plan: nothing to remind of";
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(f, `${lines.join("\n")}\n`);
  return lines.join("\n");
}

/** No session: this app is only asked from here. */
const inside = { assetLinks() {}, guard: async (_c: unknown, next: () => Promise<void>) => next(), routes() {} };

/** Asks the plan of the real books and keeps its lines for the note. */
export async function planNotes(home = homedir(), tasks: Today | undefined = tasksToday(home)): Promise<string> {
  const { src, opts } = serverParts({ home });
  // No page, and nothing done ahead (the guides' photos, the PDFs' first pages): it asks one list and ends.
  const app = createApp(src, inside as never, { ...opts, web: undefined, guides: opts.guides && { ...opts.guides, warm: undefined },
    files: opts.files && { ...opts.files, warm: false } });
  const r = await app.request("/api/plan");
  if (!r.ok) throw new Error(`GET /api/plan: ${r.status}`);
  const plan = (await r.json()) as { steps: PlanStep[] };
  const d = await src.load().catch(() => null); // no books yet
  const jpk = d ? await jpkLines(d, src.today(), opts.yearEnd!, { ...opts.jpkMail!, came: undefined }, undefined, tasks) : [];
  return saveLines(join(home, ".local/share/ksiegowosc/plan"), [...jpk, ...planLines(plan.steps, src.today(), tasks)]);
}

if (import.meta.main) console.log(await planNotes());
