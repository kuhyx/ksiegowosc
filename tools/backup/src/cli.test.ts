import { expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./cli";
import { PASS, fakeCli } from "./cli-fakes";
import { askHidden, bg, realCli } from "./cli-io";
import { gdrive } from "./offsite";
import { sh } from "./sh";

const { name: GDRIVE, path: GDRIVE_PATH } = gdrive("/nonexistent");
const haveTools = ["age", "age-keygen", "zstd", "age-plugin-batchpass"].every((t) => !!Bun.which(t));
const n = (s: string) => `${s}.tar.zst.age`;
const BK = "data/ksiegowosc-backups";

/** Books, the key and the timers (systemctl faked), and backup.json naming these remotes. */
async function ready(rclone: string[] = []) {
  const f = fakeCli();
  f.books();
  expect(await run(["init"], f.d)).toBe(0);
  if (rclone.length) f.put(".config/ksiegowosc/backup.json", JSON.stringify({ rclone }));
  return f;
}

test.skipIf(!haveTools)("init: the key once, the recipients, the timers; a failing age-keygen or systemctl stops it", async () => {
  const f = await ready();
  const cfg = join(f.home, ".config/ksiegowosc");
  expect(readFileSync(join(cfg, "backup-age-recipients"), "utf8")).toMatch(/^# age public keys.*\nage1\w+\n$/);
  const svc = readFileSync(join(f.home, ".config/systemd/user/ksiegowosc-backup.service"), "utf8");
  expect(svc).toContain(`${join(import.meta.dir, "cli.ts")} run\n`);
  expect(readFileSync(join(f.home, ".config/systemd/user/ksiegowosc-restore-test.timer"), "utf8")).toContain("OnCalendar=*-*-01 03:30");
  expect(f.calls.filter((c) => c[0] === "systemctl").map((c) => c[2])).toEqual(["daemon-reload", "enable"]);
  expect(f.text()).toContain("new key:");
  f.out.length = 0;
  expect(await run(["init"], f.d)).toBe(0);
  expect(f.text()).not.toContain("new key:");
  f.state.fail.systemctl = "no user bus";
  await expect(run(["init"], f.d)).rejects.toThrow("systemctl daemon-reload: no user bus");
  const g = fakeCli();
  g.state.fail["age-keygen"] = "boom";
  await expect(run(["init"], g.d)).rejects.toThrow("age-keygen failed: boom");
  f.done(), g.done();
});

test.skipIf(!haveTools)("run: a pack, the off-site copy, prune here and there; a failing remote exits 1", async () => {
  const f = await ready();
  const local = join(f.home, BK);
  mkdirSync(local, { recursive: true });
  for (const s of ["20200101T010000Z", "20200102T010000Z"]) writeFileSync(join(local, n(s)), "old");
  writeFileSync(join(local, "x.partial"), "half");
  expect(await run(["run"], f.d)).toBe(0); // no remote yet
  expect(readdirSync(local).sort()).toHaveLength(2);
  expect(f.text()).toContain(`pruned ${join(local, n("20200102T010000Z"))}`);

  f.put(".config/ksiegowosc/backup.json", JSON.stringify({ rclone: ["r:bk"] }));
  mkdirSync(f.at("r:bk"), { recursive: true });
  for (const s of ["20200101T010000Z", "20200102T010000Z"]) writeFileSync(join(f.at("r:bk"), n(s)), "old");
  f.out.length = 0;
  expect(await run(["run"], f.d)).toBe(0);
  expect(f.text()).toContain("off-site: r:bk ok");
  expect(f.text()).toContain(`pruned r:bk/${n("20200102T010000Z")}`);
  expect(readdirSync(f.at("r:bk")).sort()).toEqual(readdirSync(local).sort());

  f.state.fail.lsf = "no network";
  f.out.length = 0;
  expect(await run(["run"], f.d)).toBe(1);
  expect(f.text()).toContain("off-site: r:bk FAILED");
  expect(f.errs).toEqual(["off-site copy failed: r:bk: no network"]);
  f.done();
});

test.skipIf(!haveTools)("restore-test: no pack throws; the note for the gate; a file the pack lacks exits 1", async () => {
  const f = await ready();
  await expect(run(["restore-test"], f.d)).rejects.toThrow("no backup in");
  await run(["run"], f.d);
  expect(await run(["restore-test"], f.d)).toBe(0);
  const note = JSON.parse(readFileSync(join(f.home, ".local/share/ksiegowosc/restore-test.json"), "utf8"));
  expect(note).toMatchObject({ files: 3, missing: 0 });
  f.put(".config/ksiegowosc/tax.json", '{"taxOffice":"1471"}');
  f.put(".config/ksiegowosc/new.json", "{}");
  expect(await run(["restore-test"], f.d)).toBe(1);
  expect(f.text()).toContain("  missing: .config/ksiegowosc/new.json");
  expect(f.text()).toContain("  changed since the backup: .config/ksiegowosc/tax.json");
  f.done();
});

test.skipIf(!haveTools)("status: each folder and remote, an unreadable remote, the key copy note", async () => {
  const f = fakeCli();
  expect(await run(["status"], f.d)).toBe(0);
  expect(f.out).toEqual([`${join(f.home, BK)}: NO BACKUP`, "no off-site copy yet: run `ksiegowosc backup offsite` (Google Drive, one login)"]);
  f.books();
  await run(["init"], f.d);
  f.put(".config/ksiegowosc/backup.json", JSON.stringify({ rclone: ["r:bk", "gone:x"] }));
  mkdirSync(f.at("r:bk"), { recursive: true });
  writeFileSync(join(f.at("r:bk"), n("20261201T010000Z")), "x");
  f.out.length = 0;
  expect(await run(["status"], f.d)).toBe(0);
  expect(f.out[1]).toBe(`r:bk: ${n("20261201T010000Z")}`);
  expect(f.out[2]).toStartWith("gone:x: can't read it (");
  expect(f.out[3]).toContain("No passphrase copy yet");
  f.done();
});

test.skipIf(!haveTools)("restore-line and key-copy: the line, then a copy that holds it, then an older one", async () => {
  const f = fakeCli();
  await expect(run(["restore-line"], f.d)).rejects.toThrow("no key in");
  f.books();
  await run(["init"], f.d);
  f.out.length = 0;
  expect(await run(["restore-line"], f.d)).toBe(0);
  expect(f.out[2]).toStartWith("ksiegowosc1:");
  expect(f.text()).toContain("No passphrase copy yet");
  mkdirSync(join(f.home, BK), { recursive: true });
  f.state.answers = [PASS, PASS];
  expect(await run(["key-copy"], f.d)).toBe(0);
  expect(existsSync(join(f.home, BK, "restore-line.age"))).toBe(true);
  f.out.length = 0;
  await run(["restore-line"], f.d);
  expect(f.text()).toContain("The passphrase copy holds this line.");
  f.put(".config/ksiegowosc/gdrive-client.json", JSON.stringify({ client_id: "1-x", client_secret: "GOCSPX-made-up" }));
  await run(["restore-line"], f.d);
  expect(f.text()).toContain("holds an OLDER line");
  f.done();
});

test.skipIf(!haveTools)("offsite: links Google Drive, adds it, copies a fresh pack and opens it there", async () => {
  const f = await ready();
  const dl = join(f.home, "Downloads");
  mkdirSync(dl);
  writeFileSync(join(dl, "client_secret_1.json"), JSON.stringify({ installed: { client_id: "1-x", client_secret: "GOCSPX-made-up", redirect_uris: ["http://localhost"] } }));
  expect(await run(["offsite"], f.d)).toBe(0);
  expect(f.state.conf[GDRIVE]).toBeDefined();
  expect(f.text()).toContain(`added ${GDRIVE_PATH} to`);
  expect(f.text()).toMatch(/packs; newest \S+ matches the local one, opens with \d+ files, 0 missing/);
  expect(f.text()).toContain("ksiegowosc1:");
  expect(await run(["offsite", "nope"], f.d)).toBe(0); // not "name:path": Google Drive again
  expect(f.text()).toContain(`${GDRIVE_PATH} was already in`);

  f.state.fail.mkdir = "Drive API has not been used in project 1";
  await expect(run(["offsite"], f.d)).rejects.toThrow("the Drive API is off");
  f.state.fail.mkdir = "quota";
  await expect(run(["offsite"], f.d)).rejects.toThrow("quota");
  delete f.state.fail.mkdir;
  for (const x of readdirSync(f.at(GDRIVE_PATH))) rmSync(join(f.at(GDRIVE_PATH), x));
  f.state.fail.copyto = "upload failed";
  await expect(run(["offsite"], f.d)).rejects.toThrow("upload failed");
  f.done();
});

test("offsite with no Google client anywhere: the steps, the console tabs, then it waits for the JSON and gives up", async () => {
  const f = fakeCli();
  mkdirSync(join(f.home, "Downloads"));
  writeFileSync(join(f.home, "Downloads/client_secret_android.json"), JSON.stringify({ installed: { client_id: "android" } }));
  await expect(run(["offsite"], f.d)).rejects.toThrow("no client_secret_*.json came into ~/Downloads in an hour");
  expect(f.opened).toHaveLength(5);
  expect(f.text()).toContain("Google Drive needs a Google client of your own");
  f.done();
});

test.skipIf(!haveTools)("offsite to another remote: it must exist in rclone; an empty PC sends what it has, or nothing", async () => {
  const f = fakeCli();
  await expect(run(["offsite", "usb:bk"], f.d)).rejects.toThrow('no rclone remote "usb:bk"');
  f.state.conf.usb = { type: "local" };
  mkdirSync(join(f.home, ".config/ksiegowosc"), { recursive: true });
  expect(await run(["offsite", "usb:bk"], f.d)).toBe(0);
  expect(f.text()).toContain("No books on this PC yet");
  // A pack from elsewhere in the folder, the books not back yet: it goes off-site as it is.
  const g = await ready();
  await run(["run"], g.d);
  mkdirSync(join(f.home, BK), { recursive: true });
  for (const x of readdirSync(join(g.home, BK))) copyFileSync(join(g.home, BK, x), join(f.home, BK, x));
  copyFileSync(join(g.home, ".config/ksiegowosc/backup-age-key.txt"), join(f.home, ".config/ksiegowosc/backup-age-key.txt"));
  f.out.length = 0;
  expect(await run(["offsite", "usb:bk"], f.d)).toBe(0);
  expect(f.text()).toContain("was already in");
  expect(f.text()).toMatch(/usb:bk: 1 packs; newest \S+ matches the local one, opens with 3 files, 1 missing/);
  f.done(), g.done();
});

test.skipIf(!haveTools)("remote-test: none set up throws; the same pack passes; a lost file exits 1", async () => {
  const f = await ready();
  await expect(run(["remote-test"], f.d)).rejects.toThrow("no remote");
  f.put(".config/ksiegowosc/backup.json", JSON.stringify({ rclone: ["r:bk"] }));
  mkdirSync(f.at("r:bk"), { recursive: true });
  await run(["run"], f.d);
  expect(await run(["remote-test"], f.d)).toBe(0);
  expect(f.out.at(-1)).toMatch(/^r:bk: \S+ same as local; 4 files, 0 missing$/);
  const name = readdirSync(f.at("r:bk")).find((x) => x.endsWith(".age"))!;
  writeFileSync(join(f.home, BK, name), "not the same");
  f.put(".config/ksiegowosc/new.json", "{}");
  expect(await run(["remote-test"], f.d)).toBe(1);
  expect(f.out.at(-1)).toMatch(/DIFFERS from the local copy; 4 files, 1 missing$/);
  f.done();
});

test("an unknown command prints the usage and exits 2", async () => {
  const f = fakeCli();
  expect(await run(["what"], f.d)).toBe(2);
  expect(f.out[0]).toStartWith("usage: cli.ts init | run");
  f.done();
});

test("the real Cli: prompts and the browser go through the runner given", () => {
  const ran: string[][] = [], started: string[][] = [];
  let code = 0;
  const fake = (cmd: string[], o?: { tty?: boolean }) => (ran.push([...cmd, String(o?.tty)]), { code, out: " typed \n", err: "" });
  const d = realCli("/nowhere", fake, (cmd) => void started.push(cmd));
  expect(d.home).toBe("/nowhere");
  expect(d.askHidden("Key: ")).toBe("typed");
  expect(ran[0]!.slice(0, 2)).toEqual(["bash", "-c"]);
  expect(ran[0]!.at(-1)).toBe("true");
  expect(d.unlockByHand("/x/restore-line.age")).toBe("typed");
  expect(ran[1]).toEqual(["age", "-d", "/x/restore-line.age", "true"]);
  d.open("https://example.org/");
  expect(started).toEqual([["xdg-open", "https://example.org/"]]);
  code = 1;
  expect(() => askHidden("Key: ", fake)).toThrow("no terminal to read from");
  expect(() => d.unlockByHand("/x/y")).toThrow("did not open");
  bg(["true"]);
  expect(sh(["sh", "-c", "echo out; echo err >&2; exit 3"])).toEqual({ code: 3, out: "out\n", err: "err\n" });
});
