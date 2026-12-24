// The app's tax agent with a fake Anthropic API and a made-up one-unit library: no key, no network.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, upsert } from "@ksiegowosc/legal-rag/db";
import { createApp } from "./app";
import { ANTHROPIC_HOST, ask, AskError, type Fetch, readKey, systemPrompt } from "./ask";
import { createAuth } from "./auth";

const db = openDb(":memory:");
upsert(db, [{ kind: "act", source: "PIT", cite: "art. 22p ust. 1 PIT", ref: "Dz.U. 2026 poz. 592", url: "", date: "2026-04-30",
  text: "Art. 22p. 1. Podatnicy nie zaliczają do kosztów uzyskania przychodów płatności bez rachunku płatniczego." }]);

/** Claude asks for one tool call, then answers with the citation it got. */
function fakeClaude(calls: { url: string; body: any; headers: Record<string, string> }[]): Fetch {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    const last = body.messages.at(-1);
    if (typeof last.content === "string") {
      return { status: 200, json: async () => ({ stop_reason: "tool_use", content: [
        { type: "text", text: "Sprawdzam." },
        { type: "tool_use", id: "t1", name: "get_provision", input: { cite: "art. 22p ust. 1 PIT" } }] }) };
    }
    const got = last.content[0].content as string;
    return { status: 200, json: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: `Tak. ${got.split("\n")[0]}` }] }) };
  };
}

test("ask: Claude calls a legal-rag tool, gets the unit with its citation, and answers", async () => {
  const calls: { url: string; body: any; headers: Record<string, string> }[] = [];
  const r = await ask({ db: () => db, key: () => "sk-test", fetch: fakeClaude(calls), system: () => "S" }, "Czy muszę płacić przelewem?",
    [{ q: "Cześć", a: "Dzień dobry" }]);
  expect(r.answer).toBe("Tak. ■ art. 22p ust. 1 PIT (Dz.U. 2026 poz. 592, tekst jednolity z 2026-04-30)");
  expect(r.tools).toEqual([{ name: "get_provision", input: { cite: "art. 22p ust. 1 PIT" } }]);
  expect(calls.every((c) => new URL(c.url).host === ANTHROPIC_HOST)).toBe(true);
  expect(calls[0]!.headers["x-api-key"]).toBe("sk-test");
  expect(calls[0]!.body.messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(calls[0]!.body.tools.map((t: any) => t.name)).toContain("search_law");
  expect(calls[1]!.body.messages.at(-1).content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
});

test("ask: no key -> 503; empty or huge question -> 400; an API error -> 502; a loop ends without tools", async () => {
  const base = { db: () => db, system: () => "S" };
  await expect(ask({ ...base, key: () => undefined }, "x")).rejects.toMatchObject({ status: 503 });
  await expect(ask({ ...base, key: () => "k" }, " ")).rejects.toMatchObject({ status: 400 });
  await expect(ask({ ...base, key: () => "k" }, "x".repeat(5000))).rejects.toBeInstanceOf(AskError);
  const bad: Fetch = async () => ({ status: 401, json: async () => ({ error: { message: "invalid x-api-key" } }) });
  await expect(ask({ ...base, key: () => "k", fetch: bad }, "x")).rejects.toThrow("Anthropic API 401: invalid x-api-key");
  let n = 0;
  const loop: Fetch = async (_u, init) => {
    n++;
    const tools = JSON.parse(init.body).tools;
    return { status: 200, json: async () => (tools
      ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${n}`, name: "library_status", input: {} }] }
      : { stop_reason: "end_turn", content: [{ type: "text", text: "koniec" }] }) };
  };
  expect((await ask({ ...base, key: () => "k", fetch: loop }, "x")).answer).toBe("koniec");
  expect(n).toBe(9);
});

test("the key comes from the file; the prompt is the skill without its header", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ks-key-")), "anthropic_key");
  const env = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  expect(readKey(f)).toBeUndefined();
  writeFileSync(f, "sk-file\n");
  expect(readKey(f)).toBe("sk-file");
  if (env) process.env.ANTHROPIC_API_KEY = env;
  const p = systemPrompt();
  expect(p).toStartWith("# Polish tax expert");
  expect(p).toContain("Cite every legal claim");
  expect(p).toContain("## In the app");
});

test("/api/ask needs a session, and answers 503 when the agent is off", async () => {
  const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), "ks-ask-")), "passkeys.json"), localOrigins: ["http://localhost:8787"] });
  const src = { load: async () => { throw new Error("unused"); }, today: () => "2026-12-08" as never };
  const h = { host: "localhost:8787", origin: "http://localhost:8787", "content-type": "application/json" };
  const req = (app: ReturnType<typeof createApp>) => app.request("/api/ask", { method: "POST", headers: h, body: JSON.stringify({ question: "x" }) });
  expect((await req(createApp(src, auth))).status).toBe(401);
  const open = { ...auth, guard: async (_c: unknown, next: () => Promise<void>) => next() } as typeof auth;
  expect((await req(createApp(src, open))).status).toBe(503);
  const on = createApp(src, open, { ask: async (q, hist) => ({ answer: `${q}:${hist.length}`, tools: [], model: "m" }) });
  const r = await on.request("/api/ask", { method: "POST", headers: h, body: JSON.stringify({ question: "q", history: [{ q: "a", a: "b" }, { bad: 1 }] }) });
  expect(await r.json()).toEqual({ answer: "q:1", tools: [], model: "m" });
});

test("ask: a tool that fails tells Claude the error; a Claude that never stops calling tools ends in a 502", async () => {
  let n = 0;
  const seen: any[] = [];
  const stubborn: Fetch = async (_u, init) => {
    n++;
    seen.push(JSON.parse(init.body).messages.at(-1).content);
    return { status: 200, json: async () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${n}`, name: "no_such_tool" }] }) };
  };
  await expect(ask({ db: () => db, key: () => "k", fetch: stubborn, system: () => "S", model: "m" }, "x")).rejects.toThrow("no answer");
  expect(n).toBe(9);
  expect(seen[1][0]).toMatchObject({ type: "tool_result", tool_use_id: "t1", is_error: true });
  expect(seen[1][0].content).toStartWith("error: ");
});
