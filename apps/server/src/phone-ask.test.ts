// What "Zapytaj" on the phone needs from the server: the copy of the legal library and an ask that runs once. Made-up data only.
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, upsert } from "@ksiegowosc/legal-rag/db";
import { type Data, createApp } from "./app";
import { AskError } from "./ask";
import { createAuth } from "./auth";
import { softKey } from "./test-softkey";

const data = {} as Data; // these routes never read the books
const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), "ks-ask-")), "passkeys.json"), localOrigins: ["http://localhost:8787"] });
const LOCAL = { host: "localhost:8787", origin: "http://localhost:8787", "content-type": "application/json" };
let cookie = "";

beforeAll(async () => {
  const app = createApp({ load: async () => data, today: () => "2026-12-07" }, auth);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: LOCAL, body: JSON.stringify(body) });
  const opts = await (await post("/api/auth/register/options", {})).json();
  const r = await post("/api/auth/register/verify", { response: softKey().create(opts as any, LOCAL.origin) });
  cookie = r.headers.get("set-cookie")!.split(";")[0]!;
});

test("the phone's copy of the legal library: only with a session, only that file, checked by its hash", async () => {
  const d = mkdtempSync(join(tmpdir(), "ks-legal-")), lib = join(d, "legal.db"), notes = join(d, "notes");
  mkdirSync(notes);
  const db = openDb(lib);
  upsert(db, [{ kind: "act", source: "PIT", cite: "art. 1 PIT", ref: "Dz.U. 2020 poz. 1", url: "u", date: "2020-01-02", text: "podatek" }]);
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, { legal: { lib, dir: join(d, "copy"), notes } });
  const call = (p: string, withCookie = true) => a.request(p, { headers: { ...LOCAL, ...(withCookie ? { cookie } : {}) } });
  expect((await call("/api/legal", false)).status).toBe(401);
  const info = (await (await call("/api/legal")).json()) as { sha256: string; size: number };
  expect((await call(`/api/legal/${info.sha256}`, false)).status).toBe(401);
  expect((await a.request(`/api/legal/${info.sha256}`, { headers: { ...LOCAL, "x-inside": "guess" } })).status).toBe(401);
  const got = new Uint8Array(await (await call(`/api/legal/${info.sha256}`)).arrayBuffer());
  expect([got.length, new Bun.CryptoHasher("sha256").update(got).digest("hex")]).toEqual([info.size, info.sha256]);
  for (const bad of ["copy.json", "..%2Flegal.db", "0".repeat(64)]) expect((await call(`/api/legal/${bad}`)).status).toBe(404);
  db.run("CREATE TABLE books (x)");
  db.close();
  expect((await call("/api/legal")).status).toBe(500); // not public law: nothing is served
  const none = createApp({ load: async () => data, today: () => "2026-12-07" }, auth);
  expect((await none.request("/api/legal", { headers: { ...LOCAL, cookie } })).status).toBe(404);
});

test("ask: the same id joins the run and gets its answer; a failed run may be asked again; no id runs each time", async () => {
  let n = 0;
  const a = createApp({ load: async () => data, today: () => "2026-12-07" }, auth, {
    ask: async (q) => {
      n++;
      await Bun.sleep(5);
      if (q === "bad" && n === 1) throw new AskError(502, "boom");
      return { answer: `${q} ${n}`, tools: [], model: "fake" };
    },
  });
  const ask = async (question: string, id?: string) => {
    const r = await a.request("/api/ask", { method: "POST", headers: { ...LOCAL, cookie }, body: JSON.stringify({ question, id }) });
    return [r.status, ((await r.json()) as any).answer];
  };
  const id = "01KDGZ0000000000000000000A";
  expect((await ask("bad", id))[0]).toBe(502);
  expect(await Promise.all([ask("q", id), ask("q", id)])).toEqual([[200, "q 2"], [200, "q 2"]]);
  expect(await ask("q", id)).toEqual([200, "q 2"]);
  expect([await ask("q"), await ask("q", "not an id")]).toEqual([[200, "q 3"], [200, "q 4"]]);
});
