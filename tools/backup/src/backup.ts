// Encrypted backups of the books (docs/backup.md). The law wants the records kept 5 years (art. 86 Ordynacja
// podatkowa), and this PC is the only copy. One run: tar + zstd of the folders below, locked with `age` to the
// public keys in the recipients file, written as <stamp>.tar.zst.age.partial, then renamed: a crashed run never
// looks like a good backup. Prune keeps every backup of the last 60 days and the first one of each month forever.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

export interface BackupConfig {
  home: string;
  /** Paths relative to home. Missing ones are skipped. */
  sources: string[];
  /** Paths relative to home that never go in (the private key). */
  exclude: string[];
  /** Where backups go: local folders (an external disk too) and rclone remotes ("name:path"). */
  dirs: string[];
  rclone: string[];
  recipients: string; // file with age public keys, one per line
  identity: string; // age private key, for the restore test
}

export function defaultConfig(home: string): BackupConfig {
  const cfg = join(home, ".config/ksiegowosc");
  const extra = existsSync(join(cfg, "backup.json")) ? JSON.parse(readFileSync(join(cfg, "backup.json"), "utf8")) : {};
  return {
    home,
    sources: [".local/share/ksiegowosc", ".config/ksiegowosc", "src/ksiegowosc/data", ...(extra.sources ?? [])],
    exclude: [".config/ksiegowosc/backup-age-key.txt"],
    dirs: [join(home, "data/ksiegowosc-backups"), ...(extra.dirs ?? [])],
    rclone: extra.rclone ?? [],
    recipients: join(cfg, "backup-age-recipients"),
    identity: join(cfg, "backup-age-key.txt"),
  };
}

const run = (cmd: string[], opts: { stdin?: Uint8Array } = {}) => {
  const p = Bun.spawnSync(cmd, { stdin: opts.stdin ? Buffer.from(opts.stdin) : "ignore", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`${cmd[0]} failed (${p.exitCode}): ${p.stderr.toString().slice(0, 500)}`);
  return p.stdout;
};

export const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const NAME = /^(\d{8}T\d{6}Z)\.tar\.zst\.age$/;

/** The recipients file must hold age public keys only: a private key there would leak into every copy. */
export function readRecipients(file: string): string[] {
  const keys = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (keys.some((k) => /AGE-SECRET-KEY/i.test(k))) throw new Error(`${file} holds a PRIVATE key; put public keys (age1...) only`);
  if (!keys.length || keys.some((k) => !/^age1[02-9ac-hj-np-z]{58}$|^age1pq1[02-9ac-hj-np-z]{100,}$/.test(k))) throw new Error(`${file}: no valid age public key`);
  return keys;
}

/** One backup into each dir (offsite.ts copies it to the remotes). Returns the file name. */
export function backup(c: BackupConfig, now = new Date()): string {
  const keys = readRecipients(c.recipients);
  const src = c.sources.filter((s) => existsSync(join(c.home, s)));
  if (!src.length) throw new Error("nothing to back up");
  const tar = run(["tar", "--zstd", "-cf", "-", "-C", c.home, ...c.exclude.map((e) => `--exclude=./${e}`), ...src.map((s) => `./${s}`)]);
  const locked = run(["age", ...keys.flatMap((k) => ["-r", k])], { stdin: tar });
  const name = `${stampOf(now)}.tar.zst.age`;
  for (const d of c.dirs) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
    const part = join(d, `${name}.partial`);
    writeFileSync(part, locked, { mode: 0o600 });
    run(["sync", part]);
    renameSync(part, join(d, name));
  }
  return name;
}

/** Which backups to delete: keep the last `days` days and the first of each month, forever. */
export function toPrune(names: string[], now: Date, days = 60): string[] {
  const cut = stampOf(new Date(now.getTime() - days * 86_400_000));
  const firstOfMonth = new Set<string>();
  const seen = new Set<string>();
  for (const n of [...names].filter((x) => NAME.test(x)).sort()) {
    const month = n.slice(0, 6);
    if (!seen.has(month)) (seen.add(month), firstOfMonth.add(n));
  }
  return names.filter((n) => NAME.test(n) && n < cut && !firstOfMonth.has(n));
}

export function prune(c: BackupConfig, now = new Date()): string[] {
  const gone: string[] = [];
  for (const d of c.dirs.filter(existsSync)) {
    for (const n of readdirSync(d)) if (n.endsWith(".partial")) rmSync(join(d, n));
    for (const n of toPrune(readdirSync(d), now)) (rmSync(join(d, n)), gone.push(join(d, n)));
  }
  return gone;
}

export function latest(dir: string): string | undefined {
  return existsSync(dir) ? readdirSync(dir).filter((n) => NAME.test(n)).sort().at(-1) : undefined;
}

/** sha256 of each file under the given roots, keyed by its path relative to root. */
export function hashTree(root: string, rels: string[], exclude: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (p: string) => {
    const rel = relative(root, p);
    if (exclude.includes(rel) || !existsSync(p)) return;
    if (statSync(p).isDirectory()) for (const n of readdirSync(p)) walk(join(p, n));
    else out[rel] = createHash("sha256").update(readFileSync(p)).digest("hex");
  };
  for (const r of rels) walk(join(root, r));
  return out;
}

/** Decrypts a backup into a temp dir and compares it with the live files. Returns the differences. */
export function restoreTest(c: BackupConfig, file: string): { files: number; missing: string[]; changed: string[] } {
  const d = mkdtempSync(join(tmpdir(), "ksiegowosc-restore-"));
  try {
    const plain = run(["age", "-d", "-i", c.identity, file]);
    run(["tar", "--zstd", "-xf", "-", "-C", d], { stdin: plain });
    const got = hashTree(d, c.sources), live = hashTree(c.home, c.sources, c.exclude);
    const missing = Object.keys(live).filter((k) => !(k in got));
    const changed = Object.keys(live).filter((k) => k in got && got[k] !== live[k]);
    return { files: Object.keys(got).length, missing, changed };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
