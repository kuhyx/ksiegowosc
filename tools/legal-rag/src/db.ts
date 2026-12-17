// The tax agent's library: one row per cited unit (an article, a ustęp, a part of a docs/legal note, a ruling),
// searched with SQLite FTS5 (bm25). Polish words change their endings, so each query word becomes a prefix.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DB_PATH = join(homedir(), ".local/share/ksiegowosc/legal.db");

export type Kind = "act" | "note" | "ruling";
export interface Row {
  kind: Kind;
  source: string; // "PIT", "docs/legal/korekty.md", "EUREKA"
  cite: string; // "art. 22p ust. 4 PIT", "docs/legal/x.md: heading", "0112-KDSL1-1.4011.775.2026.2.KM"
  ref: string; // "Dz.U. 2026 poz. 592" or the date of a ruling
  url: string;
  date: string; // the date of the text (consolidated text, note check, ruling)
  text: string;
}
export interface Hit extends Row { score: number; snippet: string }

export function openDb(path = DB_PATH): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.run(`CREATE TABLE IF NOT EXISTS units (id INTEGER PRIMARY KEY, kind TEXT, source TEXT, cite TEXT UNIQUE,
    ref TEXT, url TEXT, date TEXT, text TEXT)`);
  db.run(`CREATE VIRTUAL TABLE IF NOT EXISTS units_fts USING fts5(cite, text, content='units', content_rowid='id',
    tokenize='unicode61 remove_diacritics 2')`);
  db.run(`CREATE TRIGGER IF NOT EXISTS units_ai AFTER INSERT ON units BEGIN
    INSERT INTO units_fts(rowid, cite, text) VALUES (new.id, new.cite, new.text); END`);
  db.run(`CREATE TRIGGER IF NOT EXISTS units_ad AFTER DELETE ON units BEGIN
    INSERT INTO units_fts(units_fts, rowid, cite, text) VALUES ('delete', old.id, old.cite, old.text); END`);
  return db;
}

/** Put rows in; a row with the same cite takes the place of the old one. */
export function upsert(db: Database, rows: Row[]): void {
  const del = db.prepare("DELETE FROM units WHERE cite = ?");
  const ins = db.prepare("INSERT INTO units (kind, source, cite, ref, url, date, text) VALUES (?, ?, ?, ?, ?, ?, ?)");
  db.transaction(() => {
    for (const r of rows) { del.run(r.cite); ins.run(r.kind, r.source, r.cite, r.ref, r.url, r.date, r.text); }
  })();
}

/** Drop every row of one source (before a new consolidated text goes in). */
export const dropSource = (db: Database, source: string) => db.run("DELETE FROM units WHERE source = ?", [source]);

const STOP = new Set(("a albo ale and are as at be by czy dla do for from i in is it jak jest jaki jaka jakie kiedy ktory ktora "
  + "ktore lub mam mi mnie moge moj my na nie o od of on or po przez sie sa ta tak te the to w we what when z za ze").split(" "));
// FTS5 remove_diacritics drops ą ę ó ś ż ź ć ń marks but keeps ł (no decomposition), so the query keeps ł too.
const fold = (w: string) => w.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** "Czy mogę odliczyć internet?" -> "mog* OR odlicz* OR internet*" (stems of 4-6 letters); op "AND" needs each word. */
export function ftsQuery(q: string, op: "OR" | "AND" = "OR"): string {
  const words = (fold(q).match(/[\p{L}\d]+/gu) ?? []).filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)));
  const terms = [...new Set(words.map((w) => (/\d/.test(w) || w.length <= 4 ? w : w.slice(0, Math.max(4, Math.min(6, w.length - 2))))))];
  return terms.map((t) => `"${t}"*`).join(` ${op} `);
}

/** A cite asked for by name: "art. 22p PIT", "art 6 ust 2 pit", "art. 117ba § 3 OP", "§ 2 RMF-odsetki". */
export function citeQuery(q: string): { art: string; ust?: string; act: string } | undefined {
  const m = q.trim().match(/^(?:art\.?\s*(\d+[a-z]*)|§\s*(\d+[a-z]*))(?:\s+(?:ust\.?\s*(\d+[a-z]*)|§\s*(\d+[a-z]*)))?\s+([\p{L}-]+)$/iu);
  if (!m) return undefined;
  const ust = m[3]?.toLowerCase() ?? (m[4] ? `§ ${m[4].toLowerCase()}` : undefined);
  return { art: m[1] ? m[1].toLowerCase() : `§ ${m[2]}`, ust, act: m[5]!.toUpperCase() };
}

export function search(db: Database, q: string, k = 8, kind?: Kind): Hit[] {
  const c = citeQuery(q);
  if (c) {
    const head = c.art.startsWith("§") ? c.art : `art. ${c.art}`;
    const sub = (u: string) => (u.startsWith("§") ? u : `ust. ${u}`);
    const pats = c.ust ? [`${head} ${sub(c.ust)} ${c.act}%`] : [`${head} ${c.act}%`, `${head} ust. % ${c.act}%`, `${head} § % ${c.act}%`];
    const find = (ps: string[]) => db.query(`SELECT * FROM units WHERE ${ps.map(() => "upper(cite) LIKE upper(?)").join(" OR ")} ORDER BY id`)
      .all(...ps) as Row[];
    let rows = find(pats);
    // A short article is kept whole: "art. 12 § 5 OP" then gives all of art. 12.
    if (!rows.length && c.ust) rows = find([`${head} ${c.act}`, `${head} ${c.act} (cz. %)`]);
    if (rows.length) return rows.slice(0, Math.max(k, 40)).map((r) => ({ ...r, score: 0, snippet: r.text.slice(0, 300) }));
  }
  // Units with every word first, then units with any word.
  const all = ftsMatch(db, ftsQuery(q, "AND"), k, kind);
  if (all.length >= k) return all;
  const seen = new Set(all.map((h) => h.cite));
  return [...all, ...ftsMatch(db, ftsQuery(q, "OR"), k, kind).filter((h) => !seen.has(h.cite))].slice(0, k);
}

function ftsMatch(db: Database, m: string, k: number, kind?: Kind): Hit[] {
  if (!m) return [];
  const rows = db.query(`SELECT u.*, bm25(units_fts, 2.0, 1.0) AS score,
      snippet(units_fts, 1, '[', ']', ' … ', 40) AS snippet
    FROM units_fts JOIN units u ON u.id = units_fts.rowid
    WHERE units_fts MATCH ? ${kind ? "AND u.kind = ?" : ""} ORDER BY score LIMIT ?`)
    .all(...(kind ? [m, kind, k] : [m, k])) as (Row & { score: number; snippet: string })[];
  return rows;
}

/** How to cite a hit: the unit, the act and its Dz.U. place, and the date of the text. */
export const citation = (h: Row) =>
  h.kind === "act" ? `${h.cite} (${h.ref}, tekst jednolity z ${h.date})`
  : h.kind === "ruling" ? `${h.cite} (${h.ref}) ${h.url}`
  : `${h.cite} (sprawdzone ${h.date})`;

export const stats = (db: Database) =>
  db.query("SELECT kind, source, count(*) AS n, max(date) AS date FROM units GROUP BY kind, source ORDER BY kind, source").all() as
    { kind: Kind; source: string; n: number; date: string }[];
