#!/usr/bin/env bun
// `bun tools/bank/src/allegro-hidden.ts` (ksiegowosc-remind's morning run, docs/spending.md): Allegro's page Kupione
// read each day even when the browser is shut. hidden() in allegro-host.ts decides; this file is the PC's side of it.
import { statSync } from "node:fs";
import { type Hidden, hidden } from "./allegro-host";
import { paths } from "./io";

export const KUPIONE = "https://allegro.pl/moje-allegro/zakupy/kupione#ksiegowosc";
// helium-browser reads helium-browser-flags.conf, which loads the extension; xvfb-run gives it a screen of its own
const HELIUM = ["setsid", "xvfb-run", "-a", "helium-browser", "--no-first-run", KUPIONE];

/** The real PC: `cmd` starts the browser in a session of its own, `main` (pgrep -f) finds the browser in it. */
export function pc(home: string, cmd = HELIUM, main = "/opt/helium-browser-bin/helium"): Hidden {
  return {
    open: () => Bun.spawnSync(["pgrep", "-f", main]).exitCode === 0,
    last: () => statSync(paths(home).allegro, { throwIfNoEntry: false })?.mtimeMs ?? 0,
    launch: () => {
      const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" }), sid = String(p.pid);
      return {
        stop: async () => {
          // the browser first, as when you quit it (its settings and tabs saved); xvfb-run and its screen go with it
          const pid = Bun.spawnSync(["pgrep", "-o", "-s", sid, "-f", main]).stdout.toString().trim();
          if (pid) Bun.spawnSync(["kill", "-TERM", pid]);
          await Promise.race([p.exited, Bun.sleep(30_000)]);
          Bun.spawnSync(["pkill", "-KILL", "-s", sid]); // whatever is left of the session
        },
      };
    },
    sleep: (ms) => Bun.sleep(ms),
    now: () => Date.now(),
  };
}

if (import.meta.main) console.log(await hidden(pc(process.env.HOME!)));
