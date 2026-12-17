import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { helpPage, MADE_UP, PROVIDER, PROVIDER_FILE, readProvider } from "./provider";

test("tests get the made-up provider, never this PC's", () => {
  expect(PROVIDER_FILE).toBe("");
  expect(PROVIDER).toEqual(MADE_UP);
  expect(helpPage("42")).toBe("https://help.provider.example/articles/42");
});

test("readProvider: the file's fields over the made-up ones; no file, all made up", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-"));
  const file = join(dir, "provider.json");
  expect(readProvider(file)).toEqual(MADE_UP);
  writeFileSync(file, JSON.stringify({ name: "Acme", api: "https://api.acme.test/v3" }));
  expect(readProvider(file)).toEqual({ ...MADE_UP, name: "Acme", api: "https://api.acme.test/v3" });
});
