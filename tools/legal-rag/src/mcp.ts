#!/usr/bin/env bun
// MCP server (stdio, JSON-RPC 2.0, one message per line) that gives the tax agent its tools. Used by Claude Code
// through .mcp.json at the repo root. Logs go to stderr only; stdout carries the protocol.
import type { Database } from "bun:sqlite";
import { openDb } from "./db";
import { callTool, TOOLS } from "./tools";

type Msg = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: Record<string, unknown> };

export async function handle(db: Database, m: Msg): Promise<object | undefined> {
  const ok = (result: object) => ({ jsonrpc: "2.0", id: m.id, result });
  if (m.id === undefined) return undefined; // a notification
  switch (m.method) {
    case "initialize":
      return ok({ protocolVersion: String(m.params?.protocolVersion ?? "2025-06-18"), capabilities: { tools: {} },
        serverInfo: { name: "ksiegowosc-legal", version: "1.0.0" },
        instructions: "Polish tax law library. Cite every claim with the unit, act, Dz.U. place and text date that the tools return." });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      try {
        const text = await callTool(db, name, (m.params?.arguments ?? {}) as Record<string, unknown>);
        return ok({ content: [{ type: "text", text }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `error: ${(e as Error).message}` }], isError: true });
      }
    }
    default: return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `no method ${m.method}` } };
  }
}

/** Read JSON-RPC lines from input, answer each request on out; a bad line is logged and skipped. */
export async function serve(db: Database = openDb(), input: ReadableStream<Uint8Array> = Bun.stdin.stream(),
  out: { write(s: string): unknown } = process.stdout, log: (s: string) => void = console.error): Promise<void> {
  let buf = "";
  const dec = new TextDecoder();
  for await (const chunk of input) {
    buf += dec.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m: Msg;
      try { m = JSON.parse(line); } catch { log("bad JSON"); continue; }
      const r = await handle(db, m);
      if (r) out.write(`${JSON.stringify(r)}\n`);
    }
  }
}

if (import.meta.main) await serve();
