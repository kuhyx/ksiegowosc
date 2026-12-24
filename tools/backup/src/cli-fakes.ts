// Test help for cli.test.ts and restore-cmd.test.ts: a Cli whose home, USB disk and "cloud" are temp folders.
// The fake rclone keeps a remote "name:path" in <root>/cloud/name/path and never runs rclone; systemctl is never
// run either. age-keygen runs for real, into the temp home.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Cli } from "./cli-io";
import type { Rclone } from "./offsite";
import { type Sh, sh } from "./sh";

export const PASS = "kot pije mleko pod mostem";

export function fakeCli() {
  const root = mkdtempSync(join(tmpdir(), "bk-cli-"));
  const home = join(root, "home"), cloud = join(root, "cloud"), media = join(root, "media");
  mkdirSync(home);
  const out: string[] = [], errs: string[] = [], calls: string[][] = [], opened: string[] = [];
  const state = { conf: {} as Record<string, Record<string, string>>, fail: {} as Record<string, string>, answers: [] as string[], byHand: "" };
  const at = (p: string) => (/^[\w-]+:/.test(p) ? join(cloud, p.replace(":", "/")) : p);
  const rclone: Rclone = (args) => {
    calls.push(args);
    if (state.fail[args[0]!]) throw new Error(state.fail[args[0]!]);
    const [cmd, a = "", b = ""] = args;
    if (cmd === "config" && a === "dump") return JSON.stringify(state.conf);
    if (cmd === "config" && a === "create") state.conf[b] = { type: "drive", token: "{}" };
    if (cmd === "config" && a === "delete") delete state.conf[b];
    if (cmd === "listremotes") return Object.keys(state.conf).map((n) => `${n}:\n`).join("");
    if (cmd === "lsf") return readdirSync(at(b), { recursive: a === "-R" }).join("\n"); // throws when the folder is not there, like rclone
    if (cmd === "copyto") (mkdirSync(dirname(at(b)), { recursive: true }), copyFileSync(at(a), at(b)));
    if (cmd === "mkdir") mkdirSync(at(a), { recursive: true });
    if (cmd === "deletefile") rmSync(at(a));
    return "";
  };
  const fakeSh: Sh = (cmd, o) => {
    calls.push(cmd);
    if (state.fail[cmd[0]!]) return { code: 1, out: "", err: state.fail[cmd[0]!]! };
    return cmd[0] === "systemctl" ? { code: 0, out: "", err: "" } : sh(cmd, o);
  };
  const d: Cli = {
    home, log: (s) => out.push(s), error: (s) => errs.push(s), rclone, sh: fakeSh,
    askHidden: () => state.answers.shift() ?? "", open: (u) => opened.push(u), sleep: () => {},
    unlockByHand: () => state.byHand, which: () => null, media, work: "10",
  };
  /** A few made-up books in the home folder. */
  const books = (tax = '{"taxOffice":"0202"}') => {
    mkdirSync(join(home, ".local/share/ksiegowosc/provider"), { recursive: true });
    mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
    writeFileSync(join(home, ".local/share/ksiegowosc/provider/invoices.json"), '[{"number":"FV-TEST-1"}]');
    writeFileSync(join(home, ".config/ksiegowosc/tax.json"), tax);
  };
  const put = (rel: string, body: string) => (mkdirSync(dirname(join(home, rel)), { recursive: true }), writeFileSync(join(home, rel), body));
  const text = () => out.join("\n");
  return { d, root, home, cloud, media, out, errs, calls, opened, state, books, put, text, at, done: () => rmSync(root, { recursive: true, force: true }) };
}
