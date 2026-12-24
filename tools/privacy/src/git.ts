// What git is about to make public, as named texts: files with their paths, messages, branch names, authors.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A file has bytes; a path, a message or a branch name has text. */
export interface Item { name: string; body: Uint8Array | string }
export interface Author { name: string; who: string; mail: string }
export interface Outgoing { items: Item[]; authors: Author[] }

const NONE = /^0+$/;
const LINK = "160000"; // a submodule: git holds only its commit

export function git(cwd: string, args: string[], input?: string): Buffer {
  const r = Bun.spawnSync(["git", ...args], { cwd, stdin: input === undefined ? "ignore" : Buffer.from(input), stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`git ${args[0]}: ${r.stderr.toString().trim()}`);
  return r.stdout;
}
const lines = (b: Buffer): string[] => b.toString().split("\n").filter(Boolean);
const fields = (b: Buffer): string[] => b.toString().split("\0").filter(Boolean);

/** The files of a `--raw -z` list: the new content of each, and its path. */
function files(cwd: string, raw: Buffer): Item[] {
  const list = fields(raw);
  const seen = new Map<string, { sha: string; path: string }>();
  for (let i = 0; i + 1 < list.length; i += 2) {
    const [, mode, , sha] = (list[i] as string).split(" ") as [string, string, string, string];
    const path = list[i + 1] as string;
    if (!NONE.test(sha) && mode !== LINK) seen.set(`${sha} ${path}`, { sha, path });
  }
  return contents(cwd, [...seen.values()]);
}

function contents(cwd: string, list: { sha: string; path: string }[]): Item[] {
  if (list.length === 0) return [];
  const out = git(cwd, ["cat-file", "--batch"], list.map((f) => f.sha).join("\n") + "\n");
  let at = 0;
  return list.flatMap(({ path }) => {
    const end = out.indexOf(10, at);
    const size = Number(out.subarray(at, end).toString().split(" ")[2]);
    const body = out.subarray(end + 1, end + 1 + size);
    at = end + size + 2;
    return [{ name: path, body }, { name: "file name", body: path }];
  });
}

/** What the next commit takes: the staged files, and who signs it. */
export function staged(cwd: string): Outgoing {
  const authors = ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"].map((v) => {
    const [, who, mail] = /^(.*) <(.*)> /.exec(git(cwd, ["var", v]).toString()) as unknown as [string, string, string];
    return { name: v === "GIT_AUTHOR_IDENT" ? "author" : "committer", who, mail };
  });
  return { items: files(cwd, git(cwd, ["diff", "--cached", "--raw", "--abbrev=64", "--no-renames", "-z"])), authors };
}

/** Every commit of `tips` that none of `known` has: each version of each file, the message, the author. */
export function commits(cwd: string, tips: string[], known: string[]): Outgoing {
  const list = lines(git(cwd, ["rev-list", ...tips, ...known.map((k) => `^${k}`)]));
  if (list.length === 0) return { items: [], authors: [] };
  const ids = list.join("\n") + "\n";
  const items = files(cwd, git(cwd, ["diff-tree", "--stdin", "--root", "-r", "-m", "--raw", "--no-abbrev", "--no-renames", "--no-commit-id", "-z"], ids));
  const authors: Author[] = [];
  for (const one of fields(git(cwd, ["log", "--no-walk=unsorted", "--stdin", "-z", "--format=%h%x01%an%x01%ae%x01%cn%x01%ce%x01%B"], ids))) {
    const [sha, an, ae, cn, ce, body] = one.split("\x01") as [string, string, string, string, string, string];
    items.push({ name: `message of ${sha}`, body });
    authors.push({ name: `author of ${sha}`, who: an, mail: ae }, { name: `committer of ${sha}`, who: cn, mail: ce });
  }
  return { items, authors };
}

const has = (cwd: string, sha: string): boolean => {
  try { return git(cwd, ["cat-file", "-t", sha]).length > 0; } catch { return false; }
};
const isIn = (cwd: string, old: string, tip: string): boolean => lines(git(cwd, ["rev-list", tip])).includes(old);

/** A push, from the lines git gives the hook: "<ref here> <sha> <ref there> <sha there>". never = commits that must not be pushed. */
export function pushed(cwd: string, stdin: string, remote: string, never: string[]): Outgoing {
  const out: Outgoing = { items: [], authors: [] };
  // Only what the remote has now counts as public: other remote branches here can be out of date.
  const main = `refs/remotes/${remote}/main`;
  const known = has(cwd, main) ? [main] : [];
  for (const line of stdin.split("\n").filter(Boolean)) {
    const [, sha, ref, there] = line.split(" ") as [string, string, string, string];
    if (NONE.test(sha)) continue;
    const old = never.find((n) => has(cwd, n) && isIn(cwd, n, sha));
    if (old) throw new Error(`${ref} holds a commit that must not be pushed. Put your commits on the present main`);
    out.items.push({ name: "branch name", body: ref });
    if (git(cwd, ["cat-file", "-t", sha]).toString().trim() === "tag") out.items.push({ name: `tag ${ref}`, body: tagText(cwd, sha) });
    const more = commits(cwd, [sha], NONE.test(there) || !has(cwd, there) ? known : [...known, there]);
    out.items.push(...more.items);
    out.authors.push(...more.authors);
  }
  return out;
}

/** A tag's message; its first lines (the object, the time, who made it) say nothing a commit does not. */
const tagText = (cwd: string, sha: string): string => git(cwd, ["cat-file", "-p", sha]).toString();

/** The files on the disk as they are, new ones too. */
export function onDisk(cwd: string): Outgoing {
  const list = fields(git(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]));
  const items = list.flatMap((path): Item[] => {
    try { return [{ name: path, body: readFileSync(join(cwd, path)) }, { name: "file name", body: path }]; } catch { return []; }
  });
  return { items, authors: [] };
}
