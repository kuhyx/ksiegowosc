// The browser build's disk: node:fs over a map in memory, saved to IndexedDB by server.ts.
import { Buffer } from "buffer";

interface Node { data: Buffer | null; mtime: number } // data null: a folder
export const files = new Map<string, Node>([["/", { data: null, mtime: 0 }]]);
export let dirty = false;
export const clean = () => { dirty = false; };
const touch = () => { dirty = true; };

const norm = (p: unknown) => {
  const out: string[] = [];
  for (const part of String(p).split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return "/" + out.join("/");
};
const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
const fail = (code: string, p: string): never => { throw Object.assign(new Error(`${code}: ${p}`), { code }); };
const node = (p: unknown) => files.get(norm(p)) ?? fail("ENOENT", norm(p));

export const existsSync = (p: unknown) => files.has(norm(p));
export function mkdirSync(p: unknown, o?: { recursive?: boolean }) {
  const path = norm(p);
  if (files.has(path)) return o?.recursive ? undefined : fail("EEXIST", path);
  if (!files.has(parent(path))) o?.recursive ? mkdirSync(parent(path), o) : fail("ENOENT", path);
  files.set(path, { data: null, mtime: Date.now() });
  touch();
}
export function writeFileSync(p: unknown, data: string | Uint8Array) {
  const path = norm(p);
  if (!files.has(parent(path))) fail("ENOENT", path);
  files.set(path, { data: Buffer.from(data as never), mtime: Date.now() });
  touch();
}
export function readFileSync(p: unknown, o?: string | { encoding?: string }): any {
  const data = node(p).data ?? fail("EISDIR", norm(p));
  const enc = typeof o === "string" ? o : o?.encoding;
  return enc ? data.toString(enc as BufferEncoding) : Buffer.from(data);
}
const under = (path: string) => [...files.keys()].filter((k) => k !== path && k.startsWith(path === "/" ? "/" : path + "/"));
export function readdirSync(p: unknown, o?: { withFileTypes?: boolean; recursive?: boolean }): any[] {
  const path = norm(p);
  if (node(path).data) fail("ENOTDIR", path);
  const cut = path === "/" ? 1 : path.length + 1;
  const names = under(path).map((k) => k.slice(cut)).filter((n) => o?.recursive || !n.includes("/")).sort();
  if (!o?.withFileTypes) return names;
  return names.map((n) => ({ name: n, parentPath: path, ...kind(files.get(norm(`${path}/${n}`))!) }));
}
const kind = (n: Node) => ({ isFile: () => !!n.data, isDirectory: () => !n.data, isSymbolicLink: () => false });
export function statSync(p: unknown) {
  const n = node(p);
  return { ...kind(n), size: n.data?.length ?? 0, mtimeMs: n.mtime, mtime: new Date(n.mtime), mode: 0o600 };
}
export const lstatSync = statSync;
export function rmSync(p: unknown, o?: { recursive?: boolean; force?: boolean }) {
  const path = norm(p);
  if (!files.has(path)) return o?.force ? undefined : fail("ENOENT", path);
  for (const k of under(path)) files.delete(k);
  if (path !== "/") files.delete(path);
  touch();
}
export const unlinkSync = rmSync;
export function renameSync(a: unknown, b: unknown) {
  const from = norm(a), to = norm(b), n = node(from);
  for (const k of under(from)) { files.set(to + k.slice(from.length), files.get(k)!); files.delete(k); }
  files.set(to, n);
  files.delete(from);
  touch();
}
export const copyFileSync = (a: unknown, b: unknown) => writeFileSync(b, readFileSync(a));
export const chmodSync = () => {};
let temps = 0;
export function mkdtempSync(prefix: string) {
  const path = `${prefix}${++temps}`;
  mkdirSync(path, { recursive: true });
  return path;
}
export default { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, lstatSync, rmSync, unlinkSync, renameSync, copyFileSync, chmodSync, mkdtempSync };
