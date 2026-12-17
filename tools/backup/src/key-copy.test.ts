import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEY_COPY, findKeyCopy, lock, makeKeyCopy, unlock, upToDate, weak } from "./key-copy";
import { catchUp } from "./offsite";

const LINE = "ksiegowosc1:eyJrIjoiQUdFLVNFQ1JFVC1LRVktUFEtMVRFU1QifQ";
const PASS = "kot pije mleko pod mostem";

test("a weak passphrase is refused, a long one passes", () => {
  expect(weak("short")).toContain("too short");
  expect(weak("aaaaaaaaaaaaaaaaaaaa")).toBe("too easy to guess");
  expect(weak("password1234567890")).toBe("too easy to guess");
  expect(weak(PASS)).toBeUndefined();
});

test("lock and unlock: a plain age file, the right passphrase opens it, a wrong one doesn't", () => {
  const locked = lock(LINE, PASS, "10");
  expect(locked.startsWith("-----BEGIN AGE ENCRYPTED FILE-----")).toBe(true);
  expect(locked.includes(LINE)).toBe(false);
  expect(unlock(locked, PASS)).toBe(LINE);
  expect(() => unlock(locked, "a different passphrase")).toThrow(/wrong passphrase/);
});

test("makeKeyCopy: asks twice, checks, puts the copy in each folder and remote, notes the line", () => {
  const root = mkdtempSync(join(tmpdir(), "kc-")), a = join(root, "a"), cfg = join(root, "cfg");
  for (const d of [a, cfg]) mkdirSync(d);
  const calls: string[][] = [], said: string[] = [];
  const o = { dirs: [a, join(root, "gone")], remotes: ["r:x/"], cfgDir: cfg, ask: () => PASS, say: (s: string) => said.push(s), run: (x: string[]) => (calls.push(x), ""), work: "10" };
  expect(upToDate(cfg, LINE)).toBeUndefined();
  expect(makeKeyCopy(LINE, o)).toEqual([join(a, KEY_COPY), `r:x/${KEY_COPY}`]);
  expect(calls).toEqual([["copyto", join(a, KEY_COPY), `r:x/${KEY_COPY}`]]);
  expect(unlock(readFileSync(join(a, KEY_COPY)), PASS)).toBe(LINE);
  expect(upToDate(cfg, LINE)).toBe(true);
  expect(upToDate(cfg, LINE + "x")).toBe(false);
  expect(readFileSync(join(cfg, "key-copy.json"), "utf8").includes(LINE)).toBe(false);
  expect(findKeyCopy([join(root, "gone"), a])).toBe(join(a, KEY_COPY));

  let n = 0;
  expect(() => makeKeyCopy(LINE, { ...o, ask: () => (n++ ? "something else entirely" : PASS) })).toThrow(/did not match/);
  expect(() => makeKeyCopy(LINE, { ...o, ask: () => "short" })).toThrow(/too short/);
});

test("the nightly copy sends the key copy to each remote when it exists", () => {
  const d = mkdtempSync(join(tmpdir(), "kc-run-"));
  const calls: string[][] = [];
  const run = (x: string[]) => (calls.push(x), "");
  expect(existsSync(join(d, KEY_COPY))).toBe(false);
  catchUp({ dirs: [d], rclone: ["r:b"] } as never, [], new Date(), run);
  expect(calls.some((x) => x[0] === "copyto")).toBe(false);
  writeFileSync(join(d, KEY_COPY), "locked");
  catchUp({ dirs: [d], rclone: ["r:b"] } as never, [], new Date(), run);
  expect(calls.at(-1)).toEqual(["copyto", join(d, KEY_COPY), `r:b/${KEY_COPY}`]);
});

test("what is not an age file does not open; a remote that refuses the copy is reported, the rest goes on", () => {
  expect(() => unlock("not an age file", PASS)).toThrow(/^age failed: /);
  const root = mkdtempSync(join(tmpdir(), "kc-r-")), a = join(root, "a");
  mkdirSync(a);
  const said: string[] = [];
  const run = (x: string[]) => {
    if (x[2]!.startsWith("bad:")) throw new Error("quota exceeded");
    return "";
  };
  const o = { dirs: [a], remotes: ["bad:x", "ok:y"], cfgDir: root, ask: () => PASS, say: (s: string) => said.push(s), run, work: "10" };
  expect(makeKeyCopy(LINE, o)).toEqual([join(a, KEY_COPY), `ok:y/${KEY_COPY}`]);
  expect(said).toContain("bad:x: quota exceeded (the nightly backup tries again)");
  expect(() => makeKeyCopy(LINE, { ...o, dirs: [join(root, "gone")] })).toThrow(/no backup folder/);
  rmSync(root, { recursive: true, force: true });
});
