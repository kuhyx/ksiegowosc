// The key copy (docs/backup.md): the restore line locked with a passphrase you remember, kept next to the
// packs (this PC, Google Drive, the phone). Lose the line and the passphrase still brings the books back.
// It is a plain age file (scrypt), so `age -d restore-line.age` opens it even without this tool.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Rclone } from "./offsite";
import { type Sh, sh } from "./sh";

export const KEY_COPY = "restore-line.age";
/** scrypt work factor: 2^20 (1 GiB, about a second here; plain `age -d` takes up to 22). */
export const WORK = "20";
const MIN = 16;

/** Why a passphrase is too weak, or undefined when it will do. */
export function weak(p: string): string | undefined {
  if (p.length < MIN) return `too short (${p.length} characters; use at least ${MIN}, best 4 or more words no one would guess together)`;
  if (/^(.)\1+$/.test(p) || /^(0123456789|1234567890|password|haslo)/i.test(p)) return "too easy to guess";
  return undefined;
}

function age(args: string[], input: string | Uint8Array, pass: string, work = WORK): Uint8Array {
  const p = Bun.spawnSync(["age", ...args], {
    stdin: typeof input === "string" ? Buffer.from(input) : input, stdout: "pipe", stderr: "pipe",
    env: { ...process.env, AGE_PASSPHRASE: pass, AGE_PASSPHRASE_WORK_FACTOR: work },
  });
  if (p.exitCode !== 0) {
    const err = p.stderr.toString();
    if (/incorrect passphrase|no identity matched/i.test(err)) throw new Error("wrong passphrase");
    throw new Error(`age failed: ${err.slice(0, 300)}`);
  }
  return p.stdout;
}

/** The line locked with the passphrase (ASCII armor, so it prints and pastes too). */
export function lock(line: string, pass: string, work = WORK): string {
  return Buffer.from(age(["-e", "-a", "-j", "batchpass"], line.trim() + "\n", pass, work)).toString();
}

export function unlock(locked: string | Uint8Array, pass: string): string {
  return Buffer.from(age(["-d", "-j", "batchpass"], locked, pass)).toString().trim();
}

/** Without the batchpass plugin (an older age): age asks for the passphrase on the terminal itself. */
export function unlockByHand(file: string, run: Sh = sh): string {
  const p = run(["age", "-d", file], { tty: true });
  if (p.code !== 0) throw new Error("the passphrase copy did not open");
  return p.out.trim();
}

/** A fingerprint of the line, kept beside the copy, so the tool can tell when the copy is out of date. */
export const fingerprint = (line: string) => createHash("sha256").update(line.trim()).digest("hex");

/** Whether the saved copy still holds this line (it changes with a new key or a new Google client). */
export function upToDate(cfgDir: string, line: string): boolean | undefined {
  const f = join(cfgDir, "key-copy.json");
  if (!existsSync(f)) return undefined;
  return JSON.parse(readFileSync(f, "utf8")).line === fingerprint(line);
}

export function noteCopy(cfgDir: string, line: string, where: string[]): void {
  writeFileSync(join(cfgDir, "key-copy.json"), JSON.stringify({ when: new Date().toISOString(), line: fingerprint(line), where }, null, 2) + "\n", { mode: 0o600 });
}

/** The first key copy found in these folders. */
export function findKeyCopy(dirs: string[]): string | undefined {
  return dirs.map((d) => join(d, KEY_COPY)).find((f) => existsSync(f));
}

export type KeyCopyIo = { dirs: string[]; remotes: string[]; cfgDir: string; ask: (p: string) => string; say: (s: string) => void; run: Rclone; work?: string };

/** Locks the line, checks it opens again, and puts it in each backup folder and remote. Returns where it went. */
export function makeKeyCopy(line: string, o: KeyCopyIo): string[] {
  o.say("Pick a passphrase you will remember for years: 4 or more words no one would guess together.\n" +
    "Don't reuse a password. It is the only thing between the copy on Google Drive and your books.");
  const pass = o.ask("Passphrase (hidden): ");
  const why = weak(pass);
  if (why) throw new Error(`passphrase ${why}; nothing saved`);
  if (o.ask("Same again (hidden): ") !== pass) throw new Error("the two did not match; nothing saved");
  o.say("locking (scrypt, a few seconds)...");
  const locked = lock(line, pass, o.work);
  if (unlock(locked, pass) !== line.trim()) throw new Error("the copy did not open again; nothing saved");
  const where: string[] = [];
  for (const d of o.dirs.filter((d) => existsSync(d))) (writeFileSync(join(d, KEY_COPY), locked, { mode: 0o600 }), where.push(join(d, KEY_COPY)));
  if (!where.length) throw new Error(`no backup folder (${o.dirs.join(", ")}): run \`ksiegowosc backup run\` first`);
  for (const r of o.remotes) {
    try {
      const to = `${r.replace(/\/$/, "")}/${KEY_COPY}`;
      o.run(["copyto", where[0]!, to]);
      where.push(to);
    } catch (e) {
      o.say(`${r}: ${(e as Error).message.slice(0, 200)} (the nightly backup tries again)`);
    }
  }
  noteCopy(o.cfgDir, line, where);
  o.say(`saved, and checked that it opens:\n  ${where.join("\n  ")}\nThe phone takes it the next time the app opens on Wi-Fi.\n` +
    "On a new PC, `restore` asks for the line: press Enter there and give the passphrase instead.");
  return where;
}
