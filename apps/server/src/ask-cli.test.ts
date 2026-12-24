import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AskError } from "./ask";
import { askCli, cliArgs, findClaude, mcpConfig, parseStream, prompt, type Run, spawnRun } from "./ask-cli";

const lines = (...e: unknown[]) => e.map((x) => JSON.stringify(x)).join("\n");
const ok = lines(
  { type: "system", subtype: "init", model: "claude-opus-x" },
  { type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__ksiegowosc-legal__get_provision", input: { cite: "art. 112 VAT" } }] } },
  { type: "result", subtype: "success", is_error: false, result: " Do końca 2032 (art. 112 VAT). " },
);

describe("ask through Claude Code", () => {
  test("args: no built-in tools, only the legal MCP server, no saved session", () => {
    const a = cliArgs("opus", "/tmp/m.json", "SYS");
    expect(a.slice(a.indexOf("--tools"), a.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
    expect(a).toContain("--strict-mcp-config");
    expect(a[a.indexOf("--allowedTools") + 1]).toBe("mcp__ksiegowosc-legal__*");
    expect(a[a.indexOf("--model") + 1]).toBe("opus");
    expect(a).toContain("--no-session-persistence");
  });

  test("MCP config uses absolute paths", () => {
    const c = JSON.parse(mcpConfig("/usr/bin/bun", "/repo"));
    expect(c.mcpServers["ksiegowosc-legal"]).toEqual({ type: "stdio", command: "/usr/bin/bun", args: ["/repo/tools/legal-rag/src/mcp.ts"] });
  });

  test("prompt carries the last turns", () => {
    expect(prompt("B?", [])).toBe("B?");
    expect(prompt("B?", [{ q: "A?", a: "a" }])).toContain("Użytkownik: A?\nTy: a");
  });

  test("parse: answer, tools without the MCP prefix, model from init", () => {
    expect(parseStream(ok, "opus")).toEqual({
      answer: "Do końca 2032 (art. 112 VAT).", model: "claude-opus-x",
      tools: [{ name: "get_provision", input: { cite: "art. 112 VAT" } }],
    });
  });

  test("an error result or no result is a 502", () => {
    expect(() => parseStream(lines({ type: "result", subtype: "error_max_turns", is_error: true }), "opus")).toThrow(AskError);
    expect(() => parseStream("", "opus")).toThrow("no answer");
  });

  test("the child never sees an API key; empty question is a 400", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    let seen: Record<string, string> = {};
    let stdin = "";
    const run: Run = async (_cmd, input, env) => { seen = env; stdin = input; return { code: 0, out: ok, err: "" }; };
    const r = await askCli({ claude: "/bin/claude", run, system: () => "S" }, "Do kiedy?");
    expect(r.answer).toContain("2032");
    expect(seen.ANTHROPIC_API_KEY).toBeUndefined();
    expect(stdin).toBe("Do kiedy?");
    delete process.env.ANTHROPIC_API_KEY;
    await expect(askCli({ claude: "/bin/claude", run }, " ")).rejects.toThrow("empty");
  });

  test("a crash with no result is a 502 with the tail of stderr", async () => {
    const run: Run = async () => ({ code: 1, out: "", err: "not logged in" });
    await expect(askCli({ claude: "/bin/claude", run, system: () => "S" }, "x")).rejects.toThrow("not logged in");
  });

  test("findClaude: KSIEGOWOSC_CLAUDE, then ~/.local/bin/claude, then PATH, else none", () => {
    const home = mkdtempSync(join(tmpdir(), "ks-claude-"));
    const bin = join(home, ".local/bin/claude"), own = join(home, "my-claude");
    const none = () => null;
    expect(findClaude({}, home, none)).toBeUndefined();
    expect(findClaude({ KSIEGOWOSC_CLAUDE: own }, home, () => join(home, "missing"))).toBeUndefined();
    expect(findClaude({}, home, () => own)).toBeUndefined();
    writeFileSync(own, "");
    expect(findClaude({}, home, () => own)).toBe(own);
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    writeFileSync(bin, "");
    expect(findClaude({}, home, () => own)).toBe(bin);
    expect(findClaude({ KSIEGOWOSC_CLAUDE: own }, home, none)).toBe(own);
    rmSync(home, { recursive: true, force: true });
  });

  test("spawnRun: feeds stdin, gives back out, err and the exit code; kills a child that runs too long", async () => {
    const env = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
    expect(await spawnRun(["cat"], "hej", env, 10_000)).toEqual({ code: 0, out: "hej", err: "" });
    const d = mkdtempSync(join(tmpdir(), "ks-run-")), sh = join(d, "fail.sh");
    writeFileSync(sh, "#!/bin/sh\necho oops >&2\nexit 3\n");
    chmodSync(sh, 0o700);
    expect(await spawnRun([sh], "", env, 10_000)).toEqual({ code: 3, out: "", err: "oops\n" });
    const t0 = Date.now();
    const slow = await spawnRun(["sleep", "30"], "", env, 50);
    expect(slow.code).not.toBe(0);
    expect(Date.now() - t0).toBeLessThan(10_000);
    rmSync(d, { recursive: true, force: true });
  });
});
