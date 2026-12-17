// The daily note (tools/provider-export/src/remind.ts) for every step of Kontrola's timeline: from the day a step can be
// done till it is done, one line a day, TOMORROW / TODAY / LATE by its due day. The systemd job runs this just before
// `remind` (TIMER_UNITS): it asks GET /api/plan of an app built here, in this process and never served (so no session
// is needed and no one else can reach it), and leaves the lines in ~/.local/share/ksiegowosc/plan/note.txt, which
// remind's toolNotes adds to the note for the PC and the phone; with nothing to do the file goes. The steps remind.ts
// has its own note for (it knows more: the spis signed but not sent, the PIT-36 ready) are left to it.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type IsoDate, addDays } from "@ksiegowosc/domain";
import { createApp } from "./app";
import { serverParts } from "./main";
import type { PlanStep } from "./plan-route";

/** Steps remind.ts reminds of by itself (remanentNote, ryczaltNote, pit11Note, pit36Note). */
export const OWN_NOTES = [/^Spis z natury/, /^Forma opodatkowania/, /^PIT-11 /, /^PIT-36 za /];

/** A line for each timeline step to do whose first day has come. */
export function planLines(steps: PlanStep[], today: IsoDate): string[] {
  const tomorrow = addDays(today, 1);
  const mark = (d?: string) => (!d ? "" : d < today ? "LATE " : d === today ? "TODAY " : d === tomorrow ? "TOMORROW " : "");
  return steps
    .filter((s) => s.when && s.state === "todo" && (s.from ?? today) <= today && !OWN_NOTES.some((r) => r.test(s.title)))
    .map((s) => `${mark(s.due)}${s.due ?? s.from ?? today} ${s.title} (${s.when}): aplikacja > Kontrola`);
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
export async function planNotes(home = homedir()): Promise<string> {
  const { src, opts } = serverParts({ home });
  // No page, and nothing done ahead (the guides' photos, the PDFs' first pages): it asks one list and ends.
  const app = createApp(src, inside as never, { ...opts, web: undefined, guides: opts.guides && { ...opts.guides, warm: undefined },
    files: opts.files && { ...opts.files, warm: false } });
  const r = await app.request("/api/plan");
  if (!r.ok) throw new Error(`GET /api/plan: ${r.status}`);
  const plan = (await r.json()) as { steps: PlanStep[] };
  return saveLines(join(home, ".local/share/ksiegowosc/plan"), planLines(plan.steps, src.today()));
}

if (import.meta.main) console.log(await planNotes());
