import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adeOf, lookupScript, publicAdeNow, readPublicAde, refreshPublicAde } from "./ceidg-public";

/* eslint-disable @typescript-eslint/no-explicit-any */

const dir = () => mkdtempSync(join(tmpdir(), "ceidg-public-"));

const real = globalThis.fetch;
afterEach(() => (globalThis.fetch = real));

test("lookupScript asks the search by NIP, then the details of the first CEIDG entry (not KRS)", async () => {
  const asked: string[] = [];
  const answer = (search: string, details = '{"contactData":{"electronicDelivery":"AE:PL-1"}}') => {
    globalThis.fetch = (async (u: string, init: any) => {
      asked.push(`${u} ${init.headers.Accept}`);
      return new Response(u.includes("SearchAdvance") ? search : details);
    }) as any;
  };
  answer('{"companyList":[{"id":"k","source":"KRS"},{"id":"a b","source":"CEIDG"}]}');
  const raw = await (0, eval)(lookupScript("777-000-00-05", "https://x/api/"));
  expect(asked).toEqual(["https://x/api/SearchAdvance?nip=7770000005&pageNumber=0&pageSize=20 application/json, text/plain, */*",
    "https://x/api/GetCompanyDetails?id=a%20b application/json, text/plain, */*"]);
  expect(adeOf(raw)).toBe("AE:PL-1");
  answer('{"companyList":[]}');
  expect(JSON.parse(await (0, eval)(lookupScript("7770000005"))).details).toBe("");
  answer("<html>Przerwa serwisowa</html>"); // a page, not JSON: no details asked
  expect(JSON.parse(await (0, eval)(lookupScript("7770000005"))).details).toBe("");
});

test("adeOf: the address; empty when CEIDG has none; an error for a maintenance page, another page or no firm", () => {
  const raw = (search: string, details: string) => JSON.stringify({ search, details });
  expect(adeOf(raw("{}", '{"contactData":{"electronicDelivery":" AE:PL-1 "}}'))).toBe("AE:PL-1");
  expect(adeOf(raw("{}", '{"contactData":{}}'))).toBe("");
  expect(adeOf(raw("{}", "{}"))).toBe("");
  expect(() => adeOf(raw("<title>Przerwa serwisowa</title>", ""))).toThrow("przerwa serwisowa w CEIDG");
  expect(() => adeOf(raw("{}", "<html>"))).toThrow("CEIDG odpowiedział stroną zamiast danych");
  expect(() => adeOf(raw("{}", ""))).toThrow("CEIDG nie znalazł firmy o tym NIP");
});

test("refreshPublicAde asks once a day, keeps the answer or the error, and skips a bad NIP", async () => {
  const f = join(dir(), "sub", "ceidg-public.json");
  let asks = 0;
  const ok = async (nip: string) => (asks++, JSON.stringify({ search: "{}", details: `{"contactData":{"electronicDelivery":"AE:${nip}"}}` }));
  expect(readPublicAde(f)).toBeNull();
  await refreshPublicAde(f, "123", "2026-12-12", ok);
  expect(asks).toBe(0);
  await refreshPublicAde(f, "5250000000", "2026-12-12", ok);
  expect(readPublicAde(f)).toEqual({ at: "2026-12-12", ade: "AE:5250000000" });
  await refreshPublicAde(f, "5250000000", "2026-12-12", ok);
  expect(asks).toBe(1);
  await refreshPublicAde(f, "5250000000", "2026-12-13", async () => { throw new Error("przerwa serwisowa w CEIDG"); }, 1000);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ at: "2026-12-13", error: "przerwa serwisowa w CEIDG", tried: 1000 });
  // After an error it asks again, but not within the hour.
  await refreshPublicAde(f, "5250000000", "2026-12-13", async () => "AE:PL-NEW", 1000 + 3_599_999);
  expect(readPublicAde(f)?.error).toBe("przerwa serwisowa w CEIDG");
  await refreshPublicAde(f, "5250000000", "2026-12-13", ok, 1000 + 3_600_000);
  expect(readPublicAde(f)?.error).toBeUndefined();
  writeFileSync(f, '{"at":"2026-12-13","error":"old, no time"}');
  await refreshPublicAde(f, "5250000000", "2026-12-13", ok);
  expect(readPublicAde(f)?.error).toBeUndefined();
});

test("publicAdeNow gives the answer kept so far and starts one new ask, not two at once", async () => {
  const f = join(dir(), "ceidg-public.json");
  writeFileSync(f, '{"at":"2026-12-11","ade":"AE:old"}');
  let release!: () => void, asks = 0;
  const slow = () => (asks++, new Promise<string>((r) => (release = () => r(JSON.stringify({ search: "{}", details: '{"contactData":{"electronicDelivery":"AE:new"}}' })))));
  expect(publicAdeNow(f, "5250000000", "2026-12-12", slow)).toEqual({ at: "2026-12-11", ade: "AE:old" });
  expect(publicAdeNow(f, "5250000000", "2026-12-12", slow)).toEqual({ at: "2026-12-11", ade: "AE:old" });
  expect(asks).toBe(1);
  release();
  await Bun.sleep(10);
  expect(readPublicAde(f)).toEqual({ at: "2026-12-12", ade: "AE:new" });
});
