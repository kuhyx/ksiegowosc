import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drukCheck, newerPit36, parseDrukiPage } from "./druk-check";
import { PAGE } from "./fake-druk";


test("parseDrukiPage: each PIT-36 and PIT/B with its year; a link before any year is no form", () => {
  expect(parseDrukiPage(PAGE)).toEqual([
    { form: "PIT-36", version: 33, year: 2026, url: "u33" }, { form: "PIT/B", version: 23, year: 2026, url: "ub" },
    { form: "PIT-36", version: 32, year: 2025, url: "u32" },
  ]);
});

test("newerPit36: the newest PIT-36 of that year above the version; none", () => {
  const c = { day: "d", found: [...parseDrukiPage(PAGE), { form: "PIT-36", version: 34, year: 2026, url: "u34" }] };
  expect(newerPit36(c, 2026, 32)?.url).toBe("u34");
  expect(newerPit36(c, 2025, 32)).toBeUndefined();
  expect(newerPit36({ day: "d", error: "x" }, 2026, 32)).toBeUndefined();
});

test("drukCheck: asked once a day and kept; an error is kept too; a broken file is asked anew", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "druk-check-")), "druki", "check.json"), asked: string[] = [];
  const get = (status: number, body: string) => async (url: string) =>
    (asked.push(url), { ok: status === 200, status, text: async () => body });
  expect(await drukCheck(file, "P", "2026-12-05", get(200, PAGE))).toMatchObject({ day: "2026-12-05", found: [{ version: 33 }, {}, {}] });
  expect((await drukCheck(file, "P", "2026-12-05", get(500, ""))).found).toHaveLength(3);
  expect(await drukCheck(file, "P", "2026-12-06", get(500, ""))).toEqual({ day: "2026-12-06", error: "HTTP 500" });
  expect(await drukCheck(file, "P", "2026-12-07", get(200, "<html/>"))).toEqual({ day: "2026-12-07", error: "nie ma na niej PIT-36" });
  writeFileSync(file, "{");
  expect((await drukCheck(file, "P", "2026-12-07", get(200, PAGE))).found).toHaveLength(3);
  expect(JSON.parse(readFileSync(file, "utf8")).day).toBe("2026-12-07");
  expect(asked).toEqual(["P", "P", "P", "P"]);
});
