// Bundles the server for the browser (scripts/build_site_app.sh): the Node modules it imports are swapped here.
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out folder>");
const none = (names: string[]) => names.map((n) => `export const ${n} = () => { throw new Error("not in the browser: ${n}"); };`).join("\n");
const stubs: Record<string, string> = {
  "node:os": `export const homedir = () => "/visitor"; export const tmpdir = () => "/tmp";`,
  // spawnSync answers as Node does for a missing program (no poppler: a PDF has no page count, and no 500).
  "node:child_process": none(["execFileSync", "spawn", "execFile"]) + "\nexport const spawnSync = () => ({ status: null });",
  "node:crypto": none(["createCipheriv", "createHash", "createSign", "publicEncrypt", "randomBytes", "randomInt", "timingSafeEqual", "X509Certificate"]) + "\nexport const constants = {};",
  "node:tls": "export default {};",
  "node:readline": none(["createInterface"]),
  "node:stream": "",
  "bun:sqlite": "export class Database {}",
};
const result = await Bun.build({
  entrypoints: [join(import.meta.dir, "server.ts")],
  outdir: out,
  target: "browser",
  format: "esm",
  minify: true,
  // Modules of the server read process.env as they load; a page has no process.
  banner: 'globalThis.process??={env:{},cwd:()=>"/",argv:[],platform:"browser"};',
  define: { "import.meta.dir": '"/site"', "import.meta.path": '"/site/x"', "import.meta.main": "false" },
  plugins: [{
    name: "browser-node",
    setup(b) {
      b.onResolve({ filter: /^(node:fs|fs)$/ }, () => ({ path: join(import.meta.dir, "memfs.ts") }));
      b.onResolve({ filter: /^(node:(os|child_process|crypto|tls|readline|stream)|bun:sqlite)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path]!, loader: "js" }));
    },
  }],
});
if (!result.success) { console.error(result.logs); process.exit(1); }
