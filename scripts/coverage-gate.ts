// The coverage gate: every git-tracked source file must be fully covered by the tests (docs/coverage.md).
// TypeScript: `bun test --coverage`, each tracked non-test .ts at 100% lines and 100% functions.
// Flutter: `flutter test --coverage` in apps/app, each tracked lib/**/*.dart at 100% lines; the browser-only
// shims in WEB_ONLY, which the VM cannot load, must pass their tests in Chrome instead (test/web).
// Shell: the bats tests in tests/shell under kcov, each tracked shell script at 100% lines.
// Kotlin: the app's Robolectric tests under JaCoCo (gradle), each tracked src/main/kotlin file at 100% lines and methods.
// A file the tests never load is missing from the report and counts as 0%. The night run does this; the git hooks run the tests of the change.
// A part that passed is not run again for the same files (INPUTS, Passes): the push takes the commit's pass.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute, resolve } from "node:path";

export interface FileCov { lf: number; lh: number; fnf: number; fnh: number }
export interface Gap { file: string; why: string }
export type Exec = (cmd: string[], cwd: string) => Promise<{ code: number; out: string }>;

/** Reads an lcov report into per-file sums, keyed by the path relative to root. */
export function parseLcov(text: string, root: string): Map<string, FileCov> {
  const cov = new Map<string, FileCov>();
  let cur: FileCov | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const [key, val = ""] = line.split(/:(.*)/s);
    if (key === "SF") {
      cur = { lf: 0, lh: 0, fnf: 0, fnh: 0 };
      cov.set(isAbsolute(val) ? relative(root, val) : val, cur);
    } else if (cur && (key === "LF" || key === "LH" || key === "FNF" || key === "FNH")) {
      cur[key.toLowerCase() as keyof FileCov] = Number(val);
    }
  }
  return cov;
}

/** The files short of 100%: lines always, functions when withFuncs (lcov from flutter has no function counts). */
export function gaps(files: string[], cov: Map<string, FileCov>, withFuncs: boolean): Gap[] {
  const out: Gap[] = [];
  for (const file of files) {
    const c = cov.get(file);
    if (!c) out.push({ file, why: "no test loads it (0%)" });
    else if (c.lh < c.lf || (withFuncs && c.fnh < c.fnf)) {
      const funcs = withFuncs ? `, functions ${c.fnh}/${c.fnf}` : "";
      out.push({ file, why: `lines ${c.lh}/${c.lf}${funcs}` });
    }
  }
  return out;
}

/** The tracked sources the gate holds to 100%. */
export function tsSources(lsFiles: string): string[] {
  return lsFiles.split("\n").filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
}
/** Dart files only a browser can compile (dart:js_interop): tested in Chrome (apps/app/test/web), which gives no coverage. */
export const WEB_ONLY = ["lib/passkey_web.dart", "lib/file_save_web.dart", "lib/site/client_web.dart"];

export function dartSources(lsFiles: string): string[] {
  return lsFiles.split("\n").filter((f) => f.startsWith("lib/") && f.endsWith(".dart"));
}

/** Whether a Dart file has no line that can run: only comments, directives and const strings. The VM never lists such a file. */
export function noDartLines(source: string): boolean {
  return source
    .replace(/^const \w+ =\s*r?(?:'''[^]*?'''|'[^'\n]*');$/gm, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^(?:library|import|export|part)\b[^;]*;$/gm, "")
    .trim() === "";
}

/** The tracked shell scripts: *.sh, the git hooks and the `ksiegowosc` command. */
export function shSources(lsFiles: string): string[] {
  return lsFiles.split("\n").filter((f) => f.endsWith(".sh") || f.startsWith(".githooks/") || f === "ksiegowosc");
}

/** Reads kcov's coverage.json into per-file line sums, keyed by the path relative to root (kcov counts no functions). */
export function parseKcov(json: string, root: string): Map<string, FileCov> {
  const cov = new Map<string, FileCov>();
  const files = (JSON.parse(json) as { files: Array<{ file: string; covered_lines: string; total_lines: string }> }).files;
  for (const f of files) cov.set(relative(root, f.file), { lf: Number(f.total_lines), lh: Number(f.covered_lines), fnf: 0, fnh: 0 });
  return cov;
}

/** The tracked Kotlin sources of the Android app (paths relative to apps/app/android). */
export function ktSources(lsFiles: string): string[] {
  return lsFiles.split("\n").filter((f) => f.startsWith("app/src/main/kotlin/") && f.endsWith(".kt"));
}

/** Reads JaCoCo's XML report into per-file line and method sums, keyed as app/src/main/kotlin/<package>/<file>. */
export function parseJacoco(xml: string): Map<string, FileCov> {
  const cov = new Map<string, FileCov>();
  for (const [, pkg, body] of xml.matchAll(/<package name="([^"]*)">(.*?)<\/package>/gs)) {
    for (const [, name, inner] of body!.matchAll(/<sourcefile name="([^"]*)">(.*?)<\/sourcefile>/gs)) {
      const count = (type: string) => {
        const m = inner!.match(new RegExp(`<counter type="${type}" missed="(\\d+)" covered="(\\d+)"/>`));
        return m ? [Number(m[1]) + Number(m[2]), Number(m[2])] : [0, 0];
      };
      const [lf, lh] = count("LINE");
      const [fnf, fnh] = count("METHOD");
      cov.set(`app/src/main/kotlin/${pkg}/${name}`, { lf: lf!, lh: lh!, fnf: fnf!, fnh: fnh! });
    }
  }
  return cov;
}

export const bunExec: Exec = async (cmd, cwd) => {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out: out + err };
};

export interface GateDeps {
  exec: Exec; root: string; log: (s: string) => void; read: (p: string) => Promise<string>;
  chrome: string; // the Chrome binary for the browser tests (CHROME_EXECUTABLE)
  passes?: Passes; // the parts that passed before; without it each part runs
}

/** The files each part reads, by their path in the repo. A file that a test newly reads must match here too. */
export const INPUTS: Record<string, (f: string) => boolean> = {
  TypeScript: (f) => !f.startsWith("apps/app/") || f === "apps/app/test/server_texts.json",
  Flutter: (f) => f.startsWith("apps/app/") && !f.startsWith("apps/app/android/"),
  Shell: (f) => f.startsWith("tests/shell/") || shSources(f).length > 0,
  Kotlin: (f) => f.startsWith("apps/app/android/") || /^apps\/app\/pubspec\.(yaml|lock)$/.test(f),
};
const SELF = "scripts/coverage-gate.ts"; // a change of the gate runs each part again
const DAY = 24 * 3600_000; // a pass counts for a day: the tools change too, and some tests read today's date

/** The passes of this repo, one empty file each, named by the part and the hash of its files. */
export interface Passes { has(part: string): boolean; add(part: string): void }

export function passes(root: string, now = Date.now()): Passes {
  const git = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: root }).stdout.toString();
  // The common dir, so a pass in one worktree counts in the others.
  const dir = join(resolve(root, git("rev-parse", "--git-common-dir").trim()), "coverage-gate");
  // Whether git has the file is part of the key: the gate holds only tracked files to 100%.
  const list = (mark: string, ...a: string[]) => git("ls-files", "-z", ...a).split("\0").filter(Boolean).map((f): [string, string] => [f, mark]);
  const files = [...list("tracked"), ...list("new", "--others", "--exclude-standard")].sort(([a], [b]) => (a < b ? -1 : 1));
  const key = (part: string) => {
    const h = createHash("sha256");
    for (const [f, mark] of files) {
      if (f !== SELF && !INPUTS[part]!(f)) continue;
      const at = join(root, f), st = statSync(at, { throwIfNoEntry: false });
      h.update(`${mark} ${f} ${st?.isFile() ? `${st.mode & 0o111} ${createHash("sha256").update(readFileSync(at)).digest("hex")}` : "none"}\n`);
    }
    return join(dir, `${part}-${h.digest("hex")}`);
  };
  // Taken now, before the tests: a file changed while they run must not count as tested.
  const at = Object.fromEntries(Object.keys(INPUTS).map((p) => [p, key(p)]));
  const old = (f: string) => now - statSync(f).mtimeMs > DAY;
  return {
    has: (part) => existsSync(at[part]!) && !old(at[part]!),
    add(part) {
      mkdirSync(dir, { recursive: true });
      for (const f of readdirSync(dir)) if (old(join(dir, f))) rmSync(join(dir, f), { force: true });
      writeFileSync(at[part]!, "");
    },
  };
}

/** CHROME_EXECUTABLE, else the first real Chromium/Chrome binary found (a wrapper script may not start headless). */
export function findChrome(env: Record<string, string | undefined>, exists: (p: string) => boolean): string {
  const list = ["/usr/lib/chromium/chromium", "/opt/google/chrome/chrome", "/usr/bin/chromium", "/usr/bin/google-chrome-stable"];
  return env.CHROME_EXECUTABLE ?? list.find(exists) ?? "google-chrome";
}

/** The lines of a failed run that name the failure; with none of them, its last 25 lines. */
const why = (out: string, re: RegExp) => {
  const lines = out.trimEnd().split("\n"), named = lines.filter((l) => re.test(l));
  return (named.length ? named : lines.slice(-25)).join("\n");
};

async function tsGate(d: GateDeps): Promise<Gap[] | string> {
  const dir = await mkdtemp(join(tmpdir(), "ksiegowosc-cov-"));
  try {
    // 30 s a test, not 5: the gate loads the PC itself, and a test of the real rclone starts it about ten times.
    // Eight workers: most of the time goes to starting real tools one by one (11 s, one worker 53 s).
    const t = await d.exec(["bun", "test", "--timeout=30000", "--parallel=8", "--coverage", "--coverage-reporter=lcov", `--coverage-dir=${dir}`], d.root);
    if (t.code !== 0) return `bun test failed:\n${why(t.out, /fail|error/i)}`;
    const ls = await d.exec(["git", "ls-files"], d.root);
    return gaps(tsSources(ls.out), parseLcov(await d.read(join(dir, "lcov.info")), d.root), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function dartGate(d: GateDeps): Promise<Gap[] | string> {
  const app = join(d.root, "apps", "app");
  const t = await d.exec(["flutter", "test", "--coverage"], app);
  if (t.code !== 0) return `flutter test failed:\n${t.out.split("\n").slice(-15).join("\n")}`;
  const web = await d.exec(["env", `CHROME_EXECUTABLE=${d.chrome}`, "flutter", "test", "--platform", "chrome", "test/web"], app);
  if (web.code !== 0) return `flutter test in Chrome (test/web) failed:\n${web.out.split("\n").slice(-15).join("\n")}`;
  const ls = await d.exec(["git", "ls-files"], app);
  const files = dartSources(ls.out).filter((f) => !WEB_ONLY.includes(f));
  const cov = parseLcov(await d.read(join(app, "coverage", "lcov.info")), app);
  const held: string[] = [];
  for (const f of files) if (cov.has(f) || !noDartLines(await d.read(join(app, f)))) held.push(f);
  return gaps(held, cov, false)
    .map((g) => ({ ...g, file: `apps/app/${g.file}` }));
}

// kcov follows each bash that bats starts (it sets BASH_ENV), so the scripts the tests run show up under their own paths.
async function shellGate(d: GateDeps): Promise<Gap[] | string> {
  const dir = await mkdtemp(join(tmpdir(), "ksiegowosc-kcov-"));
  try {
    const kcov = ["kcov", `--include-path=${d.root}`, `--exclude-path=${join(d.root, "tests")}`, dir];
    const t = await d.exec([...kcov, "bats", "tests/shell"], d.root);
    if (t.code !== 0) return `bats failed:\n${why(t.out, /^not ok|^# /)}`;
    const ls = await d.exec(["git", "ls-files"], d.root);
    return gaps(shSources(ls.out), parseKcov(await d.read(join(dir, "bats", "coverage.json")), d.root), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Flutter's Gradle plugin moves the build folder to apps/app/build, so the report lands there. Its compile of the
// whole Dart app is left out: no Kotlin test needs it, and the Flutter part compiles the same files.
async function kotlinGate(d: GateDeps): Promise<Gap[] | string> {
  const android = join(d.root, "apps", "app", "android");
  const t = await d.exec(["./gradlew", ":app:createDebugUnitTestCoverageReport", "-x", ":app:compileFlutterBuildDebug", "-q"], android);
  if (t.code !== 0) return `gradle unit tests failed:\n${why(t.out, /^> Task|error:|^e: /)}`;
  const ls = await d.exec(["git", "ls-files"], android);
  const report = join(d.root, "apps", "app", "build", "app", "reports", "coverage", "test", "debug", "report.xml");
  return gaps(ktSources(ls.out), parseJacoco(await d.read(report)), true).map((g) => ({ ...g, file: `apps/app/android/${g.file}` }));
}

/** Runs the four parts, or one of them (--only=Shell); --no-flutter, --no-shell and --no-kotlin skip one (a machine without it), --fresh takes no
 *  earlier pass. Exit 0 only at 100%. */
export async function run(argv: string[], d: GateDeps): Promise<number> {
  const parts: Array<[string, () => Promise<Gap[] | string>]> = [["TypeScript", () => tsGate(d)]];
  if (!argv.includes("--no-flutter")) parts.push(["Flutter", () => dartGate(d)]);
  if (!argv.includes("--no-shell")) parts.push(["Shell", () => shellGate(d)]);
  if (!argv.includes("--no-kotlin")) parts.push(["Kotlin", () => kotlinGate(d)]);
  const only = argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);
  if (only) parts.splice(0, parts.length, ...parts.filter(([n]) => n === only));
  if (parts.length === 0) { d.log(`coverage gate: no part ${only}`); return 2; }
  let bad = false;
  const said = new Map<string, string[]>();
  const one = async ([name, gate]: (typeof parts)[number]): Promise<string[]> => {
    if (!argv.includes("--fresh") && d.passes?.has(name)) return [`${name}: passed before with the same files`];
    const t0 = performance.now(), r = await gate(), took = `(${Math.round((performance.now() - t0) / 1000)} s)`;
    if (typeof r !== "string" && r.length === 0) { d.passes?.add(name); return [`${name}: every file at 100% ${took}`]; }
    bad = true;
    return typeof r === "string" ? [`${name}: ${r}`] : [`${name}: ${r.length} file(s) short of 100%:`, ...r.map((g) => `  ${g.file}: ${g.why}`)];
  };
  // Flutter takes as long as the other three together, so it runs beside them; all four at once overload the PC.
  const lane = async (ps: typeof parts) => { for (const p of ps) said.set(p[0], await one(p)); };
  await Promise.all([lane(parts.filter(([n]) => n === "Flutter")), lane(parts.filter(([n]) => n !== "Flutter"))]);
  for (const [name] of parts) said.get(name)!.forEach((l, i) => d.log(i ? l : `coverage gate: ${l}`));
  return bad ? 1 : 0;
}

export function realDeps(root = join(import.meta.dir, "..")): GateDeps {
  return { exec: bunExec, root, log: console.log, read: (p) => readFile(p, "utf8"), chrome: findChrome(process.env, existsSync), passes: passes(root) };
}

if (import.meta.main) process.exit(await run(process.argv.slice(2), realDeps()));
