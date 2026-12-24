import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BackupConfig, backup } from "./backup";
import { addRemote, catchUp, gdrive, pruneRemotes, remoteNames, remoteTest } from "./offsite";

// rclone takes a plain local folder as a remote, so the tests run the real rclone with no cloud.
const haveTools = ["age", "age-keygen", "zstd", "rclone"].every((t) => !!Bun.which(t));
const n = (s: string) => `${s}.tar.zst.age`;

// rclone reads its config from a temp file here, never ~/.config/rclone: no real remote is ever named.
const before = process.env.RCLONE_CONFIG, conf = mkdtempSync(join(tmpdir(), "bk-rc-"));
beforeAll(() => (writeFileSync(join(conf, "rclone.conf"), ""), (process.env.RCLONE_CONFIG = join(conf, "rclone.conf"))));
afterAll(() => {
  if (before === undefined) delete process.env.RCLONE_CONFIG;
  else process.env.RCLONE_CONFIG = before;
  rmSync(conf, { recursive: true, force: true });
});

function setup(): BackupConfig {
  const home = mkdtempSync(join(tmpdir(), "bk-off-"));
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(join(home, ".config/ksiegowosc/tax.json"), '{"taxOffice":"0202"}');
  const key = join(home, ".config/ksiegowosc/backup-age-key.txt");
  Bun.spawnSync(["age-keygen", "-o", key], { stderr: "pipe" });
  const pub = /public key: (age1\w+)/.exec(readFileSync(key, "utf8"))![1]!;
  writeFileSync(join(home, ".config/ksiegowosc/backup-age-recipients"), `${pub}\n`);
  return {
    home, sources: [".config/ksiegowosc"], exclude: [".config/ksiegowosc/backup-age-key.txt"], dirs: [join(home, "bk")],
    rclone: [join(home, "cloud", "backups")], recipients: join(home, ".config/ksiegowosc/backup-age-recipients"), identity: key,
  };
}

test.skipIf(!haveTools)("catch-up copies what the remote lacks, the remote test opens it, prune keeps 7 days + months", () => {
  const c = setup();
  const name = backup(c, new Date("2026-12-07T22:00:00Z"));
  // Older packs on the local disk: a month start, a mid-month one, and one from last week.
  for (const s of ["20261101T010000Z", "20261115T010000Z", "20261203T010000Z"]) copyFileSync(join(c.dirs[0]!, name), join(c.dirs[0]!, n(s)));
  mkdirSync(c.rclone[0]!, { recursive: true });
  const now = new Date("2026-12-08T03:00:00Z");
  expect(catchUp(c, readdirSync(c.dirs[0]!), now)).toEqual([]);
  // The mid-month pack is older than 7 days and not a month start: the remote never needs it.
  expect(remoteNames(c.rclone[0]!)).toEqual([n("20261101T010000Z"), n("20261203T010000Z"), name]);
  const t = remoteTest(c, c.rclone[0]!);
  expect(t).toEqual({ name, same: true, files: 2, missing: 0 });
  copyFileSync(join(c.dirs[0]!, name), join(c.rclone[0]!, n("20261116T010000Z")));
  expect(pruneRemotes(c, now).map((p) => p.split("/").at(-1))).toEqual([n("20261116T010000Z")]);
});

test.skipIf(!haveTools)("a remote that fails gives an error, not a crash", () => {
  const c = setup();
  backup(c, new Date("2026-12-07T22:00:00Z"));
  c.rclone = ["no-such-remote-xyz:backups"];
  const errors = catchUp(c, readdirSync(c.dirs[0]!), new Date("2026-12-08T03:00:00Z"));
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain("no-such-remote-xyz");
});

test("addRemote keeps the rest of backup.json and adds once", () => {
  const f = join(mkdtempSync(join(tmpdir(), "bk-cfg-")), "backup.json");
  writeFileSync(f, '{"dirs":["/mnt/disk"]}');
  expect(addRemote(f, "example-gdrive:example-backups")).toBe(true);
  expect(addRemote(f, "example-gdrive:example-backups")).toBe(false);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ dirs: ["/mnt/disk"], rclone: ["example-gdrive:example-backups"] });
});

test("addRemote makes the config folder on a new PC", () => {
  const base = mkdtempSync(join(tmpdir(), "bk-cfg-"));
  const f = join(base, "no", "such", "backup.json");
  expect(addRemote(f, "r:x")).toBe(true);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ rclone: ["r:x"] });
  rmSync(base, { recursive: true, force: true });
});

test("gdrive: the env var, else backup.json, else the example", () => {
  const d = mkdtempSync(join(tmpdir(), "bk-gd-"));
  expect(gdrive(d, {})).toEqual({ name: "example-gdrive", path: "example-gdrive:example-backups" });
  writeFileSync(join(d, "backup.json"), "{}");
  expect(gdrive(d, {}).name).toBe("example-gdrive");
  writeFileSync(join(d, "backup.json"), '{"gdrive":"g:packs"}');
  expect(gdrive(d, {})).toEqual({ name: "g", path: "g:packs" });
  expect(gdrive(d, { KSIEGOWOSC_GDRIVE: "h:x" })).toEqual({ name: "h", path: "h:x" });
  rmSync(d, { recursive: true, force: true });
});
