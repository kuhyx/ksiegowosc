// /api/ask through Claude Code (`claude -p`): the question runs on the user's Claude subscription (no API key),
// with model Opus by default. The CLI gets no built-in tools (no shell, no files, no web), only the legal-rag MCP
// server (search_law, get_provision, search_rulings, library_status, run_check), and the skill as its system prompt.
// ANTHROPIC_API_KEY is removed from the child's env so the call can never bill the API.
import { existsSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type Answer, AskError, systemPrompt, type Turn } from "./ask";

export const CLI_MODEL = process.env.KSIEGOWOSC_MODEL ?? "opus";
const REPO = join(import.meta.dir, "../../..");
const SERVER = "ksiegowosc-legal";
const TIMEOUT_MS = 6 * 60_000;
const MAX_Q = 4000;

/** The claude binary, or undefined (then main.ts falls back to the API key route). */
export function findClaude(env: Record<string, string | undefined> = process.env, home = homedir(),
  which: (cmd: string) => string | null = Bun.which): string | undefined {
  for (const p of [env.KSIEGOWOSC_CLAUDE, join(home, ".local/bin/claude"), which("claude")]) {
    if (p && existsSync(p)) return p;
  }
  return undefined;
}

/** An MCP config with absolute paths, so the CLI finds bun and the server under systemd's short PATH. */
export function mcpConfig(bun = process.execPath, repo = REPO): string {
  return JSON.stringify({ mcpServers: { [SERVER]: { type: "stdio", command: bun, args: [join(repo, "tools/legal-rag/src/mcp.ts")] } } });
}

export function cliArgs(model: string, mcpFile: string, system: string): string[] {
  return ["-p", "--model", model, "--output-format", "stream-json", "--verbose", "--tools", "",
    "--strict-mcp-config", "--mcp-config", mcpFile, "--allowedTools", `mcp__${SERVER}__*`,
    "--system-prompt", system, "--no-session-persistence", "--setting-sources", ""];
}

/** The prompt: the last turns, then the question (the CLI is one shot, so the history rides in the text). */
export function prompt(q: string, history: Turn[]): string {
  const past = history.slice(-6).map((t) => `Użytkownik: ${t.q}\nTy: ${t.a}`).join("\n\n");
  return past ? `Wcześniejsza rozmowa:\n${past}\n\nNowe pytanie:\n${q}` : q;
}

/** Reads the stream-json lines: tool calls from assistant messages, the answer from the result line. */
export function parseStream(out: string, model: string): Answer {
  const tools: Answer["tools"] = [];
  let answer = "";
  let error = "";
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue;
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "system" && e.subtype === "init" && e.model) model = e.model;
    if (e.type === "assistant") {
      for (const b of e.message?.content ?? []) {
        if (b.type === "tool_use") tools.push({ name: String(b.name).replace(`mcp__${SERVER}__`, ""), input: b.input });
      }
    }
    if (e.type === "result") {
      if (e.is_error || e.subtype !== "success") error = String(e.result ?? e.subtype ?? "error");
      else answer = String(e.result ?? "").trim();
    }
  }
  if (error) throw new AskError(502, `Claude Code: ${error.slice(0, 300)}`);
  if (!answer) throw new AskError(502, "Claude Code gave no answer");
  return { answer, tools, model };
}

export type Run = (cmd: string[], stdin: string, env: Record<string, string>, timeoutMs: number) =>
  Promise<{ code: number; out: string; err: string }>;

/** The real runner: spawns the CLI in the repo, kills it after timeoutMs. */
export const spawnRun: Run = async (cmd, stdin, env, timeoutMs) => {
  const p = Bun.spawn(cmd, { cwd: REPO, env, stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), timeoutMs);
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  clearTimeout(timer);
  return { code, out, err };
};

export interface CliDeps { claude: string; run?: Run; system?: () => string; model?: string }

export async function askCli(deps: CliDeps, q: string, history: Turn[] = []): Promise<Answer> {
  if (typeof q !== "string" || !q.trim()) throw new AskError(400, "question is empty");
  if (q.length > MAX_Q) throw new AskError(400, `question is longer than ${MAX_Q} characters`);
  const model = deps.model ?? CLI_MODEL;
  const mcpFile = join(tmpdir(), `ksiegowosc-mcp-${process.pid}.json`);
  writeFileSync(mcpFile, mcpConfig(), { mode: 0o600 });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("ANTHROPIC_")) env[k] = v;
  env.PATH = `${join(homedir(), ".local/bin")}:${env.PATH ?? "/usr/bin:/bin"}`;
  const r = await (deps.run ?? spawnRun)([deps.claude, ...cliArgs(model, mcpFile, (deps.system ?? systemPrompt)())],
    prompt(q, history), env, TIMEOUT_MS);
  if (r.code !== 0 && !r.out.includes('"type":"result"')) {
    throw new AskError(502, `Claude Code exited ${r.code}: ${(r.err || r.out).trim().slice(-300)}`);
  }
  return parseStream(r.out, model);
}
