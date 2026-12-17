// Fill the library: the acts in data/sources, the notes in docs/legal, and rulings from EUREKA.
import type { Database } from "bun:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ACTS, type Act, actPath, actUrl, presentActs, SOURCES } from "./acts";
import { dropSource, type Row, upsert } from "./db";
import { type Fetch, getRuling, rulingRows, searchRulings } from "./eureka";
import { flatten, splitAct, splitNote, unitCite } from "./split";

export const NOTES = join(import.meta.dir, "../../../docs/legal");
const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

/** "Warszawa, dnia 30 kwietnia 2026 r." at the head of an act -> "2026-04-30". */
export function actDate(raw: string): string {
  const m = flatten(raw.slice(0, 3000)).match(/dnia (\d{1,2}) (\p{L}+) (\d{4}) r\./u);
  const mi = m ? MONTHS.indexOf(m[2]!) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : "";
}

export function actRows(a: Act, raw: string): Row[] {
  const date = actDate(raw);
  const units = splitAct(raw);
  const base = { kind: "act" as const, source: a.short, ref: a.cite, url: actUrl(a), date };
  if (!units.length) return [{ ...base, cite: `${a.short} (całość)`, text: `${a.title}. ${flatten(raw)}`.slice(0, 6000) }];
  return units.map((u) => ({ ...base, cite: unitCite(u, a.short), text: u.text }));
}

export function noteRows(file: string, md: string): Row[] {
  const date = md.match(/We checked this law on (\d{4}-\d{2}-\d{2})/)?.[1] ?? "";
  return splitNote(md).map((s) => ({
    kind: "note", source: `docs/legal/${file}`, cite: `docs/legal/${file}: ${s.heading}`, ref: "notatka projektu",
    url: `docs/legal/${file}`, date, text: s.text,
  }));
}

/** Index every act present in data/sources and every docs/legal note; returns rows per source. */
export function buildLocal(db: Database, sources = SOURCES, notes = NOTES): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of presentActs(sources)) {
    const rows = actRows(a, readFileSync(actPath(a, sources), "utf8"));
    dropSource(db, a.short);
    upsert(db, rows);
    out[a.short] = rows.length;
  }
  for (const f of readdirSync(notes).filter((f) => f.endsWith(".md")).sort()) {
    const rows = noteRows(f, readFileSync(join(notes, f), "utf8"));
    dropSource(db, `docs/legal/${f}`);
    upsert(db, rows);
    out[`docs/legal/${f}`] = rows.length;
  }
  return out;
}

/** Fetch the newest rulings for a question from EUREKA and keep them; returns their heads. */
export async function fetchRulings(db: Database, q: string, n = 5, f?: Fetch) {
  const heads = await searchRulings(q, n, f);
  for (const h of heads) upsert(db, rulingRows(h, await getRuling(h.id, f)));
  return heads;
}

/** The topics of this firm (see docs/legal); `sync` pulls the newest rulings on each. */
export const TOPICS = [
  "import usług art. 28b usługi programistyczne kontrahent spoza UE",
  "faktura do kontrahenta zagranicznego KSeF",
  "JPK_V7M K_11 świadczenie usług poza terytorium kraju",
  "skala podatkowa zaliczki PIT-5 kwota zmniejszająca podatek",
  "składka zdrowotna skala podatkowa roczne rozliczenie",
  "preferencyjne składki ZUS po uldze na start",
  "biała lista rachunek art. 22p zawiadomienie ZAW-NR",
  "czynny żal korekta deklaracji odsetki",
  "wspólne rozliczenie małżonków działalność gospodarcza skala",
  "ulga internetowa ulga na dzieci działalność gospodarcza",
];

export async function syncTopics(db: Database, n = 3, f?: Fetch): Promise<number> {
  let k = 0;
  for (const t of TOPICS) k += (await fetchRulings(db, t, n, f)).length;
  return k;
}

export { ACTS };
