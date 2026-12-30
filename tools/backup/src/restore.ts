// Restore on a new PC (docs/backup.md): the newest pack from this PC, Google Drive, or a pack you copied
// (from the phone or a USB disk) goes back into place. It never deletes: a file here that differs from the
// pack is moved to ~/.local/share/ksiegowosc-before-restore/<stamp>/ first; files the pack lacks stay.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { type BackupConfig, hashTree, latest, stampOf } from "./backup";
import { type Rclone, rclone, remoteNames } from "./offsite";

const PACK = /^\d{8}T\d{6}Z\.tar\.zst\.age$/;
export const KEY = /^AGE-SECRET-KEY-(PQ-)?1[0-9A-Z]{58,}$/;

const sh = (cmd: string[], stdin?: Uint8Array) => {
  const p = Bun.spawnSync(cmd, { stdin: stdin ? Buffer.from(stdin) : "ignore", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`${cmd[0]} failed (${p.exitCode}): ${p.stderr.toString().slice(0, 300)}`);
  return p.stdout;
};

/** Saves a pasted key as the identity file (with its public key line, like age-keygen writes it). */
export function saveKey(identity: string, key: string): string {
  const k = key.trim();
  if (!KEY.test(k)) throw new Error("that is not an age key (it starts with AGE-SECRET-KEY-)");
  const pub = sh(["age-keygen", "-y"], new TextEncoder().encode(k + "\n")).toString().trim();
  mkdirSync(dirname(identity), { recursive: true, mode: 0o700 });
  writeFileSync(identity, `# restored ${new Date().toISOString()}\n# public key: ${pub}\n${k}\n`, { mode: 0o600 });
  return pub;
}

export type Source = { where: string; name: string; local?: string };

/** The newest pack among: the local backup folders, the given remotes, and loose packs in `extraDirs`. */
export function findPack(c: BackupConfig, remotes: string[], extraDirs: string[], run: Rclone = rclone): Source | undefined {
  const found: Source[] = [];
  for (const d of [...c.dirs, ...extraDirs]) {
    const n = latest(d);
    if (n) found.push({ where: d, name: n, local: join(d, n) });
  }
  for (const r of remotes) {
    try {
      const n = remoteNames(r, run).at(-1);
      if (n) found.push({ where: r, name: n });
    } catch {}
  }
  return found.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : a.local ? -1 : 1))[0];
}

/** The Drive folder that holds the newest pack: a new PC does not know its name yet, and the link sees only the files this tool made. */
export function driveFolder(name: string, run: Rclone = rclone): string | undefined {
  const packs = run(["lsf", "-R", `${name}:`, "--files-only"]).split("\n").map((s) => s.trim()).filter((p) => PACK.test(basename(p)));
  const newest = packs.sort((a, b) => (basename(a) < basename(b) ? -1 : 1)).at(-1);
  return newest && `${name}:${dirname(newest)}`;
}

/** Opens the pack and puts each file in place. Returns counts and where the replaced files went. */
export function restore(c: BackupConfig, file: string, now = new Date()): { files: number; same: number; replaced: number; aside?: string } {
  if (!PACK.test(file.split("/").at(-1)!)) throw new Error(`${file} is not a backup pack (<stamp>.tar.zst.age)`);
  const d = mkdtempSync(join(tmpdir(), "ksiegowosc-restore-"));
  const aside = join(c.home, ".local/share/ksiegowosc-before-restore", stampOf(now));
  try {
    const plain = sh(["age", "-d", "-i", c.identity, file]);
    sh(["tar", "--zstd", "-xf", "-", "-C", d], plain);
    // All that is in the pack: a new PC does not have the list of the old one's extra sources (backup.json) yet.
    const got = hashTree(d, ["."]), live = hashTree(c.home, Object.keys(got));
    let same = 0, replaced = 0;
    for (const [rel, sum] of Object.entries(got)) {
      const to = join(c.home, rel);
      if (live[rel] === sum) { same++; continue; }
      if (rel in live) {
        mkdirSync(dirname(join(aside, rel)), { recursive: true, mode: 0o700 });
        renameSync(to, join(aside, rel));
        replaced++;
      }
      mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      copyFileSync(join(d, rel), to);
    }
    return { files: Object.keys(got).length, same, replaced, aside: replaced ? aside : undefined };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

/** Gets the pack to a local file (downloading it from a remote), runs `use`, and cleans up. */
export function withLocalPack<T>(s: Source, use: (file: string) => T, run: Rclone = rclone): T {
  if (s.local) return use(s.local);
  const d = mkdtempSync(join(tmpdir(), "ksiegowosc-pack-"));
  try {
    const f = join(d, s.name);
    run(["copyto", `${s.where.replace(/\/$/, "")}/${s.name}`, f]);
    if (!statSync(f).size) throw new Error(`${s.name} came down empty`);
    return use(f);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

/** True when this PC has no books yet (a new PC): the restore is offered then. */
export const isEmpty = (home: string) => {
  const d = join(home, ".local/share/ksiegowosc/provider");
  return !existsSync(d) || readdirSync(d).length === 0;
};

export const keyLooksLike = (f: string) => existsSync(f) && /AGE-SECRET-KEY-(PQ-)?1/.test(readFileSync(f, "utf8"));
