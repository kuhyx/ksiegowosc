// The checker on throwaway git repos and a made-up private folder: what goes through, and what each way out refuses.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gitleaks, realIo, run, type Io } from "./cli";
import { git } from "./git";

const top = mkdtempSync(join(tmpdir(), "privacy-cli-"));
afterAll(() => rmSync(top, { recursive: true }));
const REAL = "9876543219", MAIL = "1+me@users.noreply.github.com";
let n = 0, cwd = "", home = "", said: string[] = [];
const g = (...a: string[]) => git(cwd, a).toString().trim();
const put = (path: string, body: string | Uint8Array) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), body); };
const commit = (message: string) => { g("add", "-A"); g("commit", "-q", "--allow-empty", "-m", message); return g("rev-parse", "HEAD"); };
const priv = (more = {}) => writeFileSync(join(home, ".config/ksiegowosc/privacy.json"), JSON.stringify(more));
const go = (args: string[], stdin = "", leaks: Io["leaks"] = () => []) => {
  said = [];
  return run(args, { cwd, home, stdin: async () => stdin, say: (l) => said.push(l), leaks });
};
const ZERO = "0".repeat(40);
const push = (sha: string, there = ZERO, ref = "refs/heads/main") => go(["push", "origin"], `refs/heads/x ${sha} ${ref} ${there}\n`);

beforeEach(() => {
  cwd = join(top, `repo${n}`); home = join(top, `home${n++}`);
  mkdirSync(join(home, ".config/ksiegowosc"), { recursive: true });
  mkdirSync(cwd);
  writeFileSync(join(home, ".config/ksiegowosc/company.json"), JSON.stringify({ nip: REAL }));
  g("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "me"], ["user.email", MAIL], ["core.hooksPath", "/dev/null"], ["commit.gpgsign", "false"]] as const) g("config", k, v);
  put("a.txt", "clean\n");
});

test("staged: only what the commit takes, its file names and who signs it", async () => {
  g("add", "a.txt");
  put("b.txt", `not staged ${REAL}`);
  expect(await go(["staged"])).toBe(0);
  put("a.txt", `one\nnip ${REAL}\n`);
  g("add", "a.txt");
  expect(await go(["staged"])).toBe(1);
  expect(said[0]).toBe("a.txt:2: REAL number 9…9 (10)");
  expect(said.join("\n")).not.toContain(REAL);
  put("a.txt", "clean\n");
  put(`scan-${REAL}.txt`, "");
  rmSync(join(cwd, "b.txt"));
  g("add", "-A");
  g("config", "user.email", "ala@firma.test");
  expect(await go(["staged"])).toBe(1);
  expect(said.slice(0, 3)).toEqual(["file name:1: REAL number 9…9 (10)", "author: REAL commit email a…t (14)", "committer: REAL commit email a…t (14)"]);
});

test("message: the text git keeps, not its remarks or the diff below the cut", async () => {
  put("MSG", `Fix it\n# on ${REAL}\n# ------------------------ >8 ------------------------\n${REAL}\n`);
  expect(await go(["message", "MSG"])).toBe(0);
  put("MSG", `Pay ${REAL}\n`);
  expect(await go(["message", join(cwd, "MSG")])).toBe(1);
  expect(said[0]).toStartWith("message:1: REAL number");
});

test("push: every commit the remote lacks, also a value a later commit took out", async () => {
  const one = commit("one");
  expect(await push(one)).toBe(0);
  g("update-ref", "refs/remotes/origin/main", one);
  put("a.txt", REAL);
  const bad = commit("two");
  put("a.txt", "clean again\n");
  const two = commit("three");
  expect(await push(two)).toBe(1);
  expect(said[0]).toStartWith("a.txt:1: REAL");
  expect(await push(two, bad)).toBe(0); // the remote has the bad one already
  expect(await push(two, "1".repeat(40))).toBe(1); // a commit there that this PC does not know
  expect(await push(one, one)).toBe(0); // nothing new
  expect(await push(ZERO, two)).toBe(0); // a branch taken away
});

test("push: messages, branch names, tags and authors are public too", async () => {
  const ok = commit("one");
  expect(await push(ok, ZERO, `refs/heads/nip-${REAL}`)).toBe(1);
  expect(said[0]).toStartWith("branch name:1: REAL");
  g("tag", "-a", "v1", "-m", `for ${REAL}`);
  expect(await push(g("rev-parse", "v1"), ZERO, "refs/tags/v1")).toBe(1);
  expect(said[0]).toStartWith("tag refs/tags/v1:");
  expect(await push(commit(`two ${REAL}`), ok)).toBe(1);
  expect(said[0]).toStartWith("message of ");
  g("config", "user.email", "ala@firma.test");
  expect(await push(commit("three"), g("rev-parse", "HEAD~1"))).toBe(1);
  expect(said[0]).toStartWith("author of ");
});

test("push: never a commit listed as never", async () => {
  const old = commit("old"), tip = commit("newer");
  priv({ never: [old, "2".repeat(40)] });
  expect(await push(tip)).toBe(1);
  expect(said).toEqual(["refused: refs/heads/main holds a commit that must not be pushed. Put your commits on the present main"]);
});

test("tree reads the disk, history every commit; a new picture must be listed; submodules and gone files are skipped", async () => {
  commit("one");
  put("new.txt", REAL);
  expect(await go(["tree"])).toBe(1);
  expect(await go(["history"])).toBe(0);
  put("new.txt", "x");
  put("p.png", new Uint8Array([137, 80, 0, 1]));
  g("update-index", "--add", "--cacheinfo", `160000,${g("rev-parse", "HEAD")},sub`);
  expect(await go(["tree"])).toBe(1);
  const sum = /^p\.png: binary (\w{64})$/.exec(said[0]!)![1]!;
  expect(await go(["allow", "binary", sum])).toBe(0);
  expect(await go(["tree"])).toBe(0);
  g("add", "-A");
  g("commit", "-q", "-m", "two");
  expect(await go(["history"])).toBe(0);
});

test("allow lists an invented value, sorted under the remarks; a real one never", async () => {
  expect(await go(["allow", "nip", REAL])).toBe(1);
  expect(existsSync(join(cwd, "tools/privacy/known.txt"))).toBe(false);
  put("tools/privacy/known.txt", "# remark\nuuid b\n");
  expect(await go(["allow", "amount", "1234"])).toBe(0);
  expect(readFileSync(join(cwd, "tools/privacy/known.txt"), "utf8")).toBe("# remark\namount 1234\nuuid b\n");
});

test("no private folder refuses, unless --no-live says the PC has none; a wrong call gets the help", async () => {
  rmSync(join(home, ".config"), { recursive: true });
  expect(await go(["tree"])).toBe(1);
  expect(said[0]).toStartWith("refused: no private folder");
  expect(await go(["tree", "--no-live"])).toBe(0);
  put("a.txt", `mail ala@${"firma.pl"}`);
  expect(await go(["tree", "--no-live"])).toBe(1);
  expect(await go(["--no-live", "what"])).toBe(2);
  expect(said[0]).toStartWith("privacy staged | ");
});

test("a long list is cut, a key gitleaks knows refuses", async () => {
  put("a.txt", Array.from({ length: 50 }, () => REAL).join("\n"));
  expect(await go(["tree"])).toBe(1);
  expect(said[40]).toBe("and 10 more");
  put("a.txt", "x\ny\n");
  put("b.txt", "x\nmade-up-key\n");
  // The texts it gets: a.txt (3 lines, the last one blank), its name, then b.txt.
  const leaks: Io["leaks"] = (text) => [{ line: text.split("\n").indexOf("made-up-key") + 1, value: "made-up-key" }];
  expect(await go(["tree"], "", leaks)).toBe(1);
  expect(said[0]).toBe("b.txt:2: key m…y (11)");
  expect(await go(["allow", "key", "made-up-key"])).toBe(0);
  put("tools/privacy/known.txt", "key made-up-key\n");
  expect(await go(["tree"], "", leaks)).toBe(0);
});

test("gitleaks: none on the PC, clean, a key, and a run that fails", () => {
  const fake = (body: string) => { const p = join(home, `leaks${n++}`); writeFileSync(p, `#!/bin/sh\ncat >/dev/null\n${body}\n`, { mode: 0o755 }); return p; };
  expect(gitleaks("x", null)).toEqual([]);
  expect(gitleaks("", "/nowhere")).toEqual([]);
  expect(gitleaks("x", fake("exit 0"))).toEqual([]);
  expect(gitleaks("x", fake(`echo '[{"StartLine":3,"Secret":"made-up"}]'; exit 1`))).toEqual([{ line: 3, value: "made-up" }]);
  expect(() => gitleaks("x", fake("echo broken >&2; exit 2"))).toThrow("gitleaks failed: broken");
});

test("the real io works in this repo", async () => {
  const io = realIo();
  expect(existsSync(join(io.cwd, "tools/privacy/src/cli.ts"))).toBe(true);
  expect([io.home, typeof io.stdin, io.leaks]).toEqual([process.env.HOME!, "function", gitleaks]);
  const p = Bun.spawn(["bun", join(import.meta.dir, "cli.ts"), "push", "origin", "--no-live"], { cwd, stdin: Buffer.from(""), stderr: "pipe" });
  expect(await p.exited).toBe(0);
});
