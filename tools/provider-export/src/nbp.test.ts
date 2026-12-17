import { expect, test } from "bun:test";
import { midText, rateBefore } from "./nbp";

test("midText keeps 4 decimals", () => {
  expect(midText(4.301)).toBe("4.3010");
  expect(() => midText(0)).toThrow();
});

test("rateBefore asks for the last work day before, and steps back on 404", async () => {
  const asked: string[] = [];
  const f = async (url: string) => {
    asked.push(url);
    const hit = url.includes("2026-08-06");
    return { status: hit ? 200 : 404, json: async () => ({ rates: [{ no: "151/A/NBP/2026", effectiveDate: "2026-08-06", mid: 4.2987 }] }) };
  };
  const r = await rateBefore("EUR", "2026-08-10", f);
  expect(asked[0]).toBe("https://api.nbp.pl/api/exchangerates/rates/a/eur/2026-08-07/?format=json");
  expect(r).toEqual({ table: "151/A/NBP/2026", date: "2026-08-06", rate: "4.2987" });
});

test("rateBefore: a cached rate asks nothing; an NBP error stops; 10 days with no table stop", async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "nbp-"));
  try {
    const cache = join(dir, "nbp.json");
    writeFileSync(cache, JSON.stringify({ "EUR:2026-08-10": { table: "t", date: "2026-08-06", rate: "4.2987" } }));
    const never = async (): Promise<never> => { throw new Error("asked NBP"); };
    expect(await rateBefore("eur", "2026-08-10", never, cache)).toEqual({ table: "t", date: "2026-08-06", rate: "4.2987" });
    const status = (n: number) => async () => ({ status: n, json: async () => ({}) });
    await expect(rateBefore("EUR", "2026-08-10", status(500))).rejects.toThrow("NBP EUR 2026-08-07: HTTP 500");
    await expect(rateBefore("EUR", "2026-08-10", status(404))).rejects.toThrow("no table in the 10 days before 2026-08-10");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
