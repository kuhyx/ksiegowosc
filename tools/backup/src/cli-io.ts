// What the backup CLI (cli.ts) touches outside itself: the home folder, the terminal, the browser, rclone and
// other programs, in one object so the tests can hand in fakes. Below it, the steps more than one command shares.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { BackupConfig } from "./backup";
import { KEY_COPY, findKeyCopy, makeKeyCopy, unlock, unlockByHand, upToDate } from "./key-copy";
import { type Rclone, gdrive, rclone } from "./offsite";
import { type Io, readClient, restoreLine } from "./remote-setup";
import { keyLooksLike } from "./restore";
import { type Sh, sh } from "./sh";

export type Cli = {
  home: string;
  log: (s: string) => void;
  error: (s: string) => void;
  rclone: Rclone;
  sh: Sh;
  askHidden: (prompt: string) => string;
  open: (url: string) => void;
  sleep: (ms: number) => void;
  /** age without the batchpass plugin: it asks for the passphrase on the terminal itself. */
  unlockByHand: (file: string) => string;
  which: (bin: string) => string | null;
  /** Where a USB disk mounts. */
  media: string;
  /** scrypt work factor of the key copy (undefined: key-copy.ts's own). */
  work?: string;
};

export function askHidden(prompt: string, run: Sh = sh): string {
  const r = run(["bash", "-c", `read -rs -p "${prompt}" v </dev/tty || exit 1; echo >&2; printf %s "$v"`], { tty: true });
  if (r.code !== 0) throw new Error("no terminal to read from");
  return r.out.trim();
}

/** Starts a program and leaves it running (the browser). */
export const bg = (cmd: string[]) => void Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" }).unref();

export function realCli(home = homedir(), run: Sh = sh, spawnBg = bg): Cli {
  return {
    home, log: console.log, error: console.error, rclone, sh: run,
    askHidden: (p) => askHidden(p, run), open: (u) => spawnBg(["xdg-open", u]), sleep: Bun.sleepSync,
    unlockByHand: (f) => unlockByHand(f, run), which: Bun.which, media: `/run/media/${process.env.USER}`,
  };
}

export const cfgDir = (d: Cli) => join(d.home, ".config/ksiegowosc");
export const downloads = (d: Cli) => join(d.home, "Downloads");
export const io = (d: Cli): Io => ({ say: d.log, askHidden: d.askHidden, open: d.open, sleep: d.sleep });

const CLI = resolve(import.meta.dir, "cli.ts");

function unit(units: string, name: string, what: string, args: string, when: string) {
  writeFileSync(join(units, `${name}.service`), `[Unit]\nDescription=ksiegowosc: ${what}\n\n[Service]\nType=oneshot\n` +
    `ExecStart=${process.execPath} ${CLI} ${args}\nNice=10\nIOSchedulingClass=idle\n`);
  writeFileSync(join(units, `${name}.timer`), `[Unit]\nDescription=ksiegowosc: ${what}\n\n[Timer]\nOnCalendar=${when}\n` +
    `Persistent=true\nRandomizedDelaySec=10min\n\n[Install]\nWantedBy=timers.target\n`);
}

/** The key (made once) and the systemd user timers. */
export function init(d: Cli, c: BackupConfig) {
  mkdirSync(cfgDir(d), { recursive: true, mode: 0o700 });
  if (!existsSync(c.identity)) {
    const p = d.sh(["age-keygen", "-o", c.identity]);
    if (p.code !== 0) throw new Error(`age-keygen failed: ${p.err}`);
    chmodSync(c.identity, 0o600);
    d.log(`new key: ${c.identity}. Copy it OFF this PC (password manager, paper): without it no backup opens.`);
  }
  if (!existsSync(c.recipients)) {
    const pub = /public key: (\S+)/.exec(readFileSync(c.identity, "utf8"))![1]!;
    writeFileSync(c.recipients, `# age public keys; each one can open the backups\n${pub}\n`, { mode: 0o600 });
  }
  const units = join(d.home, ".config/systemd/user");
  mkdirSync(units, { recursive: true });
  unit(units, "ksiegowosc-backup", "nightly encrypted backup of the books", "run", "*-*-* 02:30");
  unit(units, "ksiegowosc-restore-test", "monthly restore test of the newest backup", "restore-test", "*-*-01 03:30");
  for (const a of [["daemon-reload"], ["enable", "--now", "ksiegowosc-backup.timer", "ksiegowosc-restore-test.timer"]]) {
    const p = d.sh(["systemctl", "--user", ...a]);
    if (p.code !== 0) throw new Error(`systemctl ${a.join(" ")}: ${p.err}`);
  }
  d.log("timers on: backup nightly 02:30, restore test on day 1 at 03:30 (systemctl --user list-timers)");
}

/** One line holding the key and the Google client: paste it on a new PC and `restore` does the rest. */
export function currentLine(d: Cli, c: BackupConfig): string {
  if (!keyLooksLike(c.identity)) throw new Error(`no key in ${c.identity}`);
  const key = /AGE-SECRET-KEY-(?:PQ-)?1\S+/.exec(readFileSync(c.identity, "utf8"))![0];
  return restoreLine(key, readClient(join(cfgDir(d), "gdrive-client.json")));
}

export function keyCopyNote(d: Cli, line: string): string {
  const ok = upToDate(cfgDir(d), line);
  if (ok === undefined) return "No passphrase copy yet: `ksiegowosc backup key-copy` makes one, in case you lose the line.";
  return ok ? "The passphrase copy holds this line." : "The passphrase copy holds an OLDER line: run `ksiegowosc backup key-copy` again.";
}

export function printRestoreLine(d: Cli, c: BackupConfig) {
  const line = currentLine(d, c);
  d.log("\nSave this line in your password manager (NOT on Google Drive, not on this disk). On a new PC,");
  d.log("`./run.sh` asks for it and brings the books back by itself. It opens every backup: keep it secret.\n");
  d.log(line);
  d.log(`\n${keyCopyNote(d, line)}\n`);
}

export function keyCopy(d: Cli, c: BackupConfig) {
  const line = currentLine(d, c);
  makeKeyCopy(line, { dirs: c.dirs, remotes: c.rclone, cfgDir: cfgDir(d), ask: d.askHidden, say: d.log, run: d.rclone, work: d.work });
}

/** No line at hand: open the passphrase copy from a backup folder, ~/Downloads or a USB disk. */
export function lineFromKeyCopy(d: Cli, dirs: string[]): string {
  const f = findKeyCopy(dirs);
  if (!f) throw new Error(`no ${KEY_COPY} in ${dirs.join(", ")}. Get it into ~/Downloads from drive.google.com ` +
    `(folder ${gdrive(cfgDir(d)).path.split(":")[1]}) or from the phone (Documents/ksiegowosc, or -2, -3: the highest), then run this again`);
  d.log(`opening ${f}`);
  return d.which("age-plugin-batchpass") ? unlock(readFileSync(f), d.askHidden("Passphrase (hidden): ")) : d.unlockByHand(f);
}
