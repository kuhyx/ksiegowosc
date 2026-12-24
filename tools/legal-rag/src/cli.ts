#!/usr/bin/env bun
// legal-rag: the tax agent's library (docs/agent.md).
//   build                 index the acts in data/sources and the notes in docs/legal
//   fetch-acts            download any newer consolidated act from api.sejm.gov.pl, then build
//   search <words>        search the library, print units with citations
//   rulings <words> [n]   fetch the newest MF rulings on a question (EUREKA) and keep them
//   sync                  fetch the newest rulings on each common topic of a one-person firm
//   status                what the library holds
import type { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACTS, newestConsolidated, SEJM_HOST, SOURCES } from "./acts";
import { citation, openDb, search, stats } from "./db";
import { buildLocal, fetchRulings, NOTES, syncTopics } from "./library";

type Res = { status: number; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> };
type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Res>;

/** What the CLI reaches outside; tests pass fakes and temp dirs. GET/search only toward sejm and EUREKA. */
export interface Deps {
  db?: Database; fetch?: Fetch; log?: (s: string) => void; sources?: string; notes?: string;
  exec?: (cmd: string, args: string[]) => unknown;
}

export async function run(argv: string[], deps: Deps = {}): Promise<number> {
  const { db = openDb(), fetch: f = fetch, log = console.log, sources = SOURCES, notes = NOTES, exec = execFileSync } = deps;
  const [cmd, ...rest] = argv;
  if (cmd === "build") {
    for (const [s, n] of Object.entries(buildLocal(db, sources, notes))) log(`${s}\t${n}`);
  } else if (cmd === "fetch-acts") {
    for (const a of ACTS) {
      const hit = await newestConsolidated(a, f);
      if (!hit) continue;
      const file = `DU_${hit.eli.split("/")[1]}_${hit.eli.split("/")[2]}`;
      if (hit.eli === a.eli) { log(`${a.short}: ${a.cite} is the newest`); continue; }
      log(`${a.short}: NEWER text ${hit.eli} (${hit.date}); update ACTS in src/acts.ts`);
      const pdf = join(sources, `${file}.pdf`);
      if (!existsSync(pdf)) {
        const r = await f(`https://${SEJM_HOST}/eli/acts/${hit.eli}/text.pdf`);
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        writeFileSync(pdf, Buffer.from(await r.arrayBuffer()));
        exec("pdftotext", ["-layout", pdf, join(sources, `${file}.txt`)]);
      }
    }
    buildLocal(db, sources, notes);
  } else if (cmd === "search") {
    for (const h of search(db, rest.join(" "), 8)) log(`■ ${citation(h)}\n  ${h.snippet}\n`);
  } else if (cmd === "rulings") {
    const n = /^\d+$/.test(rest.at(-1) ?? "") ? Number(rest.pop()) : 5;
    for (const h of await fetchRulings(db, rest.join(" "), n, f)) log(`${h.date} ${h.sig} ${h.kind}\n  ${h.title.slice(0, 200)}`);
  } else if (cmd === "sync") {
    log(`${await syncTopics(db, 3, f)} rulings saved`);
  } else if (cmd === "status") {
    for (const s of stats(db)) log(`${s.kind}\t${s.source}\t${s.n}\t${s.date}`);
  } else {
    log("usage: cli.ts build | fetch-acts | search <words> | rulings <words> [n] | sync | status");
  }
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
