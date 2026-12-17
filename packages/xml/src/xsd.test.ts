// ensureXsd against a fake fetch and a temp cache: never the network, never the real ~/.cache.
import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureXsd, expectedSums } from "./xsd";

const tmp = mkdtempSync(join(tmpdir(), "xsd-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const MAIN = '<xsd:import schemaLocation="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/StrukturyDanych_v10-0E.xsd"/>' +
  '<xsd:import schemaLocation="https://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd"/>';
const TYPES = "<xsd:schema/>";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const sums = { "schemat.xsd": sha(MAIN), "StrukturyDanych_v10-0E.xsd": sha(TYPES) };

function fakeFetch(files: Record<string, string>) {
  const urls: string[] = [];
  const f = async (url: string) => {
    urls.push(url);
    const name = url.split("/").at(-1)!;
    return name in files ? new Response(files[name]) : new Response("nope", { status: 404 });
  };
  return { urls, f };
}
const byName = { "schemat.xsd": MAIN, "StrukturyDanych_v10-0E.xsd": TYPES };

test("the shipped sums list the main schema", () => {
  expect(Object.keys(expectedSums())).toContain("schemat.xsd");
  expect(Object.values(expectedSums("kedu57")).every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
});

test("downloads over https, keeps the original and points schemaLocation at the local copy", async () => {
  const dir = join(tmp, "a");
  const { urls, f } = fakeFetch(byName);
  expect(await ensureXsd("fa3", dir, { fetch: f, sums })).toBe(join(dir, "schemat.xsd"));
  expect(urls.length).toBe(2);
  expect(urls.every((u) => u.startsWith("https://"))).toBe(true);
  expect(readFileSync(join(dir, "original", "schemat.xsd"), "utf8")).toBe(MAIN);
  expect(readFileSync(join(dir, "schemat.xsd"), "utf8"))
    .toBe('<xsd:import schemaLocation="StrukturyDanych_v10-0E.xsd"/><xsd:import schemaLocation="xmldsig-core-schema.xsd"/>');

  // Cached now: no fetch at all.
  const again = fakeFetch({});
  await ensureXsd("fa3", dir, { fetch: again.f, sums });
  expect(again.urls).toEqual([]);

  // A spoiled cache file is fetched again.
  writeFileSync(join(dir, "original", "schemat.xsd"), "spoiled");
  const fix = fakeFetch(byName);
  await ensureXsd("fa3", dir, { fetch: fix.f, sums });
  expect(fix.urls.length).toBe(1);
  expect(readFileSync(join(dir, "original", "schemat.xsd"), "utf8")).toBe(MAIN);
});

test("stops on an unknown file, an HTTP error or a changed schema", async () => {
  const { f } = fakeFetch(byName);
  await expect(ensureXsd("fa3", join(tmp, "b"), { fetch: f, sums: { "other.xsd": sha("x") } })).rejects.toThrow(/no source for other.xsd/);
  await expect(ensureXsd("fa3", join(tmp, "c"), { fetch: fakeFetch({}).f, sums })).rejects.toThrow(/HTTP 404/);
  await expect(ensureXsd("fa3", join(tmp, "d"), { fetch: fakeFetch({ "schemat.xsd": "changed" }).f, sums }))
    .rejects.toThrow(/schemat.xsd: SHA-256 .* Did the MF change the schema\?/);
});
