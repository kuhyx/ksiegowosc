import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { citation, citeQuery, ftsQuery, openDb, search, upsert } from "./db";
import { EUREKA_HOST, getRuling, htmlText, rulingRows, searchRulings } from "./eureka";
import { handle } from "./mcp";
import { actDate, actRows, noteRows } from "./library";
import { ACTS } from "./acts";
import { maskIds } from "./tools";
import { splitAct, unitCite } from "./split";

const PIT = ACTS[0]!;
const RAW = `DZIENNIK USTAW
Warszawa, dnia 30 kwietnia 2026 r.
Poz. 592
OBWIESZCZENIE
1) art. 5 ustawy z dnia 1 lipca 2025 r. o zmianie ustawy, który stanowi: „Art. 5. Ustawa wchodzi w życie z dniem 1 stycznia 2026 r.”
Załącznik do obwieszczenia Marszałka Sejmu
Art. 1. Ustawa reguluje opodatkowanie podatkiem dochodowym.
Art. 5. Za terytorium uważa się też strefę ekonomiczną.
Dziennik Ustaw – 2 – Poz. 592
Art. 6. 1. Małżonkowie podlegają odrębnemu opodatkowaniu. 2. Małżonkowie pozostający we wspólności mogą być opo-
datkowani łącznie, w myśl ust. 3. Zasada wyrażona w ust. 2 ma zastosowanie. 2a. Wniosek może być wyrażony przez jednego z małżonków. ${"Treść. ".repeat(400)}
Art. 7. (uchylony)
`;

test("split: the act starts in the annex, a long article goes per ustęp, a quoted 'ust. 3.' is no ustęp", () => {
  const us = splitAct(RAW);
  expect(us.map((u) => unitCite(u, "PIT"))).toEqual(["art. 1 PIT", "art. 5 PIT", "art. 6 ust. 1 PIT", "art. 6 ust. 2 PIT", "art. 6 ust. 2a PIT"]);
  expect(us[1]!.text).toContain("strefę ekonomiczną");
  expect(us[3]!.text).toStartWith("Art. 6. 2. Małżonkowie");
  expect(us[3]!.text).toContain("opodatkowani łącznie"); // hyphen at a line end joined
  expect(us.some((u) => u.text.includes("Dziennik Ustaw"))).toBe(false);
  expect(actDate(RAW)).toBe("2026-04-30");
});

test("split: an article in § parts (OP, KKS) goes per §; 'art. 2.' inside is no cut", () => {
  const raw = `Art. 117ba. § 1. Podatnik odpowiada solidarnie, o czym mowa w art. 2. Zasada. § 2. Przepisu § 1 nie stosuje się. ${"Treść. ".repeat(400)} § 3. Koniec. Art. 118. Inny przepis.`;
  const us = splitAct(raw);
  expect(us.map((u) => unitCite(u, "OP"))).toEqual(["art. 117ba § 1 OP", "art. 117ba § 2 OP", "art. 117ba § 3 OP", "art. 118 OP"]);
  expect(us[1]!.text).toStartWith("Art. 117ba. § 2. Przepisu");
  expect(citeQuery("art. 117ba § 3 OP")).toEqual({ art: "117ba", ust: "§ 3", act: "OP" });
  const db = openDb(":memory:");
  upsert(db, actRows({ ...PIT, short: "OP" }, raw));
  expect(search(db, "art. 117ba OP").map((h) => h.cite)).toEqual(["art. 117ba § 1 OP", "art. 117ba § 2 OP", "art. 117ba § 3 OP"]);
  expect(search(db, "art. 117ba § 2 OP").map((h) => h.cite)).toEqual(["art. 117ba § 2 OP"]);
  upsert(db, actRows({ ...PIT, short: "OP" }, "Art. 12. § 1. Krótki. § 5. Dzień wolny. Art. 13. (uchylony) Rozdział 2 Organy"));
  expect(search(db, "art. 12 § 5 OP").map((h) => h.cite)).toEqual(["art. 12 OP"]); // short: kept whole
  expect(search(db, "art. 13 OP").some((h) => h.cite.startsWith("art. 13 "))).toBe(false); // repealed
});

const lib = () => {
  const db = openDb(":memory:");
  upsert(db, actRows(PIT, RAW));
  upsert(db, noteRows("x.md", "# This note sets X\n\nWe checked this law on 2026-12-04.\n\n## Joint form\n\n- The `art. 6` joint form.\n"));
  return db;
};

test("search: by unit name, and by Polish words in any ending; each hit cites act, Dz.U. and text date", () => {
  const db = lib();
  expect(citeQuery("art 6 ust. 2a pit")).toEqual({ art: "6", ust: "2a", act: "PIT" });
  expect(search(db, "art. 6 PIT").map((h) => h.cite)).toEqual(["art. 6 ust. 1 PIT", "art. 6 ust. 2 PIT", "art. 6 ust. 2a PIT"]);
  const h = search(db, "wspólność małżonków", 1)[0]!;
  expect(h.cite).toBe("art. 6 ust. 2 PIT");
  expect(citation(h)).toBe("art. 6 ust. 2 PIT (Dz.U. 2026 poz. 592, tekst jednolity z 2026-04-30)");
  expect(citation(search(db, "joint form", 1)[0]!)).toBe("docs/legal/x.md: Joint form (sprawdzone 2026-12-04)");
  expect(ftsQuery("Czy mogę odliczyć internet?")).toBe(`"odlicz"* OR "intern"*`);
});

test("EUREKA: only its host, search and one ruling read, HTML made plain", async () => {
  const urls: string[] = [];
  const f = async (url: string, init?: { method?: string; body?: string }) => {
    urls.push(`${init?.method} ${url}`);
    if (url.includes("/wyszukiwarka/")) {
      expect(JSON.parse(init!.body!).searchQuery).toBe("import usług");
      return { status: 200, json: async () => ({ results: [{ ID_INFORMACJI: "7", SYG: "0114-KDIP1", DT_WYD: "2026-12-02T07:42:19Z", TEZA: "Teza", KATEGORIA_INFORMACJI: ["Interpretacja indywidualna"] }] }) };
    }
    return { status: 200, json: async () => ({ dokument: { fields: [{ key: "TRESC_INTERESARIUSZ", value: "<p>Uzasadnienie&nbsp;<b>art. 28b</b></p>" }] } }) };
  };
  const [h] = await searchRulings("import usług", 3, f);
  expect(h).toEqual({ id: "7", sig: "0114-KDIP1", date: "2026-12-02", title: "Teza", kind: "Interpretacja indywidualna" });
  expect(await getRuling("7", f)).toBe("Uzasadnienie art. 28b");
  expect(urls.every((u) => new URL(u.split(" ")[1]!).host === EUREKA_HOST)).toBe(true);
  expect(getRuling("../x", f)).rejects.toThrow();
  expect(rulingRows(h!, "t")[0]!.url).toBe("https://eureka.mf.gov.pl/informacje/podglad/7");
  expect(htmlText("a<br>b &amp; c")).toBe("a\nb & c");
});

test("no source file names any other host than the ones we allow", () => {
  const ok = new Set(["api.sejm.gov.pl", "eureka.mf.gov.pl"]);
  for (const f of readdirSync(import.meta.dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
    for (const m of readFileSync(join(import.meta.dir, f), "utf8").matchAll(/https:\/\/([a-z0-9.-]+)/g)) expect(ok.has(m[1]!)).toBe(true);
  }
});

test("MCP: initialize, tools/list, tools/call search_law; errors come back as tool errors", async () => {
  const db = lib();
  const init = (await handle(db, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as any;
  expect(init.result.capabilities).toEqual({ tools: {} });
  expect(await handle(db, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeUndefined();
  const list = (await handle(db, { jsonrpc: "2.0", id: 2, method: "tools/list" })) as any;
  expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["search_law", "get_provision", "search_rulings", "library_status", "run_check"]);
  const r = (await handle(db, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_provision", arguments: { cite: "art. 6 ust. 2a PIT" } } })) as any;
  expect(r.result.content[0].text).toStartWith("■ art. 6 ust. 2a PIT (Dz.U. 2026 poz. 592");
  const bad = (await handle(db, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "run_check", arguments: { what: "rm" } } })) as any;
  expect(bad.result.isError).toBe(true);
});

test("a check's output never shows a NIP or PESEL", () => {
  expect(maskIds("NIP 1234567890, PESEL 90010112345, 123-456-78-90, 2026-11")).toBe("NIP <NIP>, PESEL <PESEL>, <NIP>, 2026-11");
});
