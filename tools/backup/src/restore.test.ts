import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BackupConfig, backup, defaultConfig, restoreTest } from "./backup";
import { gdrive } from "./offsite";
import { findClient, knownClientFiles, linkGoogle, loggedIn, parseRestoreLine, restoreLine } from "./remote-setup";
import { findPack, isEmpty, keyLooksLike, restore, saveKey, withLocalPack } from "./restore";

const { name: GDRIVE } = gdrive("/nonexistent");
const haveTools = ["age", "age-keygen", "zstd"].every((t) => !!Bun.which(t));

function cfg(home: string): BackupConfig {
  return {
    home, sources: [".local/share/ksiegowosc", ".config/ksiegowosc"], exclude: [".config/ksiegowosc/backup-age-key.txt"],
    dirs: [join(home, "bk")], rclone: [], recipients: join(home, ".config/ksiegowosc/backup-age-recipients"),
    identity: join(home, ".config/ksiegowosc/backup-age-key.txt"),
  };
}

test.skipIf(!haveTools)("a new PC: paste the key, the pack puts every file back; a differing file is moved aside, not lost", () => {
  const old = mkdtempSync(join(tmpdir(), "rs-old-")), a = cfg(old);
  mkdirSync(join(old, ".local/share/ksiegowosc/provider/2026-12-08"), { recursive: true });
  mkdirSync(join(old, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(join(old, ".local/share/ksiegowosc/provider/2026-12-08/invoices.json"), "[1]");
  writeFileSync(join(old, ".config/ksiegowosc/tax.json"), '{"a":1}');
  Bun.spawnSync(["age-keygen", "-o", a.identity], { stderr: "pipe" });
  const key = /AGE-SECRET-KEY-(?:PQ-)?1\S+/.exec(readFileSync(a.identity, "utf8"))![0];
  const pub = /public key: (age1\w+)/.exec(readFileSync(a.identity, "utf8"))![1]!;
  writeFileSync(a.recipients, `${pub}\n`);
  const pack = join(a.dirs[0]!, backup(a, new Date("2026-12-08T01:00:00Z")));

  const home = mkdtempSync(join(tmpdir(), "rs-new-")), b = cfg(home);
  expect(isEmpty(home)).toBe(true);
  expect(() => saveKey(b.identity, "AGE-SECRET-KEY-1nope")).toThrow("not an age key");
  expect(saveKey(b.identity, parseRestoreLine(restoreLine(key)).key)).toBe(pub);
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(join(home, ".config/ksiegowosc/tax.json"), '{"a":2}');
  const r = restore(b, pack, new Date("2026-12-09T10:00:00Z"));
  expect(r).toMatchObject({ files: 3, same: 0, replaced: 1 });
  expect(readFileSync(join(home, ".config/ksiegowosc/tax.json"), "utf8")).toBe('{"a":1}');
  expect(readFileSync(join(r.aside!, ".config/ksiegowosc/tax.json"), "utf8")).toBe('{"a":2}');
  expect(isEmpty(home)).toBe(false);
  expect(restoreTest(b, pack)).toEqual({ files: 3, missing: [], changed: [] });
  expect(restore(b, pack)).toMatchObject({ same: 3, replaced: 0, aside: undefined });
  expect(findPack(b, [], [a.dirs[0]!])?.local).toBe(pack);
});

test.skipIf(!haveTools)("a file of another app, named in backup.json, goes in the pack and comes back on a PC that has no such list yet", () => {
  const old = mkdtempSync(join(tmpdir(), "rs-more-")), cfgDir = join(old, ".config/ksiegowosc");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(join(old, ".local/share/other-app"), { recursive: true });
  writeFileSync(join(old, ".local/share/other-app/plan.json"), '{"goal":1}');
  writeFileSync(join(old, ".local/share/other-app/big.bin"), "not named, so not packed");
  writeFileSync(join(cfgDir, "backup.json"), JSON.stringify({ sources: [".local/share/other-app/plan.json"] }));
  const a = defaultConfig(old);
  Bun.spawnSync(["age-keygen", "-o", a.identity], { stderr: "pipe" });
  writeFileSync(a.recipients, `${/public key: (age1\w+)/.exec(readFileSync(a.identity, "utf8"))![1]!}\n`);
  const pack = join(a.dirs[0]!, backup(a, new Date("2026-12-30T01:00:00Z")));

  const home = mkdtempSync(join(tmpdir(), "rs-more-new-"));
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(defaultConfig(home).identity, readFileSync(a.identity));
  expect(restore(defaultConfig(home), pack)).toMatchObject({ files: 3, replaced: 0 }); // plan.json, backup.json, recipients
  expect(readFileSync(join(home, ".local/share/other-app/plan.json"), "utf8")).toBe('{"goal":1}');
  expect(existsSync(join(home, ".local/share/other-app/big.bin"))).toBe(false);
});

test("the restore line carries the key and the Google client; a bare key works too", () => {
  const k = "AGE-SECRET-KEY-1" + "Q".repeat(58);
  const line = restoreLine(k, { client_id: "1-x.apps.googleusercontent.com", client_secret: "GOCSPX-abc" });
  expect(line.startsWith("ksiegowosc1:")).toBe(true);
  expect(line.includes("GOCSPX")).toBe(false);
  expect(parseRestoreLine(line)).toEqual({ key: k, client: { client_id: "1-x.apps.googleusercontent.com", client_secret: "GOCSPX-abc" } });
  expect(parseRestoreLine(` ${k}\n`)).toEqual({ key: k });
});

test("the Google link: newest client JSON in Downloads, the half-made remote removed, secret asked when the JSON lacks it", () => {
  const dir = mkdtempSync(join(tmpdir(), "rs-dl-")), cfgDir = mkdtempSync(join(tmpdir(), "rs-cfg-"));
  const put = (n: string, v: object, t: number) => (writeFileSync(join(dir, n), JSON.stringify(v)), utimesSync(join(dir, n), t, t));
  const uris = ["http://localhost"];
  put("client_secret_old.json", { installed: { client_id: "old", client_secret: "s-old-1234567", redirect_uris: uris } }, 1000);
  put("client_secret_new.json", { installed: { client_id: "new", project_id: "ksiegowosc", redirect_uris: uris } }, 2000);
  put("client_secret_android.json", { installed: { client_id: "android", project_id: "example-project" } }, 3000); // no redirect_uris
  expect(findClient(dir)).toEqual({ client_id: "new", client_secret: undefined, project: "ksiegowosc" });
  let conf: Record<string, Record<string, string>> = { [GDRIVE]: { type: "drive", scope: "drive.file" } };
  const calls: string[][] = [];
  const run = (args: string[]) => {
    calls.push(args);
    if (args[0] === "config" && args[1] === "dump") return JSON.stringify(conf);
    if (args[1] === "delete") conf = {};
    if (args[1] === "create") conf = { [GDRIVE]: { type: "drive", token: "{}" } };
    return "";
  };
  const said: string[] = [];
  const io = { say: (s: string) => said.push(s), askHidden: () => "GOCSPX-secret-123", open: () => {}, sleep: () => {} };
  expect(loggedIn(conf[GDRIVE])).toBe(false);
  const c = linkGoogle(cfgDir, dir, io, run);
  expect(c).toEqual({ client_id: "new", client_secret: "GOCSPX-secret-123", project: "ksiegowosc" });
  expect(calls.map((x) => x.slice(0, 2).join(" "))).toEqual(["config dump", "config delete", "config create", "config dump"]);
  expect(calls[2]).toContain("client_id=new");
  expect(said.join("\n")).toContain("https://console.cloud.google.com/auth/clients/new?project=ksiegowosc");
  expect(JSON.parse(readFileSync(join(cfgDir, "gdrive-client.json"), "utf8")).client_secret).toBe("GOCSPX-secret-123");
  expect(linkGoogle(cfgDir, dir, io, run)?.client_id).toBe("new"); // linked: nothing more happens
  expect(calls.length).toBe(5);
  expect(existsSync(join(cfgDir, "gdrive-client.json"))).toBe(true);
});

test("the Google link reuses a Desktop client another app keeps (with its secret) before a secretless one in Downloads", () => {
  const dir = mkdtempSync(join(tmpdir(), "rs-dl-")), cfgDir = mkdtempSync(join(tmpdir(), "rs-cfg-")), other = mkdtempSync(join(tmpdir(), "rs-k-"));
  const uris = ["http://localhost"];
  writeFileSync(join(dir, "client_secret_x.json"), JSON.stringify({ installed: { client_id: "nosecret", redirect_uris: uris } }));
  const kept = join(other, "desktop_client.json");
  writeFileSync(kept, JSON.stringify({ installed: { client_id: "kept", client_secret: "GOCSPX-kept-123", project_id: "example-project", redirect_uris: uris } }));
  let conf: Record<string, Record<string, string>> = {};
  const run = (args: string[]) => {
    if (args[1] === "dump") return JSON.stringify(conf);
    if (args[1] === "create") conf = { [GDRIVE]: { type: "drive", token: "{}" } };
    return "";
  };
  const io = { say: () => {}, askHidden: () => { throw new Error("must not ask"); }, open: () => {}, sleep: () => {} };
  expect(linkGoogle(cfgDir, dir, io, run, undefined, [join(other, "missing.json"), kept])).toEqual({ client_id: "kept", client_secret: "GOCSPX-kept-123", project: "example-project" });
});

test("findPack: the newest pack wins, a local one over a remote of the same name, a remote that fails is skipped", () => {
  const home = mkdtempSync(join(tmpdir(), "rs-fp-")), c = cfg(home), n = (s: string) => `${s}.tar.zst.age`;
  mkdirSync(c.dirs[0]!);
  writeFileSync(join(c.dirs[0]!, n("20261201T010000Z")), "local");
  const lists: Record<string, string> = { "a:x": `${n("20261130T010000Z")}\n`, "b:y": `${n("20261201T010000Z")}\nnotes.txt\n`, "c:z": "" };
  const run = (args: string[]) => {
    if (!(args[2]! in lists)) throw new Error("not found");
    return lists[args[2]!]!;
  };
  expect(findPack(c, ["gone:", "c:z", "a:x", "b:y"], [], run)).toEqual({ where: c.dirs[0]!, name: n("20261201T010000Z"), local: join(c.dirs[0]!, n("20261201T010000Z")) });
  expect(findPack({ ...c, dirs: [] }, ["b:y", "a:x"], [], run)).toEqual({ where: "b:y", name: n("20261201T010000Z") });
  expect(findPack({ ...c, dirs: [] }, ["gone:"], [], run)).toBeUndefined();
  expect(keyLooksLike(c.identity)).toBe(false);
  rmSync(home, { recursive: true, force: true });
});

test("withLocalPack: a local pack is used where it is; a remote one comes down to a temp file, gone after; an empty one stops", () => {
  expect(withLocalPack({ where: "/d", name: "p", local: "/d/p" }, (f) => f)).toBe("/d/p");
  const calls: string[][] = [];
  let body = "pack bytes", kept = "";
  const run = (args: string[]) => (calls.push(args), writeFileSync(args[2]!, body), "");
  expect(withLocalPack({ where: "r:bk/", name: "p.age" }, (f) => ((kept = f), readFileSync(f, "utf8")), run)).toBe("pack bytes");
  expect(calls[0]).toEqual(["copyto", "r:bk/p.age", kept]);
  expect(existsSync(kept)).toBe(false);
  body = "";
  expect(() => withLocalPack({ where: "r:bk", name: "p.age" }, () => 1, run)).toThrow("p.age came down empty");
});

test("knownClientFiles: the paths backup.json lists under home, none without it", () => {
  const home = mkdtempSync(join(tmpdir(), "rs-kc-"));
  expect(knownClientFiles(home)).toEqual([]);
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  writeFileSync(join(home, ".config/ksiegowosc/backup.json"), "{}");
  expect(knownClientFiles(home)).toEqual([]);
  writeFileSync(join(home, ".config/ksiegowosc/backup.json"), '{"googleClientFiles":[".config/x/client.json"]}');
  expect(knownClientFiles(home)).toEqual([join(home, ".config/x/client.json")]);
  rmSync(home, { recursive: true, force: true });
});
