// Refuses to make private data public: `privacy staged | message FILE | push REMOTE | tree | history | allow KIND VALUE`.
// The git hooks run it (docs/privacy.md); CI runs `history --no-live`, as it has no private folders.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { commits, git, onDisk, pushed, staged, type Outgoing } from "./git";
import { readLive, type Extra, type Live } from "./live";
import { liveIn, mask, parseKnown, scan, type Finding, type Known } from "./scan";

export interface Io {
  cwd: string;
  home: string;
  stdin: () => Promise<string>;
  say: (line: string) => void;
  /** Keys and tokens in a text, as gitleaks tells them. */
  leaks: (text: string) => Leak[];
}
/** line = its line in the text, from 1. */
export interface Leak { line: number; value: string }

const LIST = "tools/privacy/known.txt";
const HELP = "privacy staged | message FILE | push REMOTE | tree | history | allow KIND VALUE   (--no-live: without this PC's private folders)";
const SHOWN = 40;

/** Only an address that leads nowhere may sign a commit. */
const isNoreply = (mail: string): boolean => /(?:@users\.noreply\.github\.com|^noreply@github\.com)$/.test(mail);

export function check(out: Outgoing, live: Live | undefined, known: Known): Finding[] {
  const found = out.items.flatMap(({ name, body }) => {
    if (typeof body === "string") return scan(name, body, live, known);
    if (!body.subarray(0, 8000).includes(0)) return scan(name, Buffer.from(body).toString("utf8"), live, known);
    const sum = new Bun.CryptoHasher("sha256").update(body).digest("hex");
    return known.has(`binary ${sum}`) ? [] : [{ where: name, kind: "binary", live: false, shown: sum, value: sum }];
  });
  const signed = out.authors.flatMap(({ name, who, mail }) => [
    ...scan(name, who, live, known),
    ...(isNoreply(mail) ? [] : [{ where: name, kind: "commit email", live: true, shown: mask(mail), value: mail }]),
  ]);
  const once = new Map([...found, ...signed].map((f) => [`${f.where} ${f.kind} ${f.value}`, f]));
  return [...once.values()];
}

/** The lines git itself will drop from a message. */
const message = (text: string): string => (text.split(/^# -+ >8 -+$/m)[0] as string).replace(/^#.*$/gm, "");

async function outgoing(io: Io, cmd: string, arg: string | undefined, never: string[]): Promise<Outgoing | undefined> {
  if (cmd === "staged") return staged(io.cwd);
  if (cmd === "message" && arg) return { items: [{ name: "message", body: message(readFileSync(resolve(io.cwd, arg), "utf8")) }], authors: [] };
  if (cmd === "push" && arg) return pushed(io.cwd, await io.stdin(), arg, never);
  if (cmd === "tree") return onDisk(io.cwd);
  return cmd === "history" ? commits(io.cwd, ["HEAD"], []) : undefined;
}

/** Writes an invented value into known.txt; a real one never. */
function allow(io: Io, kind: string, value: string, live: Live): number {
  if (liveIn(value, live).length > 0) {
    io.say("refused: this is a real value of this PC's owner. Write an invented one in its place.");
    return 1;
  }
  const path = join(io.cwd, LIST);
  const old = existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : [];
  const notes = old.filter((l) => l.startsWith("#"));
  const rest = new Set([...old.filter((l) => !l.startsWith("#")), `${kind} ${value}`]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, [...notes, ...[...rest].sort()].join("\n") + "\n");
  io.say(`${LIST}: ${kind} added`);
  return 0;
}

/** gitleaks starts slowly, so it gets all the texts in one go; its lines are then told apart by file. */
function keys(io: Io, out: Outgoing, known: Known): Finding[] {
  const texts = out.items.map(({ name, body }) => ({ name, text: typeof body === "string" ? body : Buffer.from(body).toString("utf8") }));
  let from = 1;
  const starts = texts.map(({ name, text }) => { const at = { name, from }; from += text.split("\n").length; return at; });
  return io.leaks(texts.map((t) => t.text).join("\n")).filter((l) => !known.has(`key ${l.value}`)).map(({ line, value }) => {
    const file = starts.filter((s) => s.from <= line).at(-1) as { name: string; from: number };
    return { where: `${file.name}:${line - file.from + 1}`, kind: "key", live: false, shown: mask(value), value };
  });
}

function report(io: Io, found: Finding[]): number {
  if (found.length === 0) return 0;
  for (const f of found.slice(0, SHOWN)) io.say(`${f.where}: ${f.live ? "REAL " : ""}${f.kind} ${f.shown}`);
  if (found.length > SHOWN) io.say(`and ${found.length - SHOWN} more`);
  io.say("refused: this repo is public (docs/privacy.md). REAL = from this PC's private folders: write an invented value.");
  io.say(`Anything else: use a made-up value nobody can own (1111111111, jan@example.com, 100,00), or: bun tools/privacy/src/cli.ts allow KIND VALUE`);
  return 1;
}

export async function run(argv: string[], io: Io = realIo()): Promise<number> {
  const args = argv.filter((a) => a !== "--no-live");
  const [cmd = "", arg, value] = args;
  const conf = join(io.home, ".config/ksiegowosc/privacy.json");
  const { never = [] } = (existsSync(conf) ? JSON.parse(readFileSync(conf, "utf8")) : {}) as Extra;
  const live = argv.includes("--no-live") ? undefined : await readLive(io.home);
  if (!live && !argv.includes("--no-live")) {
    io.say("refused: no private folder ~/.config/ksiegowosc on this PC, so nobody can tell what is real.");
    return 1;
  }
  if (cmd === "allow" && arg && value && live) return allow(io, arg, value, live);
  try {
    const out = await outgoing(io, cmd, arg, never);
    if (!out) { io.say(HELP); return 2; }
    const list = join(io.cwd, LIST);
    const known = parseKnown(existsSync(list) ? readFileSync(list, "utf8") : "");
    return report(io, [...check(out, live, known), ...keys(io, out, known)]);
  } catch (e) {
    io.say(`refused: ${(e as Error).message}`);
    return 1;
  }
}

/** gitleaks, when the PC has it: it knows the keys of many more services than rules.ts. */
export function gitleaks(text: string, bin: string | null = Bun.which("gitleaks")): Leak[] {
  if (!bin || !text) return [];
  const r = Bun.spawnSync([bin, "stdin", "--no-banner", "--log-level=error", "--report-format=json", "--report-path=-"], { stdin: Buffer.from(text), stdout: "pipe", stderr: "pipe" });
  if (r.exitCode === 0) return [];
  const list = JSON.parse(r.stdout.toString() || "[]") as { StartLine: number; Secret: string }[];
  if (list.length === 0) throw new Error(`gitleaks failed: ${r.stderr.toString().trim()}`);
  return list.map((l) => ({ line: l.StartLine, value: l.Secret }));
}

export const realIo = (): Io => ({
  cwd: git(process.cwd(), ["rev-parse", "--show-toplevel"]).toString().trim(),
  home: process.env.HOME ?? homedir(),
  stdin: Bun.stdin.text.bind(Bun.stdin),
  say: console.error,
  leaks: gitleaks,
});

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
