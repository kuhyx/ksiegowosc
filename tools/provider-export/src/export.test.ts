import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderClient, type FetchFn } from "./client";
import { exportAll, scopeCheck, xmlTargets } from "./export";

test("XML is fetched only for invoices already in KSeF, never drafts", () => {
  const t = xmlTargets([
    { uuid: "a", number: "1/06/2026", status: "paid", ksef_number: "123-KSEF" },
    { uuid: "b", number: "2/06/2026", status: "draft", ksef_number: null },
    { uuid: "c", number: "3/06/2026", status: "draft", ksef_number: "odd" },
    { uuid: "d", number: "4/06/2026", status: "sent" },
    { uuid: "e", status: "paid", ksef_number: "456-KSEF" },
  ]);
  expect(t).toEqual([{ uuid: "a", number: "1/06/2026" }, { uuid: "e", number: "e" }]);
});

/** A fake provider: answers by path, records every request; never the network. */
function fakeProvider(routes: Record<string, () => Response>) {
  const seen: { path: string; method?: string }[] = [];
  const fetch: FetchFn = async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/v3/, "");
    seen.push({ path, method: init.method });
    return routes[path]?.() ?? Response.json({ entities: [] });
  };
  return { seen, client: new ProviderClient({ apiKey: "k", fetch, sleep: async () => {}, log: () => {} }) };
}

test("export: account, each list, each invoice read on its own, XML only for KSeF ones; all private", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "exp-")), "snap");
  const f = fakeProvider({
    "/account/details.json": () => Response.json({ name: "Firma" }),
    "/invoices.json": () => Response.json({ entities: [{ uuid: "u1" }, { uuid: "u2" }, { number: "no-uuid" }] }),
    "/invoices/u1.json": () => Response.json({ uuid: "u1", number: "1/06/2026", status: "paid", ksef_number: "K-1" }),
    "/invoices/u2.json": () => Response.json({ uuid: "u2", number: "2/06/2026", status: "draft" }),
    "/invoices/u1/download_xml.json": () => new Response("<Faktura/>"),
    "/books.json": () => new Response("down", { status: 503 }),
  });
  const log: string[] = [];
  try {
    await exportAll(f.client, out, (m) => log.push(m));
    expect(f.seen.every((s) => s.method === "GET")).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "account.json"), "utf8"))).toEqual({ name: "Firma" });
    expect(readFileSync(join(out, "ksef-xml", "1_06_2026.xml"), "utf8")).toBe("<Faktura/>");
    expect(JSON.parse(readFileSync(join(out, "invoices-full.json"), "utf8"))).toHaveLength(2);
    expect(existsSync(join(out, "books.json"))).toBe(false);
    expect(readdirSync(out)).toContain("costs.json");
    expect(statSync(out).mode & 0o777).toBe(0o700);
    expect(statSync(join(out, "account.json")).mode & 0o777).toBe(0o600);
    expect(log).toContain("invoices: 3");
    expect(log.find((l) => l.startsWith("books: skipped"))).toContain("HTTP 503");
    expect(log.at(-1)).toBe("KSeF XML: 1 of 2 invoices (only those already in KSeF)");
  } finally {
    rmSync(join(out, ".."), { recursive: true, force: true });
  }
});

test("scope check: one GET per read scope, ok by the HTTP status", async () => {
  const f = fakeProvider({ "/bank_accounts.json": () => new Response("", { status: 403 }) });
  const r = await scopeCheck(f.client);
  expect(r.map((s) => [s.scope, s.ok, s.needed])).toEqual([
    ["api:invoices:read", true, true], ["api:costs:read", true, true], ["api:accounting:read", true, true],
    ["api:account:read", true, true], ["api:sensitive:bank_accounts:read", false, false],
  ]);
  expect(f.seen.map((s) => s.path)).toEqual(["/invoices.json", "/documents/costs.json", "/income_taxes.json", "/account/details.json", "/bank_accounts.json"]);
});
