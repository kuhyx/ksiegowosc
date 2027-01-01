import { test, expect } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { INPUTS, browserStarts, bunExec, findChrome, passes, realDeps, run, type Exec } from "./coverage-gate";
import { dartSources, gaps, ktSources, noDartLines, parseJacoco, parseKcov, parseLcov, shSources, tsSources } from "./coverage-reports";

const lcov = (sf: string, lf: number, lh: number, fnf?: number, fnh?: number) =>
  [`TN:`, `SF:${sf}`, ...(fnf === undefined ? [] : [`FNF:${fnf}`, `FNH:${fnh}`]), `DA:1,1`, `LF:${lf}`, `LH:${lh}`, "end_of_record"].join("\n");

test("parseLcov reads relative and absolute paths", () => {
  const cov = parseLcov(`${lcov("a/x.ts", 10, 9, 3, 3)}\n${lcov("/r/b/y.ts", 4, 4, 1, 0)}\n`, "/r");
  expect(cov.get("a/x.ts")).toEqual({ lf: 10, lh: 9, fnf: 3, fnh: 3 });
  expect(cov.get("b/y.ts")).toEqual({ lf: 4, lh: 4, fnf: 1, fnh: 0 });
});

test("gaps: missing is 0%, short lines or functions named; functions ignored for dart", () => {
  const cov = parseLcov([lcov("ok.ts", 5, 5, 2, 2), lcov("l.ts", 5, 4, 2, 2), lcov("f.ts", 5, 5, 2, 1)].join("\n"), "/");
  expect(gaps(["ok.ts", "l.ts", "f.ts", "none.ts"], cov, true)).toEqual([
    { file: "l.ts", why: "lines 4/5, functions 2/2" },
    { file: "f.ts", why: "lines 5/5, functions 1/2" },
    { file: "none.ts", why: "no test loads it (0%)" },
  ]);
  expect(gaps(["f.ts", "l.ts"], cov, false)).toEqual([{ file: "l.ts", why: "lines 4/5" }]);
});

test("tsSources and dartSources pick the gated files", () => {
  expect(tsSources("a.ts\na.test.ts\nb.d.ts\nc.md\nd/e.ts\n")).toEqual(["a.ts", "d/e.ts"]);
  expect(dartSources("lib/a.dart\ntest/a_test.dart\nlib/x.txt\npubspec.yaml")).toEqual(["lib/a.dart"]);
});

const kcov = (...files: Array<[string, number, number]>) =>
  JSON.stringify({ files: files.map(([file, total, covered]) => ({ file, percent_covered: "x", covered_lines: `${covered}`, total_lines: `${total}` })) });

test("noDartLines: comments, directives and const strings run nothing; anything else does", () => {
  const quiet = "// Made by a script.\n/// Doc.\nlibrary;\n\nimport 'a.dart';\nexport 'b.dart'\n    if (dart.library.js_interop) 'c.dart';\n\n";
  const text = "const a = r'''\n# T\nfinal x = f();\n// \\d\n''';\nconst b =\n    'one';\n";
  expect(noDartLines(quiet + text)).toBe(true);
  for (const line of ["final x = f();", "void f() {}", "class A {}", "const c = 3;", "const d = 'a'; void f() {}"])
    expect(noDartLines(`${quiet}${line}\n${text}`)).toBe(false);
});

test("parseKcov reads kcov's coverage.json; shSources picks the scripts", () => {
  expect(parseKcov(kcov(["/r/run.sh", 5, 4], ["/r/.githooks/pre-push", 2, 2]), "/r")).toEqual(new Map([
    ["run.sh", { lf: 5, lh: 4, fnf: 0, fnh: 0 }], [".githooks/pre-push", { lf: 2, lh: 2, fnf: 0, fnh: 0 }],
  ]));
  expect(shSources("run.sh\n.githooks/pre-commit\nksiegowosc\nksiegowosc.md\ntests/shell/x.bats\na.ts")).toEqual(["run.sh", ".githooks/pre-commit", "ksiegowosc"]);
});

const counters = (lines: [number, number], methods?: [number, number]) =>
  `<counter type="INSTRUCTION" missed="0" covered="9"/><counter type="LINE" missed="${lines[0]}" covered="${lines[1]}"/>` +
  (methods ? `<counter type="METHOD" missed="${methods[0]}" covered="${methods[1]}"/>` : "");
const jacoco = (...files: Array<[string, string, [number, number], [number, number]?]>) =>
  `<?xml version="1.0"?><!DOCTYPE report><report name="debug">` +
  files.map(([pkg, name, l, m]) => `<package name="${pkg}"><class name="${pkg}/X"><method name="a"><counter type="LINE" missed="7" covered="7"/></method></class>` +
    `<sourcefile name="${name}"><line nr="1" mi="0" ci="3" mb="0" cb="0"/>${counters(l, m)}</sourcefile></package>`).join("") + `</report>`;

test("parseJacoco reads each source file's line and method counters; ktSources picks the app's Kotlin", () => {
  expect(parseJacoco(jacoco(["com/k", "A.kt", [1, 4], [0, 2]], ["io/f", "G.java", [3, 3]]))).toEqual(new Map([
    ["app/src/main/kotlin/com/k/A.kt", { lf: 5, lh: 4, fnf: 2, fnh: 2 }], ["app/src/main/kotlin/io/f/G.java", { lf: 6, lh: 3, fnf: 0, fnh: 0 }],
  ]));
  expect(ktSources("app/src/main/kotlin/a/B.kt\napp/src/test/kotlin/a/BTest.kt\napp/build.gradle.kts\napp/src/main/kotlin/a/C.java"))
    .toEqual(["app/src/main/kotlin/a/B.kt"]);
});

function fake(over: { bun?: number; flutter?: number; web?: number; bats?: number; gradle?: number; ts?: string; dart?: string; src?: string; sh?: string; kt?: string }) {
  const calls: string[] = [];
  const exec: Exec = async (cmd, cwd) => {
    calls.push(`${cmd.join(" ")} @${cwd}`);
    if (cmd[0] === "bun") {
      const dir = cmd.find((c) => c.startsWith("--coverage-dir="))!.slice("--coverage-dir=".length);
      await writeFile(join(dir, "lcov.info"), over.ts ?? lcov("/root/a.ts", 3, 3, 1, 1));
      return { code: over.bun ?? 0, out: "x.test.ts:\n(fail) one\nok line\n" };
    }
    if (cmd[0] === "kcov") {
      const dir = cmd.find((c) => !c.startsWith("-") && c !== "kcov")!;
      await mkdir(join(dir, "bats"));
      await writeFile(join(dir, "bats", "coverage.json"), over.sh ?? kcov(["/root/run.sh", 4, 4], ["/root/ksiegowosc", 2, 2]));
      return { code: over.bats ?? 0, out: "1..2\nok 1 a\nnot ok 2 b\n# (in test file x.bats, line 3)\n" };
    }
    if (cmd[0] === "env") return { code: over.web ?? 0, out: "Chrome: All tests passed!" };
    if (cmd[0] === "./gradlew") return { code: over.gradle ?? 0, out: "> Task :app:testDebugUnitTest FAILED\nok line\ne: Push.kt:3 bad\n" };
    if (cmd[0] === "flutter") return { code: over.flutter ?? 0, out: "All tests passed!" };
    if (cwd.endsWith("android")) return { code: 0, out: "app/src/main/kotlin/k/M.kt\napp/build.gradle.kts\n" };
    return { code: 0, out: cwd.endsWith("app") ? "lib/m.dart\nlib/passkey_web.dart\ntest/m_test.dart\n" : "a.ts\na.test.ts\nREADME.md\nrun.sh\nksiegowosc\n" };
  };
  const log: string[] = [];
  const read = async (p: string) => p.endsWith("report.xml") ? over.kt ?? jacoco(["k", "M.kt", [0, 3], [0, 1]])
    : p.endsWith(join("coverage", "lcov.info")) ? over.dart ?? lcov("lib/m.dart", 2, 2) : p.endsWith(".dart") ? over.src ?? "void main() {}" : Bun.file(p).text();
  return { calls, log, deps: { exec, root: "/root", log: (s: string) => log.push(s), read, chrome: "/c" } };
}

test("run: all at 100% is exit 0; --no-flutter, --no-shell and --no-kotlin skip their parts", async () => {
  const f = fake({});
  expect(await run([], f.deps)).toBe(0);
  expect(f.log).toEqual(["coverage gate: TypeScript: every file at 100% (0 s)", "coverage gate: Flutter: every file at 100% (0 s)",
    "coverage gate: Shell: every file at 100% (0 s)", "coverage gate: Kotlin: every file at 100% (0 s)"]);
  expect(f.calls).toContain("./gradlew :app:createDebugUnitTestCoverageReport -x :app:compileFlutterBuildDebug -q @/root/apps/app/android");
  expect(f.calls.some((c) => c.startsWith("flutter test --coverage @/root/apps/app"))).toBe(true);
  expect(f.calls).toContain("env -u DISPLAY CHROME_EXECUTABLE=/c flutter test --platform chrome test/web @/root/apps/app");
  expect(f.calls.some((c) => /^kcov --include-path=\/root --exclude-path=\/root\/tests \S+ bats tests\/shell @\/root$/.test(c))).toBe(true);
  const g = fake({});
  expect(await run(["--no-flutter", "--no-shell", "--no-kotlin"], g.deps)).toBe(0);
  expect(g.calls.some((c) => c.startsWith("flutter") || c.startsWith("kcov") || c.startsWith("./gradlew"))).toBe(false);
  expect(g.log).toEqual(["coverage gate: TypeScript: every file at 100% (0 s)"]);
});

test("run: --only=NAME runs that part alone; an unknown name is exit 2", async () => {
  const f = fake({});
  expect(await run(["--only=Shell"], f.deps)).toBe(0);
  expect(f.log).toEqual(["coverage gate: Shell: every file at 100% (0 s)"]);
  expect(await run(["--only=Cobol"], f.deps)).toBe(2);
});

test("run: gaps and failed tests are exit 1 and named", async () => {
  const f = fake({ ts: lcov("/root/a.ts", 3, 2, 1, 1), dart: "", sh: kcov(["/root/run.sh", 4, 3]), kt: jacoco(["k", "M.kt", [0, 3], [1, 1]]) });
  expect(await run([], f.deps)).toBe(1);
  expect(f.log).toEqual([
    "coverage gate: TypeScript: 1 file(s) short of 100%:", "  a.ts: lines 2/3, functions 1/1",
    "coverage gate: Flutter: 1 file(s) short of 100%:", "  apps/app/lib/m.dart: no test loads it (0%)",
    "coverage gate: Shell: 2 file(s) short of 100%:", "  run.sh: lines 3/4", "  ksiegowosc: no test loads it (0%)",
    "coverage gate: Kotlin: 1 file(s) short of 100%:", "  apps/app/android/app/src/main/kotlin/k/M.kt: lines 3/3, functions 1/2",
  ]);
  expect(await run(["--only=Flutter"], fake({ dart: "", src: "export 'n.dart';\n" }).deps)).toBe(0); // nothing in it can run
  const g = fake({ bun: 1, flutter: 1, bats: 1, gradle: 1 });
  expect(await run([], g.deps)).toBe(1);
  expect(g.log[0]).toBe("coverage gate: TypeScript: bun test failed:\n(fail) one");
  expect(g.log[1]).toStartWith("coverage gate: Flutter: flutter test failed:\nAll tests passed!");
  const w = fake({ web: 1 });
  expect(await run(["--no-shell"], w.deps)).toBe(1);
  expect(w.log[1]).toBe("coverage gate: Flutter: flutter test in Chrome (test/web) failed:\nChrome: All tests passed!");
  expect(g.log[2]).toBe("coverage gate: Shell: bats failed:\nnot ok 2 b\n# (in test file x.bats, line 3)");
  expect(g.log[3]).toBe("coverage gate: Kotlin: gradle unit tests failed:\n> Task :app:testDebugUnitTest FAILED\ne: Push.kt:3 bad");
});

test("run: a failure that names no test shows the end of its output", async () => {
  const f = fake({});
  const out = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  const deps = { ...f.deps, exec: async () => ({ code: 1, out: `${out}\n` }) };
  expect(await run(["--only=Shell"], deps)).toBe(1);
  expect(f.log[0]).toStartWith("coverage gate: Shell: bats failed:\nline 6\n");
  expect(f.log[0]).toEndWith("line 30");
});

test("bunExec asks a busy build queue (exit 75) again", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gate-queue-"));
  try {
    const cmd = ["sh", "-c", "echo x >>n; [ $(wc -l <n) -ge 3 ] || exit 75; echo ran"];
    expect(await bunExec(cmd, dir)).toEqual({ code: 0, out: "ran\n" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bunExec runs a process; realDeps points at the repo", async () => {
  expect(await bunExec(["sh", "-c", "echo out; echo err >&2; exit 3"], "/")).toEqual({ code: 3, out: "out\nerr\n" });
  const d = realDeps();
  expect(d.root.endsWith("ksiegowosc") || d.root.length > 0).toBe(true);
  expect(await d.read(join(import.meta.dir, "coverage-gate.test.ts"))).toContain("realDeps");
  expect(realDeps(tmpdir()).root).toBe(tmpdir());
  expect(realDeps().chrome.length).toBeGreaterThan(0);
});

test("browserStarts: no for a missing browser and for one that exits with an error", () => {
  expect(["/no/browser", "/bin/false", "/bin/true"].map(browserStarts)).toEqual([false, false, true]);
});

test("findChrome: CHROME_EXECUTABLE, else the first binary that starts, else google-chrome", () => {
  expect(findChrome({ CHROME_EXECUTABLE: "/my/chrome" }, () => true)).toBe("/my/chrome");
  expect(findChrome({}, (p) => p === "/usr/bin/chromium")).toBe("/usr/bin/chromium");
  expect(findChrome({}, () => false)).toBe("google-chrome");
});

test("INPUTS: a server change is no input of the Flutter, shell or Kotlin part; the shared texts are one of both", () => {
  const parts = (f: string) => Object.keys(INPUTS).filter((p) => INPUTS[p]!(f));
  expect(parts("apps/server/src/plan-notes.ts")).toEqual(["TypeScript"]);
  expect(parts("apps/app/lib/pl.dart")).toEqual(["Flutter"]);
  expect(parts("apps/app/test/server_texts.json")).toEqual(["TypeScript", "Flutter"]);
  expect(parts("apps/app/pubspec.lock")).toEqual(["Flutter", "Kotlin"]);
  expect(parts("apps/app/android/app/build.gradle.kts")).toEqual(["Kotlin"]);
  expect(parts("run.sh")).toEqual(["TypeScript", "Shell"]);
  expect(parts("tests/shell/helpers.bash")).toEqual(["TypeScript", "Shell"]);
});

test("passes: the same files pass again, for a day, in each worktree; a changed, new, tracked or gate file does not", async () => {
  const root = await mkdtemp(join(tmpdir(), "gate-passes-")), put = (f: string, s: string) => Bun.write(join(root, f), s);
  const git = (...a: string[]) => expect(Bun.spawnSync(["git", "-c", "user.name=a", "-c", "user.email=a@b.c", ...a], { cwd: root }).exitCode).toBe(0);
  git("init", "-q");
  await put("a.ts", "1"); await put("apps/app/lib/m.dart", "1"); await put("scripts/coverage-gate.ts", "1");
  git("add", "."); git("commit", "-qm", "a");
  const ts = () => passes(root).has("TypeScript"), dart = () => passes(root).has("Flutter");
  const pass = () => { passes(root).add("TypeScript"); passes(root).add("Flutter"); };
  expect([ts(), dart()]).toEqual([false, false]);
  pass();
  expect([ts(), dart()]).toEqual([true, true]);
  git("worktree", "add", "-q", join(root, "../", `${basename(root)}-wt`));
  expect(passes(`${root}-wt`).has("TypeScript")).toBe(true);
  // A day later neither counts, and the next pass clears them.
  const later = passes(root, Date.now() + 25 * 3600_000);
  expect(later.has("TypeScript")).toBe(false);
  later.add("Flutter");
  expect([ts(), dart()]).toEqual([false, true]);
  pass();
  await put("a.ts", "2");
  expect([ts(), dart()]).toEqual([false, true]);
  // Changed while the tests ran: the pass is for the files as they were.
  const p = passes(root);
  await put("a.ts", "3");
  p.add("TypeScript");
  expect(ts()).toBe(false);
  pass();
  await put("b.ts", "1");
  expect(ts()).toBe(false);
  pass();
  git("add", "b.ts");
  expect(ts()).toBe(false);
  pass();
  await rm(join(root, "b.ts")); // git still lists it
  expect(ts()).toBe(false);
  pass();
  await put("scripts/coverage-gate.ts", "2");
  expect([ts(), dart()]).toEqual([false, false]);
  await rm(root, { recursive: true }); await rm(`${root}-wt`, { recursive: true });
});

test("run: a part that passed before is not run again, a failed one leaves no pass, --fresh runs each", async () => {
  const had = new Set(["Flutter"]), p = { has: (n: string) => had.has(n), add: (n: string) => void had.add(n) };
  const f = fake({ bats: 1 });
  expect(await run([], { ...f.deps, passes: p })).toBe(1);
  expect(f.log[1]).toBe("coverage gate: Flutter: passed before with the same files");
  expect(f.calls.some((c) => c.startsWith("flutter"))).toBe(false);
  expect([...had].sort()).toEqual(["Flutter", "Kotlin", "TypeScript"]);
  const g = fake({});
  expect(await run(["--fresh"], { ...g.deps, passes: p })).toBe(0);
  expect(g.log.join()).not.toContain("passed before");
});
