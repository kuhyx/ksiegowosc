// Made-up units only. The search cases are shared with the phone: apps/app/test/legal_test.dart reads the same file.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legalCopy } from "./copy";
import { citation, ftsQuery, type Kind, openDb, type Row, search, stats, upsert } from "./db";

interface Cases { rows: (Row & { citation: string })[]; cases: { q: string; k: number; kind?: Kind; or: string; and: string; cites: string[] }[] }
const shared = JSON.parse(readFileSync(join(import.meta.dir, "../search-cases.json"), "utf8")) as Cases;

test("search: the cases shared with the phone", () => {
  const db = openDb(":memory:");
  upsert(db, shared.rows);
  for (const r of shared.rows) expect(citation(r)).toBe(r.citation);
  for (const c of shared.cases) {
    expect([c.q, ftsQuery(c.q), ftsQuery(c.q, "AND")]).toEqual([c.q, c.or, c.and]);
    expect([c.q, search(db, c.q, c.k, c.kind).map((h) => h.cite)]).toEqual([c.q, c.cites]);
  }
});

const place = () => {
  const d = mkdtempSync(join(tmpdir(), "legal-copy-")), notes = join(d, "notes"), lib = join(d, "legal.db");
  mkdirSync(notes);
  writeFileSync(join(notes, "proba.md"), "# Proba\n\n## Temat\n\nWe checked this law on 2020-02-03.\n\nNowy tekst notatki.\n");
  return { d, notes, lib, dir: join(d, "copy") };
};

test("copy: no library, no copy; the hash is the file's; the notes are today's, never the library's old text", () => {
  const { notes, lib, dir } = place();
  expect(legalCopy(lib, dir, notes)).toBeUndefined();
  const db = openDb(lib);
  upsert(db, [...shared.rows.filter((r) => r.kind !== "note"),
    { kind: "note", source: "docs/legal/proba.md", cite: "docs/legal/proba.md: Stare", ref: "", url: "", date: "", text: "stary prywatny tekst" }]);
  const one = legalCopy(lib, dir, notes)!;
  const bytes = readFileSync(one.file);
  expect([bytes.length, createHash("sha256").update(bytes).digest("hex")]).toEqual([one.size, one.sha256]);
  expect(bytes.includes("prywatny")).toBe(false);
  const got = new Database(one.file, { readonly: true });
  expect(search(got, "art. 22p PIT").map((h) => h.cite)).toEqual(["art. 22p ust. 1 PIT", "art. 22p ust. 4 PIT"]);
  expect(search(got, "nowy tekst notatki")[0]!.source).toBe("docs/legal/proba.md");
  expect(stats(got).find((s) => s.kind === "note")!.n).toBe(1);
  got.close();
  expect(legalCopy(lib, dir, notes)).toEqual(one); // nothing changed: the same file
  upsert(db, [{ ...shared.rows[0]!, text: "zmieniony przepis o podatku" }]);
  const two = legalCopy(lib, dir, notes)!;
  expect(two.sha256).not.toBe(one.sha256);
  expect(readdirSync(dir).filter((f) => f.endsWith(".db"))).toEqual([`${two.sha256}.db`]);
  db.close();
});

test("copy: refuses a library that holds anything but public law", () => {
  const bad: ((db: Database) => void)[] = [
    (db) => db.run("CREATE TABLE books (x)"),
    (db) => db.run("ALTER TABLE units ADD COLUMN mine TEXT"),
    (db) => upsert(db, [{ ...shared.rows[0]!, source: "BANK", cite: "x" }]),
    (db) => upsert(db, [{ ...shared.rows[0]!, kind: "invoice" as Kind, cite: "x" }]),
  ];
  for (const spoil of bad) {
    const { notes, lib, dir } = place(), db = openDb(lib);
    upsert(db, shared.rows);
    spoil(db);
    db.close();
    expect(() => legalCopy(lib, dir, notes)).toThrow("the legal library has");
  }
});
