// The off-site copy (docs/backup.md): each pack also goes to rclone remotes, Google Drive by default.
// The packs are age-locked before they leave, so Google sees only noise. A remote keeps fewer packs than
// the local disk (the last REMOTE_DAYS days and the first pack of each month, forever): a pack each night
// would fill the free 15 GB if every night stayed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type BackupConfig, restoreTest, toPrune } from "./backup";
import { KEY_COPY } from "./key-copy";

export const REMOTE_DAYS = 7;

/**
 * The Google Drive target, "remote:folder": env KSIEGOWOSC_GDRIVE, else "gdrive" in backup.json, else an example.
 * A new PC has no backup.json yet: `restore` finds the folder by the packs in it (driveFolder in restore.ts).
 */
export function gdrive(cfgDir: string, env: Record<string, string | undefined> = process.env): { name: string; path: string } {
  const file = join(cfgDir, "backup.json");
  const path: string = env.KSIEGOWOSC_GDRIVE || (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).gdrive : undefined) || "example-gdrive:example-backups";
  return { name: path.split(":")[0]!, path };
}
const NAME = /^\d{8}T\d{6}Z\.tar\.zst\.age$/;

export type Rclone = (args: string[], inherit?: boolean) => string;
export const rclone: Rclone = (args, inherit = false) => {
  const p = Bun.spawnSync(["rclone", ...args], { stdin: inherit ? "inherit" : "ignore", stdout: inherit ? "inherit" : "pipe", stderr: inherit ? "inherit" : "pipe" });
  if (p.exitCode !== 0) throw new Error(`rclone ${args[0]} failed (${p.exitCode}): ${p.stderr?.toString().slice(0, 400) ?? ""}`);
  return p.stdout?.toString() ?? "";
};

const slash = (r: string) => r.replace(/\/$/, "");

export function remoteNames(r: string, run: Rclone = rclone): string[] {
  return run(["lsf", "--files-only", slash(r)]).split("\n").map((s) => s.trim()).filter((n) => NAME.test(n)).sort();
}

/** Copies each pack the remote should hold and lacks: tonight's, and any a night with no network missed. */
export function catchUp(c: BackupConfig, localNames: string[], now: Date, run: Rclone = rclone): string[] {
  const errors: string[] = [];
  const keep = new Set(localNames.filter((n) => !toPrune(localNames, now, REMOTE_DAYS).includes(n)));
  for (const r of c.rclone) {
    try {
      const have = new Set(remoteNames(r, run));
      for (const n of [...keep].filter((n) => !have.has(n))) run(["copyto", join(c.dirs[0]!, n), `${slash(r)}/${n}`]);
      // The passphrase copy of the restore line (key-copy.ts); rclone skips it when the remote has it already.
      if (existsSync(join(c.dirs[0]!, KEY_COPY))) run(["copyto", join(c.dirs[0]!, KEY_COPY), `${slash(r)}/${KEY_COPY}`]);
    } catch (e) {
      errors.push(`${r}: ${(e as Error).message}`);
    }
  }
  return errors;
}

export function pruneRemotes(c: BackupConfig, now = new Date(), run: Rclone = rclone): string[] {
  const gone: string[] = [];
  for (const r of c.rclone) {
    for (const n of toPrune(remoteNames(r, run), now, REMOTE_DAYS)) (run(["deletefile", `${slash(r)}/${n}`]), gone.push(`${slash(r)}/${n}`));
  }
  return gone;
}

/** Downloads the newest pack of a remote, checks it is the same as the local one, and opens it. */
export function remoteTest(c: BackupConfig, r: string, run: Rclone = rclone): { name: string; same?: boolean; files: number; missing: number } {
  const name = remoteNames(r, run).at(-1);
  if (!name) throw new Error(`no backup on ${r}`);
  const d = mkdtempSync(join(tmpdir(), "ksiegowosc-remote-"));
  try {
    const f = join(d, name);
    run(["copyto", `${slash(r)}/${name}`, f]);
    const local = join(c.dirs[0]!, name);
    const sum = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
    const same = existsSync(local) ? sum(local) === sum(f) : undefined;
    const t = restoreTest(c, f);
    return { name, same, files: t.files, missing: t.missing.length };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

/** Adds a remote to ~/.config/ksiegowosc/backup.json, keeping the rest of the file. */
export function addRemote(file: string, remote: string): boolean {
  const cfg = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const list: string[] = cfg.rclone ?? [];
  if (list.includes(remote)) return false;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); // a new PC may have no ~/.config/ksiegowosc yet
  writeFileSync(file, JSON.stringify({ ...cfg, rclone: [...list, remote] }, null, 2) + "\n", { mode: 0o600 });
  return true;
}
