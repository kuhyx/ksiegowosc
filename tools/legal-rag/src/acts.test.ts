import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACTS, actPath, actUrl, newestConsolidated, presentActs, SEJM_HOST } from "./acts";

const PIT = ACTS[0]!;
const json = (status: number, body: unknown) => async () => ({ status, json: async () => body });

test("acts: the PDF link, the text file, and which acts sit in a folder", () => {
  expect(actUrl(PIT)).toBe("https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf");
  const dir = mkdtempSync(join(tmpdir(), "legal-rag-acts-"));
  try {
    expect(actPath(PIT, dir)).toBe(join(dir, "DU_2026_592.txt"));
    expect(presentActs(dir)).toEqual([]);
    writeFileSync(actPath(PIT, dir), "x");
    expect(presentActs(dir)).toEqual([PIT]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("newestConsolidated: the newest 'jednolitego tekstu' notice on sejm only; GET; errors named", async () => {
  const urls: string[] = [];
  const f = async (url: string) => {
    urls.push(url);
    return { status: 200, json: async () => ({ items: [
      { ELI: "DU/2025/1", title: `Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy o ${PIT.search}`, promulgation: "2025-01-01" },
      { ELI: "DU/2026/9", title: `Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy o ${PIT.search}`, promulgation: "2026-06-01" },
      { ELI: "DU/2027/1", title: "Obwieszczenie o czymś innym", promulgation: "2027-01-01" },
    ] }) };
  };
  expect(await newestConsolidated(PIT, f)).toEqual({ eli: "DU/2026/9", date: "2026-06-01" });
  expect(new URL(urls[0]!).host).toBe(SEJM_HOST);
  const undated = { items: [{ ELI: "DU/2026/3", title: `jednolitego tekstu ustawy ${PIT.search}` }, { ELI: "DU/2026/4", title: `jednolitego tekstu ustawy ${PIT.search}` }] };
  expect(await newestConsolidated(PIT, json(200, undated))).toEqual({ eli: "DU/2026/3", date: "" });
  expect(await newestConsolidated(PIT, json(200, {}))).toBeUndefined();
  const noSearch = ACTS.find((a) => !a.search)!;
  expect(await newestConsolidated(noSearch, json(500, {}))).toBeUndefined();
  await expect(newestConsolidated(PIT, json(503, {}))).rejects.toThrow("sejm API: HTTP 503");
});
