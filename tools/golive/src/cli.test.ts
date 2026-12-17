import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Q1, Q2, onTty, read, realDeps, run } from "./cli";
import { setup } from "./test-fixture";

test("on: two answers, the token unseen, a login on the real KSeF, then live.json (600)", async () => {
  const s = setup({ answers: [Q1, Q2, "ref|tok"] });
  expect(await run(["ksef"], s.d)).toBe(0);
  expect(s.checked).toEqual(["1111111111 ref|tok"]);
  expect(s.live()).toEqual({ ksef: { on: true, at: "2026-12-10T10:00:00.000Z" } });
  expect(readFileSync(s.d.token, "utf8")).toBe("ref|tok\n");
  expect(statSync(s.d.token).mode & 0o777).toBe(0o600);
  expect(statSync(s.d.live).mode & 0o777).toBe(0o600);
  expect(await run(["ksef"], s.d)).toBe(0);
  expect(s.text()).toContain("already REAL");
  expect(await run(["status"], s.d)).toBe(0);
  expect(s.out.at(-1)).toBe("KSeF: REAL (on since 2026-12-10T10:00:00.000Z)");
  expect(await run(["off", "ksef"], s.d)).toBe(0);
  expect(s.live().ksef.on).toBe(false);
  await run(["status"], s.d);
  expect(s.out.at(-1)).toContain("test only");
  // Again: Enter keeps the saved token.
  s.d.ask = (() => { const a = [Q1, Q2]; return () => a.shift()!; })();
  s.d.askHidden = () => "";
  expect(await run(["ksef"], s.d)).toBe(0);
  expect(s.checked.at(-1)).toBe("1111111111 ref|tok");
});

test("refused with no terminal or under Claude Code; nothing written", async () => {
  const cases: { tty?: boolean; env?: Record<string, string> }[] = [{ tty: false }, { env: { CLAUDECODE: "1" } }, { env: { CLAUDE_CODE_ENTRYPOINT: "cli" } }];
  for (const o of cases) {
    const s = setup({ ...o, answers: [Q1, Q2, "t"] });
    expect(await run(["ksef"], s.d)).toBe(3);
    expect(s.text()).toContain("only you");
    expect(s.live()).toBeNull();
    expect(s.checked).toEqual([]);
  }
});

test("a wrong answer, no token, a refused token, or a missing seller: nothing changes", async () => {
  for (const answers of [["nie"], [Q1, "tak"], [Q1, Q2, ""]]) {
    const s = setup({ answers });
    expect(await run(["ksef"], s.d)).toBe(1);
    expect(s.live()).toBeNull();
  }
  const bad = setup({ answers: [Q1, Q2, "t"], check: async () => { throw new Error("450 zły token"); } });
  expect(await run(["ksef"], bad.d)).toBe(1);
  expect(bad.text()).toContain("refused the token, nothing changed: 450");
  expect(bad.live()).toBeNull();
  expect(existsSync(bad.d.token)).toBe(false);
  const none = setup({ company: null });
  expect(await run(["ksef"], none.d)).toBe(1);
  expect(none.text()).toContain("not ready");
  const half = setup({ company: { nip: "1" } });
  expect(await run(["ksef"], half.d)).toBe(1);
  expect(half.text()).toContain('company.json has no "addressL1"');
});

test("usage; off keeps the other switches; a broken live.json is replaced", async () => {
  const s = setup();
  expect(await run([], s.d)).toBe(2);
  expect(await run(["ksef", "now"], s.d)).toBe(2);
  expect(await run(["read", "ksef"], s.d)).toBe(2);
  expect(s.text()).toContain("ksiegowosc ksef read-key");
  writeFileSync(s.d.company, "{}");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(s.d.live, ".."), { recursive: true });
  writeFileSync(s.d.live, '{"bank":{"on":true}}');
  await run(["off", "ksef"], s.d);
  expect(s.live()).toEqual({ bank: { on: true }, ksef: { on: false, at: "2026-12-10T10:00:00.000Z" } });
  writeFileSync(s.d.live, "{bad");
  await run(["off", "ksef"], s.d);
  expect(s.live().ksef.on).toBe(false);
});

test("the real parts, faked: the terminal read, and the login goes to the live host only", async () => {
  const seen: string[][] = [];
  const spawn = (ok: boolean) => (cmd: string[]) => (seen.push(cmd), { exitCode: ok ? 0 : 1, stdout: { toString: () => " tak \n" } });
  expect(read("Q? ", true, spawn(true))).toBe("tak");
  expect(seen[0]![2]).toContain("read -rs");
  expect(() => read("Q? ", false, spawn(false))).toThrow(/no terminal/);
  const hosts: string[] = [];
  const d = realDeps(spawn(true), async (url) => { hosts.push(new URL(url).hostname); throw new Error("offline"); });
  expect(d.ask("a")).toBe("tak");
  expect(d.askHidden("b")).toBe("tak");
  expect(d.now()).toBeInstanceOf(Date);
  await expect(d.check("1", "t")).rejects.toThrow(/offline/);
  expect(hosts).toEqual([["api", "ksef", "mf", "gov", "pl"].join(".")]);
  expect(onTty(["printf", "ok"]).stdout.toString()).toBe("ok");
});
