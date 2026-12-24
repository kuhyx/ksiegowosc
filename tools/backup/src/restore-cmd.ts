// `ksiegowosc backup restore [pack|folder|remote:path]` (docs/backup.md): a new PC. Paste the restore line (or
// open the passphrase copy), find the newest pack here, on a USB disk or on Google Drive, put the books back,
// check them, and turn the nightly backup on again. Returns the exit code.
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { type BackupConfig, defaultConfig, restoreTest } from "./backup";
import { type Cli, cfgDir, downloads, init, io, lineFromKeyCopy } from "./cli-io";
import { gdrive } from "./offsite";
import { type Client, knownClientFiles, linkGoogle, loggedIn, parseRestoreLine, remotes, saveClient } from "./remote-setup";
import { type Source, driveFolder, findPack, isEmpty, keyLooksLike, restore, saveKey, withLocalPack } from "./restore";

export function restoreCmd(args: string[], d: Cli, c: BackupConfig): number {
  const CFG = cfgDir(d), DOWNLOADS = downloads(d), home = d.home;
  const arg = args.find((a) => !a.startsWith("--"));
  if (!isEmpty(home) && !args.includes("--force"))
    throw new Error("this PC has books already: a restore would swap newer files for the pack's (they'd be kept aside). Add --force to do it anyway");
  const media = existsSync(d.media) ? readdirSync(d.media).flatMap((x) => {
    const m = join(d.media, x);
    return [m, join(m, "ksiegowosc-backups")];
  }) : [];
  let client: Client | undefined;
  if (!keyLooksLike(c.identity)) {
    const raw = d.askHidden("Paste the restore line from your password manager (hidden; Enter alone = use the passphrase copy): ");
    const p = parseRestoreLine(raw || lineFromKeyCopy(d, [...c.dirs, DOWNLOADS, ...media]));
    d.log(`key ok, public key ${saveKey(c.identity, p.key)}`);
    client = p.client;
    if (client) (mkdirSync(CFG, { recursive: true, mode: 0o700 }), saveClient(join(CFG, "gdrive-client.json"), client));
  }
  const googleOk = () => loggedIn(remotes(d.rclone)[gdrive(CFG).name]);
  const remoteList = () => [...new Set([...c.rclone, ...(googleOk() ? [gdrive(CFG).path] : [])])];
  let src: Source | undefined;
  if (arg && arg.includes(":")) src = findPack({ ...c, dirs: [] }, [arg], [], d.rclone);
  else if (arg) src = existsSync(arg) && statSync(arg).isFile() ? { where: dirname(arg), name: basename(arg), local: resolve(arg) } : findPack({ ...c, dirs: [] }, [], [arg], d.rclone);
  else {
    src = findPack(c, remoteList(), [DOWNLOADS, ...media], d.rclone);
    if (!src) {
      d.log("No pack on this PC, in ~/Downloads or on a USB disk: getting it from Google Drive.");
      linkGoogle(CFG, DOWNLOADS, io(d), d.rclone, client, knownClientFiles(home));
      const { name, path } = gdrive(CFG);
      src = findPack(c, [driveFolder(name, d.rclone) ?? path], [], d.rclone);
    }
  }
  if (!src) throw new Error("no backup pack found");
  d.log(`restoring ${src.name} from ${src.where}`);
  const { r, t } = withLocalPack(src, (f) => ({ r: restore(c, f), t: restoreTest(defaultConfig(home), f) }), d.rclone);
  d.log(`${r.files} files: ${r.files - r.same} put back, ${r.same} already the same`);
  if (r.aside) d.log(`${r.replaced} files that differed here were moved to ${r.aside} (nothing was deleted)`);
  d.log(`check: ${t.files} files in the pack, ${t.changed.length} differ from what is here now`);
  if (t.changed.length) return 1;
  // The restored backup.json names Google Drive: link it on this PC too, so the nightly copy goes on.
  if (defaultConfig(home).rclone.includes(gdrive(CFG).path) && !googleOk()) linkGoogle(CFG, DOWNLOADS, io(d), d.rclone, client, knownClientFiles(home));
  init(d, c);
  d.log("The books are back. The nightly backup is on again.");
  return 0;
}
