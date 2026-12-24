import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backup, defaultConfig } from "./backup";
import { run } from "./cli";
import { PASS, fakeCli } from "./cli-fakes";
import { currentLine } from "./cli-io";
import { KEY_COPY, lock } from "./key-copy";
import { gdrive } from "./offsite";

const { name: GDRIVE, path: GDRIVE_PATH } = gdrive("/nonexistent");
const haveTools = ["age", "age-keygen", "zstd", "age-plugin-batchpass"].every((t) => !!Bun.which(t));
const CLIENT = { client_id: "1-x.apps.googleusercontent.com", client_secret: "GOCSPX-made-up" };

/** The old PC: books, a key, backup.json; returns its pack (made now) and its restore line. */
async function oldPc(extra: Record<string, string> = {}) {
  const f = fakeCli();
  f.books();
  for (const [rel, body] of Object.entries(extra)) f.put(rel, body);
  await run(["init"], f.d);
  const c = defaultConfig(f.home);
  const pack = join(c.dirs[0]!, backup(c));
  return { f, pack, line: currentLine(f.d, c) };
}

test.skipIf(!haveTools)("a new PC: the line pasted, no pack here, so Google Drive is linked and the pack comes from there", async () => {
  const a = await oldPc({ ".config/ksiegowosc/gdrive-client.json": JSON.stringify(CLIENT), ".config/ksiegowosc/backup.json": JSON.stringify({ rclone: [GDRIVE_PATH] }) });
  const b = fakeCli();
  // The folder has a name this new PC does not know: the pack there is found all the same.
  const drive = b.at(`${GDRIVE}:my-packs`);
  mkdirSync(drive, { recursive: true });
  writeFileSync(join(drive, "20260101T000000Z.tar.zst.age"), "an old pack");
  copyFileSync(a.pack, join(drive, a.pack.split("/").at(-1)!));
  b.state.answers = [a.line];
  expect(await run(["restore"], b.d)).toBe(0);
  expect(b.text()).toContain("getting it from Google Drive");
  expect(b.calls.find((c) => c[1] === "create")).toContain(`client_id=${CLIENT.client_id}`); // the client from the line: no questions
  expect(b.text()).toMatch(/restoring \S+ from example-gdrive:my-packs/);
  expect(b.text()).toContain("check: 5 files in the pack, 0 differ");
  expect(b.text()).toContain("The books are back.");
  expect(readFileSync(join(b.home, ".local/share/ksiegowosc/provider/invoices.json"), "utf8")).toContain("FV-TEST-1");
  expect(b.calls.filter((c) => c[1] === "create")).toHaveLength(1); // linked once, not again after
  await expect(run(["restore"], b.d)).rejects.toThrow("this PC has books already");
  a.f.done(), b.done();
});

test.skipIf(!haveTools)("a pack on a USB disk, the passphrase copy instead of the line; then Drive is linked as backup.json says", async () => {
  const a = await oldPc({ ".config/ksiegowosc/backup.json": JSON.stringify({ rclone: [GDRIVE_PATH] }) });
  const b = fakeCli(), usb = join(b.media, "USBDISK");
  mkdirSync(join(usb, "ksiegowosc-backups"), { recursive: true });
  copyFileSync(a.pack, join(usb, "ksiegowosc-backups", a.pack.split("/").at(-1)!));
  writeFileSync(join(usb, KEY_COPY), lock(a.line, PASS, "10"));
  mkdirSync(join(b.home, "Downloads"));
  writeFileSync(join(b.home, "Downloads/client_secret_1.json"), JSON.stringify({ installed: { ...CLIENT, redirect_uris: ["http://localhost"] } }));
  b.d.which = () => "/usr/bin/age-plugin-batchpass";
  b.state.answers = ["", PASS];
  expect(await run(["restore"], b.d)).toBe(0);
  expect(b.text()).toContain(`opening ${join(usb, KEY_COPY)}`);
  expect(b.text()).toContain(`from ${join(usb, "ksiegowosc-backups")}`);
  expect(b.state.conf[GDRIVE]?.token).toBeDefined();
  a.f.done(), b.done();
});

test.skipIf(!haveTools)("no line and no passphrase copy stops; plain age opens the copy when the plugin is missing", async () => {
  const a = await oldPc();
  const b = fakeCli();
  await expect(run(["restore"], b.d)).rejects.toThrow(`no ${KEY_COPY} in`);
  mkdirSync(join(b.home, "Downloads"));
  writeFileSync(join(b.home, "Downloads", KEY_COPY), "locked");
  copyFileSync(a.pack, join(b.home, "Downloads", a.pack.split("/").at(-1)!));
  b.state.byHand = a.line;
  expect(await run(["restore"], b.d)).toBe(0);
  expect(b.text()).toContain(`from ${join(b.home, "Downloads")}`);
  a.f.done(), b.done();
});

test.skipIf(!haveTools)("--force with a pack, a folder or a remote named; a file that differs here is set aside", async () => {
  const a = await oldPc();
  const b = fakeCli();
  b.books('{"taxOffice":"9999"}');
  mkdirSync(join(b.home, ".config/ksiegowosc"), { recursive: true });
  copyFileSync(a.f.d.home + "/.config/ksiegowosc/backup-age-key.txt", join(b.home, ".config/ksiegowosc/backup-age-key.txt"));
  expect(await run(["restore", "--force", a.pack], b.d)).toBe(0);
  expect(b.text()).toMatch(/1 files that differed here were moved to \S+ksiegowosc-before-restore/);
  expect(readFileSync(join(b.home, ".config/ksiegowosc/tax.json"), "utf8")).toBe('{"taxOffice":"0202"}');
  b.out.length = 0;
  expect(await run(["restore", "--force", join(a.f.home, "data/ksiegowosc-backups")], b.d)).toBe(0);
  expect(b.text()).not.toContain("moved to");
  mkdirSync(b.at("r:bk"), { recursive: true });
  copyFileSync(a.pack, join(b.at("r:bk"), a.pack.split("/").at(-1)!));
  expect(await run(["restore", "r:bk", "--force"], b.d)).toBe(0);
  expect(b.text()).toContain("from r:bk");
  await expect(run(["restore", "--force", b.media], b.d)).rejects.toThrow("no backup pack found");
  a.f.done(), b.done();
});

test.skipIf(!haveTools)("a file that still differs after the restore (a dangling link here) exits 1, timers untouched", async () => {
  const a = await oldPc({ ".config/ksiegowosc/x.json": "X", ".config/ksiegowosc/y.json": "Y" });
  const b = fakeCli();
  b.books();
  mkdirSync(join(b.home, ".config/ksiegowosc"), { recursive: true });
  copyFileSync(a.f.d.home + "/.config/ksiegowosc/backup-age-key.txt", join(b.home, ".config/ksiegowosc/backup-age-key.txt"));
  symlinkSync("y.json", join(b.home, ".config/ksiegowosc/x.json"));
  expect(await run(["restore", "--force", a.pack], b.d)).toBe(1);
  expect(b.text()).toMatch(/check: \d+ files in the pack, 1 differ/);
  expect(b.calls.some((c) => c[0] === "systemctl")).toBe(false);
  a.f.done(), b.done();
});
