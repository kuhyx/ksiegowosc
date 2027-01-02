import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { named, tasksToday } from "./tasks-today";

const home = (tasks = true) => {
  const h = mkdtempSync(join(tmpdir(), "tasks-"));
  if (tasks) mkdirSync(join(h, "src/universal-todo-lock"), { recursive: true });
  return h;
};
const says = (stdout: string, exitCode = 0) => () => ({ exitCode, stdout, stderr: "the phone is silent" });
const rows = JSON.stringify([
  { id: "com.example.app/step Forma w 2027", title: "Forma w 2027", deadline: "2027-02-22" },
  { id: "com.example.app/due ZUS 2026-12", title: "ZUS", deadline: null },
]);

test("tasksToday: the keys that the plan has for today", () => {
  const asked: unknown[] = [], h = home();
  const today = tasksToday(h, (...a) => (asked.push(a), says(rows)()))!;
  expect(asked).toEqual([[["/usr/bin/python3", "-m", "todo_lock", "today"], join(h, "src/universal-todo-lock")]]);
  expect(today("step Forma w 2027")).toBe(true);
  expect(today(/^step Forma w /)).toBe(true);
  expect(today("due ZUS 2026-12")).toBe(true);
  expect(today("step Konto")).toBe(false);
  expect(today("step Forma w 202")).toBe(false);
});

test("tasksToday: nothing when the plan can't tell, no answer when there is no such app", () => {
  const log: string[] = [], err = (s: string) => void log.push(s);
  expect(tasksToday(home(), says(rows, 1), err)!("step Forma w 2027")).toBe(false);
  expect(tasksToday(home(), says("no json"), err)!("step Forma w 2027")).toBe(false);
  expect(tasksToday(home(), () => { throw new Error("no python"); }, err)!("step Forma w 2027")).toBe(false);
  expect(log).toEqual(["tasks of today: the phone is silent", expect.stringContaining("tasks of today: "), "tasks of today: no python"]);
  expect(tasksToday(home(false), () => { throw new Error("never asked"); })).toBeUndefined();
});

test("tasksToday: by itself it runs the program in the folder of the Tasks app", () => {
  const h = home(), log: string[] = [], dir = join(h, "src/universal-todo-lock/todo_lock");
  // Written before any call: without it python may find the real app on this PC, which asks the phone.
  mkdirSync(dir), writeFileSync(join(dir, "__init__.py"), "");
  writeFileSync(join(dir, "__main__.py"), `import sys\nprint('${rows}' if sys.argv[1:] == ["today"] else "")`);
  expect(tasksToday(h)!("due ZUS 2026-12")).toBe(true);
  writeFileSync(join(dir, "__main__.py"), 'raise SystemExit("the phone is silent")');
  expect(tasksToday(h, undefined, (s) => void log.push(s))!("due ZUS 2026-12")).toBe(false);
  expect(log).toEqual(["tasks of today: the phone is silent"]);
});

test("named: a line of today's tasks, and one due today or late in any case", () => {
  const none = () => false;
  expect(named("2027-01-08 Konto", "step Konto", none)).toBe(false);
  expect(named("TOMORROW 2027-01-08 Konto", "step Konto", none)).toBe(false);
  expect(named("TODAY 2027-01-08 Konto", "step Konto", none)).toBe(true);
  expect(named("LATE 2027-01-08 Konto", "step Konto", none)).toBe(true);
  expect(named("2027-01-08 Konto", "step Konto", undefined)).toBe(true);
  expect(named("2027-01-08 Konto", "step Konto", (k) => k === "step Konto")).toBe(true);
});
