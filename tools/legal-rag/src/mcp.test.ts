import { expect, test } from "bun:test";
import { openDb, upsert } from "./db";
import { handle, serve } from "./mcp";

const db = () => {
  const d = openDb(":memory:");
  upsert(d, [{ kind: "note", source: "docs/legal/x.md", cite: "docs/legal/x.md: Ulga", ref: "notatka projektu", url: "docs/legal/x.md", date: "2026-12-01", text: "Ulga przykładowa." }]);
  return d;
};

/** An in-memory stdin: the chunks as given (a message may be cut across two). */
const stream = (chunks: string[]) => new ReadableStream<Uint8Array>({
  start(c) { for (const s of chunks) c.enqueue(new TextEncoder().encode(s)); c.close(); },
});

test("MCP serve: one answer per request line; notifications, blank and bad lines get none", async () => {
  const out: string[] = [];
  const logs: string[] = [];
  const req = (id: number, method: string, params?: object) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const lines = [req(1, "initialize"), "", "{not json", JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    req(2, "ping"), req(3, "tools/call", { name: "search_law", arguments: { query: "ulga" } }), req(4, "tools/call"), req(5, "nope")].join("\n");
  await serve(db(), stream([lines.slice(0, 30), `${lines.slice(30)}\n`, "  \n"]), { write: (s) => out.push(s) }, (s) => logs.push(s));
  expect(out.every((s) => s.endsWith("\n"))).toBe(true);
  const rs = out.map((s) => JSON.parse(s));
  expect(rs.map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
  expect(rs[0].result.protocolVersion).toBe("2025-06-18");
  expect(rs[0].result.serverInfo.name).toBe("ksiegowosc-legal");
  expect(rs[1].result).toEqual({});
  expect(rs[2].result.content[0].text).toBe("■ docs/legal/x.md: Ulga (sprawdzone 2026-12-01)\nUlga przykładowa.");
  expect(rs[3].result).toEqual({ content: [{ type: "text", text: "error: unknown tool " }], isError: true });
  expect(rs[4].error).toEqual({ code: -32601, message: "no method nope" });
  expect(logs).toEqual(["bad JSON"]);
});

test("MCP handle: the client's protocol version is echoed", async () => {
  const r = (await handle(db(), { jsonrpc: "2.0", id: "a", method: "initialize", params: { protocolVersion: "2024-11-05" } })) as any;
  expect(r.result.protocolVersion).toBe("2024-11-05");
});
