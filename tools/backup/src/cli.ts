#!/usr/bin/env bun
// ksiegowosc-backup (docs/backup.md)
//   bun tools/backup/src/cli.ts init           make the age key (once) and install the systemd user timers
//   bun tools/backup/src/cli.ts run            one backup into each folder and remote, then prune
//   bun tools/backup/src/cli.ts restore-test   decrypt the newest backup and compare it with the live files
//   bun tools/backup/src/cli.ts status         the newest backup in each folder and remote
//   bun tools/backup/src/cli.ts offsite [remote:path]  once: link Google Drive (your own Google client), copy, test
//   bun tools/backup/src/cli.ts remote-test    download the newest pack of each remote and open it
//   bun tools/backup/src/cli.ts restore [pack|folder|remote:path]  a new PC: paste the restore line, get the books back
//   bun tools/backup/src/cli.ts restore-line   print the line to keep in your password manager
//   bun tools/backup/src/cli.ts key-copy       lock the line with a passphrase; the copy goes beside the packs
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BackupConfig, backup, defaultConfig, latest, prune, restoreTest } from "./backup";
import { type Cli, cfgDir, downloads, init, io, keyCopy, keyCopyNote, currentLine, printRestoreLine, realCli } from "./cli-io";
import { addRemote, catchUp, gdrive, pruneRemotes, remoteNames, remoteTest } from "./offsite";
import { knownClientFiles, linkGoogle } from "./remote-setup";
import { isEmpty, keyLooksLike } from "./restore";
import { restoreCmd } from "./restore-cmd";

function mkdirRemote(d: Cli, target: string) {
  try {
    d.rclone(["mkdir", target]);
  } catch (e) {
    const m = (e as Error).message;
    if (/has not been used|is disabled|accessNotConfigured/i.test(m))
      throw new Error("Google says the Drive API is off in that project: turn it on at https://console.cloud.google.com/apis/library/drive.googleapis.com and run this again");
    throw e;
  }
}

/** One backup into each folder and remote, then prune. */
function runBackup(d: Cli, c: BackupConfig): number {
  const name = backup(c);
  d.log(`backup ${name} -> ${c.dirs.join(", ")}`);
  const errors = c.rclone.length ? catchUp(c, readdirSync(c.dirs[0]!), new Date(), d.rclone) : [];
  if (c.rclone.length) d.log(`off-site: ${c.rclone.join(", ")}${errors.length ? " FAILED" : " ok"}`);
  for (const g of prune(c)) d.log(`pruned ${g}`);
  if (!errors.length) for (const g of pruneRemotes(c, new Date(), d.rclone)) d.log(`pruned ${g}`);
  for (const e of errors) d.error(`off-site copy failed: ${e}`);
  return errors.length ? 1 : 0; // the timer shows as failed; the next night copies what is missing
}

function restoreTestCmd(d: Cli, c: BackupConfig): number {
  const n = latest(c.dirs[0]!);
  if (!n) throw new Error(`no backup in ${c.dirs[0]}`);
  const r = restoreTest(c, join(c.dirs[0]!, n));
  d.log(`${n}: ${r.files} files restored; missing ${r.missing.length}, changed since ${r.changed.length}`);
  for (const f of r.missing) d.log(`  missing: ${f}`);
  for (const f of r.changed) d.log(`  changed since the backup: ${f}`);
  // Changed files are fine (the books moved on since last night); missing ones mean the backup lost data.
  // The cutover gate (tools/test-month/src/gate-cli.ts) reads this note.
  writeFileSync(join(d.home, ".local/share/ksiegowosc/restore-test.json"),
    JSON.stringify({ when: new Date().toISOString(), backup: n, files: r.files, missing: r.missing.length }), { mode: 0o600 });
  return r.missing.length ? 1 : 0;
}

function status(d: Cli, c: BackupConfig): number {
  for (const x of c.dirs) d.log(`${x}: ${latest(x) ?? "NO BACKUP"}`);
  for (const r of c.rclone) {
    try {
      d.log(`${r}: ${remoteNames(r, d.rclone).at(-1) ?? "NO BACKUP"}`);
    } catch (e) {
      d.log(`${r}: can't read it (${(e as Error).message.slice(0, 120)})`);
    }
  }
  if (!c.rclone.length) d.log("no off-site copy yet: run `ksiegowosc backup offsite` (Google Drive, one login)");
  if (keyLooksLike(c.identity)) d.log(keyCopyNote(d, currentLine(d, c)));
  return 0;
}

/** Google Drive through a Google client of your own (remote-setup.ts); any other rclone remote as "name:path". */
function offsite(d: Cli, c: BackupConfig, arg?: string): number {
  const CFG = cfgDir(d);
  const drive = gdrive(CFG).path;
  const target = arg && arg.includes(":") ? arg : drive;
  if (target === drive) linkGoogle(CFG, downloads(d), io(d), d.rclone, undefined, knownClientFiles(d.home));
  else if (!d.rclone(["listremotes"]).split("\n").includes(`${target.split(":")[0]}:`)) throw new Error(`no rclone remote "${target}": make it with \`rclone config\` first`);
  mkdirRemote(d, target);
  const file = join(CFG, "backup.json");
  d.log(addRemote(file, target) ? `added ${target} to ${file}` : `${target} was already in ${file}`);
  const c2 = defaultConfig(d.home);
  // A fresh pack first, so the test below compares like with like (an old pack lacks today's files).
  if (!isEmpty(d.home)) backup(c2);
  else if (!latest(c2.dirs[0]!)) return (d.log("No books on this PC yet: get them back with `ksiegowosc backup restore`."), 0);
  const errors = catchUp(c2, readdirSync(c2.dirs[0]!), new Date(), d.rclone);
  if (errors.length) throw new Error(errors.join("\n"));
  const t = remoteTest(c2, target, d.rclone);
  d.log(`${target}: ${remoteNames(target, d.rclone).length} packs; newest ${t.name} ${t.same === false ? "DIFFERS from the local one" : "matches the local one"}, opens with ${t.files} files, ${t.missing} missing`);
  d.log("From now on each night's backup goes there too.");
  printRestoreLine(d, c);
  return 0;
}

function remoteTestCmd(d: Cli, c: BackupConfig): number {
  if (!c.rclone.length) throw new Error("no remote: run `offsite` first");
  let bad = false;
  for (const r of c.rclone) {
    const t = remoteTest(c, r, d.rclone);
    bad ||= t.same === false || t.missing > 0;
    d.log(`${r}: ${t.name} ${t.same === false ? "DIFFERS from the local copy" : "same as local"}; ${t.files} files, ${t.missing} missing`);
  }
  return bad ? 1 : 0;
}

/** Runs one command; returns the exit code. An error is thrown (bun prints it and exits 1). */
export async function run(argv: string[], d: Cli = realCli()): Promise<number> {
  const c = defaultConfig(d.home);
  const [cmd] = argv;
  if (cmd === "init") return (init(d, c), 0);
  if (cmd === "run") return runBackup(d, c);
  if (cmd === "restore-test") return restoreTestCmd(d, c);
  if (cmd === "status") return status(d, c);
  if (cmd === "offsite") return offsite(d, c, argv[1]);
  if (cmd === "restore-line") return (printRestoreLine(d, c), 0);
  if (cmd === "key-copy") return (keyCopy(d, c), 0);
  if (cmd === "restore") return restoreCmd(argv.slice(1), d, c);
  if (cmd === "remote-test") return remoteTestCmd(d, c);
  d.log("usage: cli.ts init | run | restore-test | status | offsite [remote:path] | remote-test | restore [pack|folder|remote:path] | restore-line | key-copy");
  return 2;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
