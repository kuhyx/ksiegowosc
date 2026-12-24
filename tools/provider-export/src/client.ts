// Read-only provider API client: we never write to the provider.
// Enforced here, not by discipline:
//   - the only method is GET; there is no way to pass another one;
//   - the only host is the one in provider.ts (absolute URLs to anything else are refused);
//   - query flags that make a GET change state (provider.json "forbiddenParams") are refused.

import { PROVIDER, toOurs } from "./provider";

export const BASE = PROVIDER.api;
const HOST = new URL(BASE).host;
const FORBIDDEN_PARAMS = new Set(PROVIDER.forbiddenParams);
const ROOT = new URL(BASE).pathname.replace(/\/?$/, "/");

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  apiKey: string;
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface Page<T> {
  paging?: { count?: number; total?: number; next?: string | null };
  items: T[];
}

export class ReadOnlyViolation extends Error {}

export class ProviderClient {
  private readonly apiKey: string;
  private readonly doFetch: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (msg: string) => void;

  constructor(o: ClientOptions) {
    if (!o.apiKey) throw new Error("no provider API key");
    this.apiKey = o.apiKey;
    this.doFetch = o.fetch ?? ((u, i) => fetch(u, i));
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.log = o.log ?? ((m) => console.error(m));
  }

  /** Build and check the URL. `path` is "/sales" or a full URL on that host. */
  url(path: string, query: Record<string, string | number> = {}): URL {
    const u = path.startsWith("https://") ? new URL(path) : new URL(BASE + path);
    if (u.protocol !== "https:" || u.host !== HOST || !u.pathname.startsWith(ROOT)) {
      throw new ReadOnlyViolation(`refusing a request outside ${BASE}: ${u.origin}${u.pathname}`);
    }
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, String(v));
    for (const k of u.searchParams.keys()) {
      if (FORBIDDEN_PARAMS.has(k)) throw new ReadOnlyViolation(`refusing state-changing flag ${k}`);
    }
    return u;
  }

  /** GET with 429 back-off (60 s, 120 s, 240 s). Returns the raw response. */
  async get(path: string, query: Record<string, string | number> = {}): Promise<Response> {
    const u = this.url(path, query);
    for (let attempt = 0; ; attempt++) {
      const res = await this.doFetch(u.toString(), {
        method: "GET",
        headers: { [PROVIDER.keyHeader]: this.apiKey, Accept: "application/json" },
        redirect: "error",
      });
      if (res.status !== 429 || attempt >= 3) return res;
      const wait = 60_000 * 2 ** attempt;
      this.log(`The provider 429, waiting ${wait / 1000} s`);
      await this.sleep(wait);
    }
  }

  async getJson<T = unknown>(path: string, query: Record<string, string | number> = {}): Promise<T> {
    const res = await this.get(path, query);
    if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return toOurs<T>(await res.json());
  }

  async getBytes(path: string, query: Record<string, string | number> = {}): Promise<Uint8Array> {
    const res = await this.get(path, query);
    if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** All items of a list, paged by offset. 100 at a time (offset always a multiple of it). */
  async list<T = unknown>(path: string, query: Record<string, string | number> = {}): Promise<T[]> {
    const limit = 100;
    const out: T[] = [];
    for (let offset = 0; ; offset += limit) {
      const page = await this.getJson<Page<T>>(path, { ...query, offset, limit });
      out.push(...page.items);
      const total = page.paging?.total;
      if (page.items.length < limit || (total !== undefined && out.length >= total)) return out;
    }
  }
}
