// What the coverage gate (coverage-gate.ts) reads: the tracked sources of each part, and the four kinds of report.
import { isAbsolute, relative } from "node:path";

export interface FileCov { lf: number; lh: number; fnf: number; fnh: number }
export interface Gap { file: string; why: string }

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
