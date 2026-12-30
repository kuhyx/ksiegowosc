// The PC's side of the hidden Allegro read, with `sleep` in place of the browser: found, started in a session of its own,
// stopped with all of that session; the last import is orders.json's time.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hasHelium, KUPIONE, pc, type Resident } from "./allegro-hidden";
import { paths } from "./io";

test("pc: orders.json's time as the last import, 0 with none", () => {
  const h = mkdtempSync(join(tmpdir(), "ks-hidden-")), p = pc(h);
  expect(p.last()).toBe(0);
  mkdirSync(dirname(paths(h).allegro), { recursive: true }), writeFileSync(paths(h).allegro, "[]");
  expect(Math.abs(p.last() - p.now())).toBeLessThan(60_000);
  expect(KUPIONE).toEndWith("#ksiegowosc"); // the extension's mark: it reads the page and closes the tab
});

const busy: Resident = { idle: () => false, away: () => { throw Error("ended his browser"); }, back: () => {} };

test("pc: a Helium with no window is not open, and gives way before the hidden one starts", async () => {
  const log: string[] = [], old = Bun.spawn(["sleep", "38.5"]);
  const res: Resident = { idle: () => !old.killed, away: () => { log.push("away"), old.kill(); }, back: () => { log.push("back"); } };
  const p = pc("/nonexistent", ["setsid", "sleep", "38.75"], "sleep 38\\.", res);
  expect(p.open()).toBe(false);
  const run = p.launch();
  await p.sleep(300);
  expect(log).toEqual(["away", "back"]);
  expect(p.open()).toBe(true);
  await run.stop();
  expect(p.open()).toBe(false);
});

test("hasHelium: a window on any workspace, also a floating one", () => {
  const win = (c: string) => ({ window_properties: { class: c } });
  expect(hasHelium({ nodes: [{ nodes: [win("Terminator")], floating_nodes: [] }] })).toBe(false);
  expect(hasHelium({ nodes: [{ nodes: [], floating_nodes: [{ nodes: [win("Helium")] }] }] })).toBe(true);
});

test("pc: launch starts the browser in its own session, open sees it, stop ends it and all the session", async () => {
  const p = pc("/nonexistent", ["setsid", "sh", "-c", "sleep 37.25 & exec sleep 37.5"], "sleep 37\\.5", busy);
  expect(p.open()).toBe(false);
  const run = p.launch();
  await p.sleep(300);
  expect(p.open()).toBe(true);
  await run.stop();
  expect(p.open()).toBe(false);
  expect(Bun.spawnSync(["pgrep", "-f", "sleep 37\\.25"]).exitCode).toBe(1); // the rest of the session, too
});

test("pc: stop with the browser gone already", async () => {
  const p = pc("/nonexistent", ["setsid", "true"], "no such browser 1234");
  const run = p.launch();
  await p.sleep(200);
  await run.stop();
  expect(p.open()).toBe(false);
});
