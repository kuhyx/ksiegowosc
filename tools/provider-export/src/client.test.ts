import { describe, expect, test } from "bun:test";
import { ProviderClient, ReadOnlyViolation, type FetchFn } from "./client";

function recorder(responses: Response[] = []) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchFn = async (url, init) => {
    calls.push({ url, init });
    return responses.shift() ?? Response.json({ entities: [] });
  };
  return { calls, fetch };
}

describe("read-only provider client", () => {
  test("every request is a GET to api.provider.example with the key header", async () => {
    const r = recorder();
    const c = new ProviderClient({ apiKey: "k", fetch: r.fetch });
    await c.list("/invoices.json");
    await c.getBytes("/invoices/00000000-0000-0000-0000-000000000000/download_xml.json");
    expect(r.calls.length).toBe(2);
    for (const { url, init } of r.calls) {
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      expect(new URL(url).host).toBe("api.provider.example");
      expect((init.headers as Record<string, string>)["X-Api-Key"]).toBe("k");
    }
  });

  test("the client has no write methods", () => {
    const proto = Object.getOwnPropertyNames(ProviderClient.prototype).sort();
    expect(proto).toEqual(["constructor", "get", "getBytes", "getJson", "list", "url"]);
  });

  test("refuses other hosts, http, and paths outside /v3", () => {
    const c = new ProviderClient({ apiKey: "k", fetch: recorder().fetch });
    expect(() => c.url("https://api.sandbox-provider.example/v3/invoices.json")).toThrow(ReadOnlyViolation);
    expect(() => c.url("https://evil.example/v3/x.json")).toThrow(ReadOnlyViolation);
    expect(() => c.url("https://api.provider.example/v2/x.json")).toThrow(ReadOnlyViolation);
  });

  test("refuses the allow_correction flag (it would correct filed returns)", () => {
    const c = new ProviderClient({ apiKey: "k", fetch: recorder().fetch });
    expect(() => c.url("/invoices/x/download_xml.json", { allow_correction: "true" })).toThrow(ReadOnlyViolation);
    expect(() => c.url("https://api.provider.example/v3/x.json?allow_correction=1")).toThrow(ReadOnlyViolation);
  });

  test("pages with offset/limit until a short page", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ i }));
    const r = recorder([Response.json({ entities: full }), Response.json({ entities: [{ i: 100 }] })]);
    const c = new ProviderClient({ apiKey: "k", fetch: r.fetch });
    const all = await c.list("/documents/costs.json");
    expect(all.length).toBe(101);
    expect(r.calls.map((x) => new URL(x.url).searchParams.get("offset"))).toEqual(["0", "100"]);
  });

  test("backs off on 429: 60 s, then 120 s", async () => {
    const slept: number[] = [];
    const r = recorder([new Response("", { status: 429 }), new Response("", { status: 429 }), Response.json({ ok: 1 })]);
    const c = new ProviderClient({ apiKey: "k", fetch: r.fetch, sleep: async (ms) => void slept.push(ms), log: () => {} });
    expect(await c.getJson("/account/details.json")).toEqual({ ok: 1 });
    expect(slept).toEqual([60_000, 120_000]);
  });
});

describe("default fetch, sleep and log", () => {
  test("without injected ones the client uses the global fetch, setTimeout and console.error", async () => {
    const { fetch: realFetch, setTimeout: realTimeout } = globalThis;
    const realError = console.error;
    const urls: string[] = [], logged: string[] = [], waits: number[] = [];
    const answers = [new Response("", { status: 429 }), Response.json({ ok: 2 })];
    globalThis.fetch = (async (u: string) => (urls.push(u), answers.shift()!)) as unknown as typeof fetch;
    globalThis.setTimeout = ((f: () => void, ms: number) => (waits.push(ms), f(), 0)) as unknown as typeof setTimeout;
    console.error = (m: string) => void logged.push(m);
    try {
      const c = new ProviderClient({ apiKey: "k" });
      expect(await c.getJson("/account/details.json")).toEqual({ ok: 2 });
    } finally {
      globalThis.fetch = realFetch;
      globalThis.setTimeout = realTimeout;
      console.error = realError;
    }
    expect(urls).toEqual(["https://api.provider.example/v3/account/details.json", "https://api.provider.example/v3/account/details.json"]);
    expect(waits).toEqual([60_000]);
    expect(logged).toEqual(["The provider 429, waiting 60 s"]);
  });

  test("no key, no client; HTTP errors are thrown with the path", async () => {
    expect(() => new ProviderClient({ apiKey: "" })).toThrow("no provider API key");
    const r = recorder([new Response("nope", { status: 500 }), new Response("", { status: 404 })]);
    const c = new ProviderClient({ apiKey: "k", fetch: r.fetch });
    await expect(c.getJson("/x.json")).rejects.toThrow("GET /x.json: HTTP 500 nope");
    await expect(c.getBytes("/y.json")).rejects.toThrow("GET /y.json: HTTP 404");
  });
});
