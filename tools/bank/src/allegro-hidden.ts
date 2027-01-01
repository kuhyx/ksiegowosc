#!/usr/bin/env bun
// `bun tools/bank/src/allegro-hidden.ts` (ksiegowosc-remind's morning run, docs/spending.md): Allegro's page Kupione
// read each day even when the browser is shut. hidden() in allegro-host.ts decides; this file is the PC's side of it.
import { existsSync, readdirSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Hidden, hidden } from "./allegro-host";
import { paths } from "./io";

export const KUPIONE = "https://allegro.pl/moje-allegro/zakupy/kupione#ksiegowosc";
// helium-browser reads helium-browser-flags.conf, which loads the extension; xvfb-run gives it a screen of its own
const HELIUM = ["setsid", "xvfb-run", "-a", "helium-browser", "--no-first-run", KUPIONE];

const MAIN = "/opt/helium-browser-bin/helium";

/** A Helium that runs with no window (helium-resident, ~/src/system-maintenance, keeps it ready) and can give way. */
export type Resident = {
  idle: () => boolean; // it runs, has no window and downloads nothing
  away: () => void; // end it, so that the hidden one gets the profile
  back: () => void; // the unit again: it leaves a running Helium alone and starts its own once that one ends
};

/** Whether i3's tree (i3-msg -t get_tree) has a window of Helium, on any workspace. */
export const hasHelium = (n: any): boolean =>
  /^helium/i.test(n?.window_properties?.class ?? "") || [...(n?.nodes ?? []), ...(n?.floating_nodes ?? [])].some(hasHelium);

type Run = (cmd: string[]) => { stdout: Buffer };

/** `run` runs a command of the PC; the tests give their own, so that none of them ends your browser. */
export function resident(home: string, run: Run = Bun.spawnSync as Run): Resident {
  const unit = (verb: string) => run(["systemctl", "--user", verb, "helium-resident"]);
  // The pid of the Helium that holds the profile. Its link (to <host>-<pid>) can outlive it, so /proc has the last word.
  const holder = () => {
    try {
      const pid = readlinkSync(join(home, ".config/net.imput.helium/SingletonLock")).split("-").pop()!;
      return existsSync(`/proc/${pid}`) ? pid : "";
    } catch { return ""; }
  };
  const wait = (done: () => boolean) => { for (let i = 0; i < 200 && !done(); i++) Bun.sleepSync(100); }; // 20 s at most
  return {
    idle: () => {
      try {
        const fds = `/proc/${holder() || "none"}/fd`;
        const tree = JSON.parse(run(["i3-msg", "-t", "get_tree"]).stdout.toString());
        const loads = readdirSync(fds).some((f) => { try { return readlinkSync(join(fds, f)).endsWith(".crdownload"); } catch { return false; } });
        return !loads && !hasHelium(tree);
      } catch { return false; } // i3 does not answer, or Helium just ended: not known, so hands off
    },
    away: () => {
      unit("stop"); // first, or it starts Helium again at once
      const pid = holder();
      if (pid) run(["kill", "-TERM", pid]), wait(() => holder() !== pid);
    },
    back: () => { wait(() => !!holder()), unit("start"); },
  };
}

/** The real PC: `cmd` starts the browser in a session of its own, `main` (pgrep -f) finds the browser in it. */
export function pc(home: string, cmd = HELIUM, main = MAIN, res: Resident = resident(home)): Hidden {
  const runs = () => Bun.spawnSync(["pgrep", "-f", main]).exitCode === 0;
  return {
    open: () => runs() && !res.idle(),
    last: () => statSync(paths(home).allegro, { throwIfNoEntry: false })?.mtimeMs ?? 0,
    launch: () => {
      const gave = runs();
      if (gave) res.away();
      const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" }), sid = String(p.pid);
      if (gave) res.back();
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
