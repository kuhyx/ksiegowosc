#!/usr/bin/env bun
// The demo server (docs/demo.md): the real server's code on made-up books, for trying every screen before a release.
//   bun apps/server/src/demo.ts  ->  http://localhost:8788, sign in with "Zaloguj do wersji demo" (no passkey)
// It runs itself again with HOME set to a fresh temp folder (makeDemoHome fills it), so every path the code reads,
// even a default deep in a tool, lands in that folder and never in yours. The temp folder goes when it stops.
// It reaches nothing outside this PC: fetch is switched off, the agent gives a canned answer, nothing is sent.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gateData } from "@ksiegowosc/test-month/gate-cli";
import { type AppOpts, createApp, type Source } from "./app";
import { type AuthConfig, createAuth } from "./auth";
import { makeDemoHome } from "./demo-data";
import { HOST, serverParts } from "./main";

export const DEMO_PORT = 8788;
const warsaw = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });

/** The real server's parts on the demo HOME (made here; it must hold no books yet): demo sign-in, a canned agent, no Android. */
export function demoParts(home: string, today = warsaw()): { src: Source; auth: AuthConfig; opts: AppOpts } {
  for (const d of [".config/ksiegowosc", ".local/share/ksiegowosc"]) {
    if (existsSync(join(home, d))) throw new Error(`the demo HOME must hold no ${d}: ${home}`);
  }
  makeDemoHome(home, today);
  const p = serverParts({ home, env: { PORT: String(DEMO_PORT), KSIEGOWOSC_PUBLIC_HOST: "" } });
  const share = join(home, ".local/share/ksiegowosc"), cfg = join(home, ".config/ksiegowosc");
  return {
    src: p.src,
    auth: { ...p.auth, android: undefined, demo: true },
    opts: {
      ...p.opts,
      web: join(import.meta.dir, "../../app/build/web-demo"),
      // No photos taken by itself at start (that would open the sites); one is taken when a guide asks, as before.
      guides: { ...p.opts.guides!, warm: undefined },
      gate: (d, t) => gateData(d.snapshot, d.settings, t,
        { share, confirms: join(cfg, "gate.json"), restoreLog: join(share, "restore-test.json"), company: join(cfg, "company.json") }),
      ask: async (q) => ({
        answer: `Wersja demo: tu agent podatkowy odpowiedziałby na pytanie „${q}”. W demo nie pytamy nikogo, odpowiedź jest zmyślona.`,
        tools: [], model: "demo",
      }),
    },
  };
}

type Serve = (o: { hostname: string; port: number; idleTimeout: number; fetch: (req: Request) => Response | Promise<Response> }) => unknown;
type Spawn = (cmd: string[], env: Record<string, string | undefined>) => Promise<number>;
export interface DemoDeps {
  env?: Record<string, string | undefined>;
  serve?: Serve;
  spawn?: Spawn;
  log?: (line: string) => void;
  global?: { fetch: unknown };
}

/** Runs `cmd` with `env`, its output on ours; resolves to its exit code. */
export const spawnBun: Spawn = (cmd, env) => Bun.spawn(cmd, { env, stdio: ["inherit", "inherit", "inherit"] }).exited;

/** The demo's entry. First run: makes the temp HOME and runs itself again in it. In there: no network, then listen. */
export async function demo(deps: DemoDeps = {}): Promise<number> {
  const env = deps.env ?? process.env, log = deps.log ?? console.log;
  const home = env.KSIEGOWOSC_DEMO_HOME;
  if (!home || home !== env.HOME) {
    const tmp = mkdtempSync(join(tmpdir(), "ksiegowosc-demo-"));
    // Ctrl-C reaches the child too: this one waits for it to stop, then removes the temp HOME.
    const wait = () => {};
    process.on("SIGINT", wait);
    try {
      return await (deps.spawn ?? spawnBun)([process.execPath, import.meta.path], { ...env, HOME: tmp, KSIEGOWOSC_DEMO_HOME: tmp });
    } finally {
      process.off("SIGINT", wait);
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  (deps.global ?? globalThis).fetch = () => Promise.reject(new Error("the demo server reaches no network"));
  const { src, auth, opts } = demoParts(home);
  (deps.serve ?? (Bun.serve as unknown as Serve))({ hostname: HOST, port: DEMO_PORT, idleTimeout: 0, fetch: createApp(src, createAuth(auth), opts).fetch });
  log(`demo on http://localhost:${DEMO_PORT} (made-up books in ${home}; nothing leaves this PC)`);
  return 0;
}

if (import.meta.main) process.exitCode = await demo();
