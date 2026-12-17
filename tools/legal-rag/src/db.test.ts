import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citation, dropSource, ftsQuery, openDb, type Row, search, stats, upsert } from "./db";

const row = (r: Partial<Row>): Row => ({ kind: "act", source: "PIT", cite: "art. 1 PIT", ref: "Dz.U. 2026 poz. 592", url: "u", date: "2026-04-30", text: "podatek dochodowy", ...r });

test("db: a file db makes its folder; stats per source; dropSource empties one source", () => {
  const dir = mkdtempSync(join(tmpdir(), "legal-rag-db-"));
  try {
    const path = join(dir, "sub", "legal.db");
    const db = openDb(path);
    expect(existsSync(path)).toBe(true);
    upsert(db, [row({}), row({ cite: "art. 2 PIT", date: "2026-05-01" }), row({ kind: "ruling", source: "EUREKA", cite: "SIG-1", ref: "Interpretacja, 2026-01-02", url: "https://eureka.mf.gov.pl/informacje/podglad/1", text: "ulga" })]);
    expect(stats(db)).toEqual([
      { kind: "act", source: "PIT", n: 2, date: "2026-05-01" },
      { kind: "ruling", source: "EUREKA", n: 1, date: "2026-04-30" },
    ]);
    dropSource(db, "PIT");
    expect(stats(db).map((s) => s.source)).toEqual(["EUREKA"]);
    expect(citation(search(db, "ulga", 1, "ruling")[0]!)).toBe("SIG-1 (Interpretacja, 2026-01-02) https://eureka.mf.gov.pl/informacje/podglad/1");
    expect(search(db, "ulga", 5, "act")).toEqual([]);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("search: only stop words find nothing; a unit name not in the library falls back to words", () => {
  const db = openDb(":memory:");
  upsert(db, [row({})]);
  expect(ftsQuery("czy to jest")).toBe("");
  expect(search(db, "czy to jest")).toEqual([]);
  const words = (q: string) => search(db, q).map((h) => [h.cite, h.score !== 0]);
  expect(words("art. 99 PIT")).toEqual([["art. 1 PIT", true]]); // by words, not by name
  expect(words("art. 1 ust. 9 PIT")).toEqual([["art. 1 PIT", false]]); // short article kept whole
  expect(words("art. 2 ust. 9 PIT")).toEqual([["art. 1 PIT", true]]);
  expect(words("§ 2 PIT")).toEqual([["art. 1 PIT", true]]);
  expect(search(db, "podatek", 1).map((h) => h.cite)).toEqual(["art. 1 PIT"]);
});
