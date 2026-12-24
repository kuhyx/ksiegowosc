import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, search, stats } from "./db";
import { EUREKA_HOST } from "./eureka";
import { ACTS, actDate, actRows, buildLocal, fetchRulings, syncTopics, TOPICS } from "./library";
import { actPath } from "./acts";

/** A fake EUREKA: n results per search, one short text per ruling; it records every URL. */
const fakeEureka = (urls: string[] = []) => async (url: string, init?: { method?: string; body?: string }) => {
  urls.push(`${init?.method} ${url}`);
  if (url.includes("/wyszukiwarka/")) {
    const q = JSON.parse(init!.body!).searchQuery as string;
    const size = Number(new URL(url).searchParams.get("size"));
    return { status: 200, json: async () => ({ results: Array.from({ length: size }, (_, i) => ({ ID_INFORMACJI: String(i + 1), SYG: `${q.slice(0, 12)}-${i + 1}`, DT_WYD: "2026-12-01T00:00:00Z", TEZA: `Teza ${q}`, KATEGORIA_INFORMACJI: "Interpretacja indywidualna" })) }) };
  }
  return { status: 200, json: async () => ({ dokument: { fields: [{ key: "TRESC_INTERESARIUSZ", value: `<p>Uzasadnienie ${url.split("/").at(-1)}</p>` }] } }) };
};

test("buildLocal: every act in the sources folder and every note, a rebuild replaces the old rows", () => {
  const dir = mkdtempSync(join(tmpdir(), "legal-rag-lib-"));
  try {
    const sources = join(dir, "sources"), notes = join(dir, "notes");
    mkdirSync(sources); mkdirSync(notes);
    writeFileSync(actPath(ACTS[0]!, sources), "Warszawa, dnia 2 maja 2026 r.\nArt. 1. Pierwszy. Art. 2. Drugi.");
    writeFileSync(join(notes, "b.md"), "# B\n\n## One\n\ntext\n\n## Two\n\nmore\n");
    writeFileSync(join(notes, "a.md"), "# A\n\nWe checked this law on 2026-12-01.\n\n## Only\n\nx\n");
    writeFileSync(join(notes, "skip.txt"), "not a note");
    const db = openDb(":memory:");
    expect(buildLocal(db, sources, notes)).toEqual({ PIT: 2, "docs/legal/a.md": 1, "docs/legal/b.md": 2 });
    writeFileSync(actPath(ACTS[0]!, sources), "Art. 1. Jeden.");
    buildLocal(db, sources, notes);
    expect(stats(db).find((s) => s.source === "PIT")).toEqual({ kind: "act", source: "PIT", n: 1, date: "" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an act with no articles is kept whole; a date in an unknown month gives none", () => {
  const rows = actRows(ACTS[0]!, "Tekst bez artykułów, dnia 5 brumaire 2026 r.");
  expect(rows.map((r) => r.cite)).toEqual(["PIT (całość)"]);
  expect(rows[0]!.text).toStartWith(`${ACTS[0]!.title}. Tekst`);
  expect(actDate("dnia 5 brumaire 2026 r.")).toBe("");
  expect(actDate("nic")).toBe("");
});

test("fetchRulings and syncTopics: EUREKA only, every ruling saved and findable", async () => {
  const urls: string[] = [];
  const db = openDb(":memory:");
  const heads = await fetchRulings(db, "import usług", 2, fakeEureka(urls));
  expect(heads.map((h) => h.sig)).toEqual(["import usług-1", "import usług-2"]);
  expect(search(db, "Uzasadnienie", 5, "ruling").length).toBe(2);
  expect(await syncTopics(openDb(":memory:"), 1, fakeEureka(urls))).toBe(TOPICS.length);
  expect(urls.every((u) => new URL(u.split(" ")[1]!).host === EUREKA_HOST)).toBe(true);
});
