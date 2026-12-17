import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askHidden, onTty, run, withPesel } from "./pesel-cli";

// A made-up PESEL with a valid check digit (the one the DRA tests use), never a real one.
const FAKE = "18111193241";

test("adds pesel and keeps the other settings", () => {
  const out = JSON.parse(withPesel('{"firmStart":"2026-06-08","cut":{"2026":true}}', FAKE, "181111"));
  expect(out).toEqual({ firmStart: "2026-06-08", cut: { "2026": true }, pesel: FAKE });
  expect(JSON.parse(withPesel("", ` ${FAKE} `, "")).pesel).toBe(FAKE);
});

test("refuses a typo, a short one, or one that differs from the provider, and never echoes the digits", () => {
  const errs = [() => withPesel("{}", "18111193242", ""), () => withPesel("{}", "1811119324", ""), () => withPesel("{}", FAKE, "999999")];
  for (const f of errs) {
    expect(f).toThrow();
    try { f(); } catch (e) { expect((e as Error).message).not.toMatch(/\d{6,}/); }
  }
});

const tmp = mkdtempSync(join(tmpdir(), "pesel-cli-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

test("askHidden reads with echo off from the terminal; no terminal, no PESEL", () => {
  let cmd: string[] = [];
  expect(askHidden("PESEL: ", (c) => ((cmd = c), { exitCode: 0, stdout: ` ${FAKE}\n` }))).toBe(FAKE);
  expect(cmd.slice(0, 2)).toEqual(["bash", "-c"]);
  expect(cmd[2]).toContain('read -rs -p "PESEL: " v </dev/tty');
  expect(() => askHidden("x", () => ({ exitCode: 1, stdout: "" }))).toThrow("no terminal to read from");
  expect(onTty(["printf", "ok"]).stdout.toString()).toBe("ok");
});

test("run: asks twice, saves mode 600, keeps the rest of tax.json, never shows the digits", async () => {
  const settings = join(tmp, "tax.json"), snapshots = join(tmp, "provider");
  const out: string[] = [];
  const log = (s: string) => out.push(s);
  expect(await run([], { settings, snapshots, ask: () => FAKE, log })).toBe(0);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ pesel: FAKE });
  expect(statSync(settings).mode & 0o777).toBe(0o600);
  expect(out).toEqual([`saved in ${settings} (mode 600). Try: ksiegowosc dra`]);

  mkdirSync(join(snapshots, "2026-12-08"), { recursive: true });
  writeFileSync(join(snapshots, "2026-12-08/account.json"), JSON.stringify({ company_data: { pesel: "181111*****" } }));
  writeFileSync(settings, JSON.stringify({ firmStart: "2026-06-08", pesel: FAKE }));
  out.length = 0;
  const asked: string[] = [];
  await run([], { settings, snapshots, ask: (p) => (asked.push(p), FAKE), log });
  expect(asked).toEqual(["PESEL (not shown): ", "once more: "]);
  expect(out[0]).toBe("tax.json holds a PESEL already; this replaces it.");
  expect(out[1]).toEndWith("; its first 6 digits match the provider. Try: ksiegowosc dra");
  expect(out.join("\n")).not.toMatch(/\d{6}/);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ firmStart: "2026-06-08", pesel: FAKE });

  writeFileSync(join(snapshots, "2026-12-08/account.json"), JSON.stringify([{ company_data: { pesel: "999999*****" } }]));
  await expect(run([], { settings, snapshots, ask: () => FAKE, log })).rejects.toThrow("the first digits differ");
  let n = 0;
  await expect(run([], { settings, snapshots, ask: () => (n++ ? FAKE : "18111193242"), log })).rejects.toThrow("the two entries differ; nothing saved");
  expect(JSON.parse(readFileSync(settings, "utf8")).firmStart).toBe("2026-06-08");
});
