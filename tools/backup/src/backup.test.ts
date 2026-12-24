import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BackupConfig, backup, latest, readRecipients, restoreTest, toPrune } from "./backup";

const haveTools = !!Bun.which("age") && !!Bun.which("age-keygen") && !!Bun.which("zstd");

function setup() {
  const home = mkdtempSync(join(tmpdir(), "bk-home-"));
  mkdirSync(join(home, ".local/share/ksiegowosc/provider"), { recursive: true });
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(join(home, ".local/share/ksiegowosc/provider/invoices.json"), '[{"number":"SECRET-INVOICE-1"}]');
  writeFileSync(join(home, ".config/ksiegowosc/tax.json"), '{"taxOffice":"0202"}');
  const key = join(home, ".config/ksiegowosc/backup-age-key.txt");
  Bun.spawnSync(["age-keygen", "-o", key], { stderr: "pipe" });
  const pub = /public key: (age1\w+)/.exec(readFileSync(key, "utf8"))![1]!;
  writeFileSync(join(home, ".config/ksiegowosc/backup-age-recipients"), `# test\n${pub}\n`);
  const c: BackupConfig = {
    home, sources: [".local/share/ksiegowosc", ".config/ksiegowosc"],
    exclude: [".config/ksiegowosc/backup-age-key.txt"], dirs: [join(home, "bk1"), join(home, "bk2")], rclone: [],
    recipients: join(home, ".config/ksiegowosc/backup-age-recipients"), identity: key,
  };
  return c;
}

test.skipIf(!haveTools)("backup is ciphertext in each dir, and a restore gives back every file but the key", () => {
  const c = setup();
  const name = backup(c, new Date("2026-12-07T22:00:00Z"));
  expect(name).toBe("20261207T220000Z.tar.zst.age");
  for (const d of c.dirs) expect(readdirSync(d)).toEqual([name]);
  const bytes = readFileSync(join(c.dirs[1]!, name));
  expect(bytes.subarray(0, 21).toString()).toBe("age-encryption.org/v1");
  expect(bytes.includes("SECRET-INVOICE-1")).toBe(false);
  const r = restoreTest(c, join(c.dirs[0]!, latest(c.dirs[0]!)!));
  expect(r).toEqual({ files: 3, missing: [], changed: [] }); // invoices, tax.json, recipients; not the private key
  writeFileSync(join(c.home, ".config/ksiegowosc/tax.json"), '{"taxOffice":"1471"}');
  expect(restoreTest(c, join(c.dirs[0]!, name)).changed).toEqual([".config/ksiegowosc/tax.json"]);
});

test("a private key in the recipients file is refused", () => {
  const d = mkdtempSync(join(tmpdir(), "bk-r-"));
  writeFileSync(join(d, "r"), "AGE-SECRET-KEY-1QQQ\n");
  expect(() => readRecipients(join(d, "r"))).toThrow(/PRIVATE/);
  writeFileSync(join(d, "r"), "# nothing\n");
  expect(() => readRecipients(join(d, "r"))).toThrow(/no valid/);
});

test("prune keeps the last 60 days and the first backup of each month", () => {
  const n = (s: string) => `${s}.tar.zst.age`;
  const names = [n("20260601T010000Z"), n("20260602T010000Z"), n("20260701T010000Z"), n("20260715T010000Z"),
    n("20261101T010000Z"), n("20261120T010000Z"), "notes.txt", n("20261207T010000Z")];
  expect(toPrune(names, new Date("2026-12-07T12:00:00Z"))).toEqual([n("20260602T010000Z"), n("20260715T010000Z")]);
});
