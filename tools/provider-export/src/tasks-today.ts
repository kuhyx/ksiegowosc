// What the owner's Tasks app (repo universal-todo-lock) has for today. Its plan gives a day about one task; the daily
// note named all that had opened, so it and the app told of different things to do (the owner, 2027-01-01). The note
// now names only the tasks of that plan. `todo_lock today` asks the phone for it, as the owner's bill reminder does.
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Whether today's plan has the task with this key (dueKey and stepKey in apps/app/lib/phone_calendar.dart). */
export type Today = (key: string | RegExp) => boolean;

type Run = (cmd: string[], cwd: string) => { exitCode: number | null; stdout: { toString(): string }; stderr: { toString(): string } };
const spawn: Run = (cmd, cwd) => Bun.spawnSync(cmd, { cwd, timeout: 300_000 });

/** Undefined on a PC without that repo (the note then names all); no key when the plan can't tell (`err` hears why). */
export function tasksToday(home: string, run: Run = spawn, err: (s: string) => void = console.error): Today | undefined {
  const cwd = join(home, "src/universal-todo-lock");
  if (!existsSync(cwd)) return undefined;
  try {
    const r = run(["/usr/bin/python3", "-m", "todo_lock", "today"], cwd);
    if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim());
    // An id is the app's name, a slash and the key.
    const keys = (JSON.parse(r.stdout.toString()) as { id: string }[]).map((t) => t.id.slice(t.id.indexOf("/") + 1));
    return (key) => keys.some((k) => (typeof key === "string" ? k === key : key.test(k)));
  } catch (e) {
    err(`tasks of today: ${(e as Error).message}`);
    return () => false;
  }
}

/** Whether the note has this line: its task is for today, or its day is today or past, whatever the plan says. */
export const named = (line: string, key: string | RegExp, today: Today | undefined) => !today || /^(TODAY|LATE) /.test(line) || today(key);
