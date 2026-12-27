// The phone's copy of the legal library (docs/agent.md): one SQLite file with the acts, the rulings and the notes.
// It is served to the signed-in phone, so what goes in is checked: only the `units` table and its index, only the acts we
// know, rulings from EUREKA, and the notes as docs/legal holds them NOW (never an older text that the library still has).
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACTS } from "./acts";
import { upsert } from "./db";
import { NOTES, noteRows } from "./library";

export interface CopyInfo { sha256: string; size: number }
const COLUMNS = "id kind source cite ref url date text";
const OURS = /^(units|units_fts(_data|_idx|_docsize|_config)?|units_a[id]|sqlite_autoindex_units_1)$/;

/** Throws when the library holds anything that is not public law or a ruling. */
export function assertPublic(db: Database): void {
  const odd = (db.query("SELECT name FROM sqlite_master").all() as { name: string }[]).filter((r) => !OURS.test(r.name));
  if (odd.length) throw new Error(`the legal library has an unknown table: ${odd[0]!.name}`);
  const cols = (db.query("PRAGMA table_info(units)").all() as { name: string }[]).map((c) => c.name).join(" ");
  if (cols !== COLUMNS) throw new Error("the legal library has other columns than we know");
  const acts = new Set(ACTS.map((a) => a.short));
  for (const r of db.query("SELECT DISTINCT kind, source FROM units WHERE kind <> 'note' OR kind IS NULL").all() as { kind: string; source: string }[]) {
    if (!(r.kind === "act" && acts.has(r.source)) && !(r.kind === "ruling" && r.source === "EUREKA")) {
      throw new Error(`the legal library has a source we do not know: ${r.kind} ${r.source}`);
    }
  }
}

const noteFiles = (notes: string) => readdirSync(notes).filter((f) => f.endsWith(".md")).sort();
const stamp = (f: string) => { const s = statSync(f); return `${s.mtimeMs}:${s.size}`; };

/** The newest copy in [dir], made again only when the library or a note changed; undefined: no library here. */
export function legalCopy(lib: string, dir: string, notes = NOTES): (CopyInfo & { file: string }) | undefined {
  if (!existsSync(lib)) return undefined;
  const key = [stamp(lib), ...noteFiles(notes).map((f) => `${f}:${stamp(join(notes, f))}`)].join("|");
  const meta = join(dir, "copy.json");
  if (existsSync(meta)) {
    const m = JSON.parse(readFileSync(meta, "utf8")) as CopyInfo & { key: string };
    const file = join(dir, `${m.sha256}.db`);
    if (m.key === key && existsSync(file) && statSync(file).size === m.size) return { sha256: m.sha256, size: m.size, file };
  }
  mkdirSync(dir, { recursive: true });
  const part = join(dir, "new.part");
  rmSync(part, { force: true });
  const src = new Database(lib, { readonly: true });
  const db = Database.deserialize(src.serialize()); // one consistent state, whatever writes to the library now
  src.close();
  try {
    assertPublic(db);
    db.run("DELETE FROM units WHERE kind = 'note'");
    for (const f of noteFiles(notes)) upsert(db, noteRows(f, readFileSync(join(notes, f), "utf8")));
    db.run("INSERT INTO units_fts(units_fts) VALUES ('optimize')");
    db.query("VACUUM INTO ?").run(part);
  } finally { db.close(); }
  const bytes = readFileSync(part), sha256 = createHash("sha256").update(bytes).digest("hex");
  const file = join(dir, `${sha256}.db`);
  renameSync(part, file);
  writeFileSync(meta, JSON.stringify({ key, sha256, size: bytes.length }));
  for (const f of readdirSync(dir)) if (f.endsWith(".db") && f !== `${sha256}.db`) rmSync(join(dir, f)); // a download that runs keeps its open file
  return { sha256, size: bytes.length, file };
}
