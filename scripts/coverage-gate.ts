// The coverage gate: every git-tracked source file must be fully covered by the tests (docs/coverage.md).
// TypeScript: `bun test --coverage`, each tracked non-test .ts at 100% lines and 100% functions.
// Flutter: `flutter test --coverage` in apps/app, each tracked lib/**/*.dart at 100% lines; the browser-only
// shims in WEB_ONLY, which the VM cannot load, must pass their tests in Chrome instead (test/web).
// Shell: the bats tests in tests/shell under kcov, each tracked shell script at 100% lines.
// Kotlin: the app's Robolectric tests under JaCoCo (gradle), each tracked src/main/kotlin file at 100% lines and methods.
// A file the tests never load is missing from the report and counts as 0%. The git hooks run this.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute } from "node:path";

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
export const WEB_ONLY = ["lib/passkey_web.dart", "lib/file_save_web.dart"];

export function dartSources(lsFiles: string): string[] {
  return lsFiles.split("\n").filter((f) => f.startsWith("lib/") && f.endsWith(".dart"));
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
}

/** CHROME_EXECUTABLE, else the first real Chromium/Chrome binary found (a wrapper script may not start headless). */
export function findChrome(env: Record<string, string | undefined>, exists: (p: string) => boolean): string {
  const list = ["/usr/lib/chromium/chromium", "/opt/google/chrome/chrome", "/usr/bin/chromium", "/usr/bin/google-chrome-stable"];
  return env.CHROME_EXECUTABLE ?? list.find(exists) ?? "google-chrome";
}

async function tsGate(d: GateDeps): Promise<Gap[] | string> {
  const dir = await mkdtemp(join(tmpdir(), "ksiegowosc-cov-"));
  try {
    const t = await d.exec(["bun", "test", "--coverage", "--coverage-reporter=lcov", `--coverage-dir=${dir}`], d.root);
    if (t.code !== 0) return `bun test failed:\n${t.out.split("\n").filter((l) => /fail|error/i.test(l)).join("\n")}`;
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
  return gaps(files, parseLcov(await d.read(join(app, "coverage", "lcov.info")), app), false)
    .map((g) => ({ ...g, file: `apps/app/${g.file}` }));
}

// kcov follows each bash that bats starts (it sets BASH_ENV), so the scripts the tests run show up under their own paths.
async function shellGate(d: GateDeps): Promise<Gap[] | string> {
  const dir = await mkdtemp(join(tmpdir(), "ksiegowosc-kcov-"));
  try {
    const kcov = ["kcov", `--include-path=${d.root}`, `--exclude-path=${join(d.root, "tests")}`, dir];
    const t = await d.exec([...kcov, "bats", "tests/shell"], d.root);
    if (t.code !== 0) return `bats failed:\n${t.out.split("\n").filter((l) => /^not ok|^# /.test(l)).join("\n")}`;
    const ls = await d.exec(["git", "ls-files"], d.root);
    return gaps(shSources(ls.out), parseKcov(await d.read(join(dir, "bats", "coverage.json")), d.root), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Flutter's Gradle plugin moves the build folder to apps/app/build, so the report lands there.
async function kotlinGate(d: GateDeps): Promise<Gap[] | string> {
  const android = join(d.root, "apps", "app", "android");
  const t = await d.exec(["./gradlew", ":app:createDebugUnitTestCoverageReport", "-q"], android);
  if (t.code !== 0) return `gradle unit tests failed:\n${t.out.split("\n").filter((l) => /FAILED|failed|error:|^e: /.test(l)).join("\n")}`;
  const ls = await d.exec(["git", "ls-files"], android);
  const report = join(d.root, "apps", "app", "build", "app", "reports", "coverage", "test", "debug", "report.xml");
  return gaps(ktSources(ls.out), parseJacoco(await d.read(report)), true).map((g) => ({ ...g, file: `apps/app/android/${g.file}` }));
}

/** Runs the four parts; --no-flutter, --no-shell and --no-kotlin skip one (a machine without it). Exit 0 only at 100%. */
export async function run(argv: string[], d: GateDeps): Promise<number> {
  const parts: Array<[string, () => Promise<Gap[] | string>]> = [["TypeScript", () => tsGate(d)]];
  if (!argv.includes("--no-flutter")) parts.push(["Flutter", () => dartGate(d)]);
  if (!argv.includes("--no-shell")) parts.push(["Shell", () => shellGate(d)]);
  if (!argv.includes("--no-kotlin")) parts.push(["Kotlin", () => kotlinGate(d)]);
  let bad = false;
  for (const [name, gate] of parts) {
    const r = await gate();
    if (typeof r === "string") { d.log(`coverage gate: ${name}: ${r}`); bad = true; continue; }
    if (r.length === 0) { d.log(`coverage gate: ${name}: every file at 100%`); continue; }
    bad = true;
    d.log(`coverage gate: ${name}: ${r.length} file(s) short of 100%:`);
    for (const g of r) d.log(`  ${g.file}: ${g.why}`);
  }
  return bad ? 1 : 0;
}

export function realDeps(root = join(import.meta.dir, "..")): GateDeps {
  return { exec: bunExec, root, log: console.log, read: (p) => readFile(p, "utf8"), chrome: findChrome(process.env, existsSync) };
}

if (import.meta.main) process.exit(await run(process.argv.slice(2), realDeps()));
