#!/usr/bin/env bun
// `bun tools/provider-export/src/pesel-cli.ts`: type your PESEL once, unseen, into ~/.config/ksiegowosc/tax.json
// (docs/dra-kedu.md). The provider's API masks it after 6 digits, and the DRA needs all 11. Never an argument (it
// would sit in the shell history); the screen shows no digit; the file stays mode 600.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { peselValid } from "@ksiegowosc/xml/kedu-dra";
import { SETTINGS, SNAPSHOTS, latestSnapshot, readJson } from "./snapshot";

/** The new tax.json text with "pesel" set; throws (without the digits) on a bad PESEL. */
export function withPesel(taxJson: string, pesel: string, shown: string): string {
  const p = pesel.replace(/\s+/g, "");
  if (!/^\d{11}$/.test(p)) throw new Error("a PESEL has 11 digits");
  if (!peselValid(p)) throw new Error("the check digit fails: a typo?");
  if (shown && !p.startsWith(shown)) throw new Error("the first digits differ from the ones the provider shows");
  const cfg = taxJson.trim() ? JSON.parse(taxJson) : {};
  return JSON.stringify({ ...cfg, pesel: p }, null, 2) + "\n";
}

/** Runs a program on the terminal and hands back its exit code and what it printed. */
export type Spawn = (cmd: string[]) => { exitCode: number | null; stdout: { toString(): string } };
export const onTty: Spawn = (cmd) => Bun.spawnSync(cmd, { stdin: "inherit", stdout: "pipe", stderr: "inherit" });

/** Reads one line from the terminal with echo off. */
export function askHidden(prompt: string, spawn: Spawn = onTty): string {
  const r = spawn(["bash", "-c", `read -rs -p "${prompt}" v </dev/tty || exit 1; echo >&2; printf %s "$v"`]);
  if (r.exitCode !== 0) throw new Error("no terminal to read from");
  return r.stdout.toString().trim();
}

export interface PeselDeps {
  /** tax.json. */
  settings: string;
  /** The folder of the provider snapshots. */
  snapshots: string;
  ask: (prompt: string) => string;
  log: (s: string) => void;
}

export async function run(_argv: string[] = [], deps: Partial<PeselDeps> = {}): Promise<number> {
  const d: PeselDeps = { settings: SETTINGS, snapshots: SNAPSHOTS, ask: askHidden, log: console.log, ...deps };
  const snap = latestSnapshot(d.snapshots);
  const account = snap ? readJson(snap, "account.json") : [];
  const acc = (Array.isArray(account) ? account[0] : account) as { company_data?: { pesel?: string } } | undefined;
  const shown = String(acc?.company_data?.pesel ?? "").replace(/\*.*$/, "").replace(/\D/g, "");
  const before = existsSync(d.settings) ? readFileSync(d.settings, "utf8") : "";
  if (before && JSON.parse(before).pesel) d.log("tax.json holds a PESEL already; this replaces it.");
  const a = d.ask("PESEL (not shown): "), b = d.ask("once more: ");
  if (a !== b) throw new Error("the two entries differ; nothing saved");
  writeFileSync(d.settings, withPesel(before, a, shown), { mode: 0o600 });
  chmodSync(d.settings, 0o600);
  d.log(`saved in ${d.settings} (mode 600)${shown ? "; its first 6 digits match the provider" : ""}. Try: ksiegowosc dra`);
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
