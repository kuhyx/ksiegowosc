// /api/ask: the tax agent in the app (docs/agent.md). Claude answers with the legal-rag tools; the system prompt is the
// skill .claude/skills/polski-podatnik/SKILL.md, so the app and Claude Code follow the same rules (cite every claim).
// The key lives in ~/.config/ksiegowosc/anthropic_key (mode 600); no key, no agent (503). Calls go to api.anthropic.com only.
import type { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { callTool, TOOLS } from "@ksiegowosc/legal-rag/tools";

export const ANTHROPIC_HOST = "api.anthropic.com";
export const KEY_FILE = join(homedir(), ".config/ksiegowosc/anthropic_key");
export const MODEL = process.env.KSIEGOWOSC_MODEL ?? "claude-sonnet-4-5";
const SKILL = join(import.meta.dir, "../../../.claude/skills/polski-podatnik/SKILL.md");
const ROUNDS = 8; // tool rounds per question
const MAX_Q = 4000;

export interface Turn { q: string; a: string }
export interface Answer { answer: string; tools: { name: string; input: unknown }[]; model: string }
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ status: number; json(): Promise<unknown> }>;
type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
type Reply = { content: Block[]; stop_reason: string };

export class AskError extends Error {
  constructor(readonly status: 400 | 502 | 503, message: string) { super(message); }
}

/** The key, or undefined; read on each question, so a key added later works without a restart. */
export function readKey(file = KEY_FILE): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  return existsSync(file) ? readFileSync(file, "utf8").trim() || undefined : undefined;
}

export function systemPrompt(skill = readFileSync(SKILL, "utf8")): string {
  return `${skill.replace(/^---\n[\s\S]*?\n---\n/, "").trim()}

## In the app
You run inside the firm's own app (phone or PC), not in a shell: the user cannot run commands, so use your tools
(run_check runs our checks for you) and tell the user which command to run on the PC only when no tool can do it.
Answer in the user's language (Polish by default), short, with the citations inline. Today is ${new Date().toISOString().slice(0, 10)}.`;
}

export interface AskDeps { db: () => Database; key: () => string | undefined; fetch?: Fetch; system?: () => string; model?: string }

/** One question (with the turns before it) -> Claude, with up to ROUNDS rounds of tool calls on the legal library. */
export async function ask(deps: AskDeps, q: string, history: Turn[] = []): Promise<Answer> {
  if (typeof q !== "string" || !q.trim()) throw new AskError(400, "question is empty");
  if (q.length > MAX_Q) throw new AskError(400, `question is longer than ${MAX_Q} characters`);
  const key = deps.key();
  if (!key) throw new AskError(503, `no Anthropic API key: put it in ${KEY_FILE} (mode 600)`);
  const f = deps.fetch ?? (fetch as unknown as Fetch);
  const model = deps.model ?? MODEL;
  const messages: { role: "user" | "assistant"; content: unknown }[] = [];
  for (const t of history.slice(-6)) messages.push({ role: "user", content: String(t.q) }, { role: "assistant", content: String(t.a) });
  messages.push({ role: "user", content: q });
  const tools = TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  const used: Answer["tools"] = [];
  const system = (deps.system ?? systemPrompt)();
  for (let round = 0; round <= ROUNDS; round++) {
    const last = round === ROUNDS; // the last round gets no tools, so Claude must answer
    const r = await f(`https://${ANTHROPIC_HOST}/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 4096, system, messages, ...(last ? {} : { tools }) }),
    });
    const j = (await r.json()) as Reply & { error?: { message?: string } };
    if (r.status !== 200) throw new AskError(502, `Anthropic API ${r.status}: ${j.error?.message ?? "error"}`);
    messages.push({ role: "assistant", content: j.content });
    const calls = j.content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use");
    if (j.stop_reason !== "tool_use" || !calls.length) {
      const answer = j.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n").trim();
      return { answer, tools: used, model };
    }
    const results = [];
    for (const c of calls) {
      used.push({ name: c.name, input: c.input });
      try {
        results.push({ type: "tool_result", tool_use_id: c.id, content: await callTool(deps.db(), c.name, c.input ?? {}) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: c.id, content: `error: ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  throw new AskError(502, "no answer");
}
