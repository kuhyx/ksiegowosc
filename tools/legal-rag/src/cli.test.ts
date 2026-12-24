import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACTS, actPath, SEJM_HOST } from "./acts";
import { openDb } from "./db";
import { EUREKA_HOST } from "./eureka";
import { run } from "./cli";

const [PIT, VAT, OP, KKS] = ACTS as [typeof ACTS[0], typeof ACTS[0], typeof ACTS[0], typeof ACTS[0]];
const notice = (a: typeof PIT, eli: string) => ({ ELI: eli, title: `Obwieszczenie w sprawie jednolitego tekstu ustawy o ${a.search}`, promulgation: "2027-01-02" });

/** Fake sejm + EUREKA: never the network. PIT is the newest, VAT and OP have newer texts; the KKS PDF fails. */
const fake = (urls: string[]) => async (url: string, init?: { method?: string; body?: string }) => {
  urls.push(url);
  const u = new URL(url);
  const title = u.searchParams.get("title");
  const items = title === PIT.search ? [notice(PIT, PIT.eli)] : title === VAT.search ? [notice(VAT, "DU/2027/5")]
    : title === OP.search ? [notice(OP, "DU/2027/6")] : title === KKS.search && urls.includes("kks") ? [notice(KKS, "DU/2027/7")] : [];
  if (url.endsWith("/2027/7/text.pdf")) return { status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
  if (url.endsWith("text.pdf")) return { status: 200, json: async () => ({}), arrayBuffer: async () => new TextEncoder().encode("%PDF").buffer as ArrayBuffer };
  if (u.pathname.includes("/wyszukiwarka/")) {
    const size = Number(u.searchParams.get("size"));
    return { status: 200, json: async () => ({ results: Array.from({ length: size }, (_, i) => ({ ID_INFORMACJI: String(i + 1), SYG: `${JSON.parse(init!.body!).searchQuery}-${i}`, DT_WYD: "2026-12-01", TEZA: "Teza ".repeat(60), KATEGORIA_INFORMACJI: "Interpretacja" })) }), arrayBuffer: async () => new ArrayBuffer(0) };
  }
  if (u.host === EUREKA_HOST) return { status: 200, json: async () => ({ dokument: { fields: [{ key: "TRESC", value: "Uzasadnienie" }] } }), arrayBuffer: async () => new ArrayBuffer(0) };
  return { status: 200, json: async () => ({ items }), arrayBuffer: async () => new ArrayBuffer(0) };
};

test("cli: every command against a temp library, fake sejm/EUREKA and a fake pdftotext", async () => {
  const dir = mkdtempSync(join(tmpdir(), "legal-rag-cli-"));
  try {
    const sources = join(dir, "sources"), notes = join(dir, "notes");
    mkdirSync(sources); mkdirSync(notes);
    writeFileSync(actPath(PIT, sources), "Warszawa, dnia 30 kwietnia 2026 r.\nArt. 1. Podatek dochodowy. Art. 2. Inny przepis.");
    writeFileSync(join(notes, "n.md"), "# N\n\nWe checked this law on 2026-12-04.\n\n## Ulga\n\nUlga przykładowa.\n");
    writeFileSync(join(sources, "DU_2027_6.pdf"), "old");
    const db = openDb(":memory:");
    const urls: string[] = [];
    const execs: string[][] = [];
    let log: string[] = [];
    const deps = { db, fetch: fake(urls), log: (s: string) => log.push(s), sources, notes, exec: (c: string, a: string[]) => execs.push([c, ...a]) };
    const cli = async (...argv: string[]) => { log = []; expect(await run(argv, deps)).toBe(0); return log; };

    expect(await cli("build")).toEqual(["PIT\t2", "docs/legal/n.md\t1"]);
    expect(await cli("search", "podatek")).toEqual(["■ art. 1 PIT (Dz.U. 2026 poz. 592, tekst jednolity z 2026-04-30)\n  Art. 1. [Podatek] dochodowy.\n"]);
    expect(await cli("fetch-acts")).toEqual([`PIT: ${PIT.cite} is the newest`, "VAT: NEWER text DU/2027/5 (2027-01-02); update ACTS in src/acts.ts",
      "OP: NEWER text DU/2027/6 (2027-01-02); update ACTS in src/acts.ts"]);
    expect(readFileSync(join(sources, "DU_2027_5.pdf"), "utf8")).toBe("%PDF");
    expect(readFileSync(join(sources, "DU_2027_6.pdf"), "utf8")).toBe("old"); // already there: not fetched again
    expect(execs).toEqual([["pdftotext", "-layout", join(sources, "DU_2027_5.pdf"), join(sources, "DU_2027_5.txt")]]);
    urls.push("kks");
    await expect(run(["fetch-acts"], deps)).rejects.toThrow("HTTP 404");

    const r = await cli("rulings", "import", "usług", "2");
    expect(r.length).toBe(2);
    expect(r[0]).toBe(`2026-12-01 import usług-0 Interpretacja\n  ${"Teza ".repeat(40)}`);
    expect((await cli("rulings", "ulga")).length).toBe(5);
    expect(await cli("sync")).toEqual(["30 rulings saved"]);
    expect(await cli("status")).toEqual(expect.arrayContaining(["act\tPIT\t2\t2026-04-30", "note\tdocs/legal/n.md\t1\t2026-12-04"]));
    expect(await cli()).toEqual(["usage: cli.ts build | fetch-acts | search <words> | rulings <words> [n] | sync | status"]);
    expect(urls.filter((u) => u !== "kks").every((u) => [SEJM_HOST, EUREKA_HOST].includes(new URL(u).host))).toBe(true);
    expect(existsSync(join(sources, "DU_2027_7.pdf"))).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
