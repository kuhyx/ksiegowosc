import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { KSEF_APP_LIVE } from "@ksiegowosc/xml/ksef-live";
import { Q1, Q2, run as goLive } from "./cli";
import { USAGE, realKsefDeps, run } from "./ksef-cli";
import { ksefSetup, tok } from "./test-fixture";

const FROM = "2026-09-12";

test("read-key: a token already on the clipboard is taken at once: no browser, no question; saved (600), clipboard emptied", async () => {
  const t = tok(undefined, "20271210");
  const s = ksefSetup({ clip: [` ${t}\n`] });
  expect(await run(["read-key"], s.d)).toBe(0);
  expect(s.tried).toEqual([`1111111111 ${t} ${FROM}`]);
  expect(s.opened).toEqual([]);
  expect(s.made()).toBe(0);
  expect(readFileSync(s.d.readToken, "utf8")).toBe(`${t}\n`);
  expect(statSync(s.d.readToken).mode & 0o777).toBe(0o600);
  expect(s.cleared()).toBe(1);
  expect(s.live()).toBeNull();
  expect(s.text()).toContain(`KSeF holds 3 sales invoice(s) of yours since ${FROM}; nothing is ever sent`);
  expect(s.text()).toContain("The key works until 2027-12-10; the app warns you 14 days before.");
  expect(s.out.at(-1)).toBe("Sprawdź u źródła now checks them against the provider. To stop: ksiegowosc ksef read-key off");
  expect(await run(["status"], s.d)).toBe(0);
  expect(s.out.slice(-2)).toEqual(["KSeF reading: on (ksef-read-token)", "KSeF sending: off (test host only)"]);
  expect(await run(["read-key", "off"], s.d)).toBe(0);
  expect(existsSync(s.d.readToken)).toBe(false);
  await run(["status"], s.d);
  expect(s.out.at(-2)).toBe("KSeF reading: off");
});

test("read-key: else it opens Aplikacja Podatnika, says what to click, and takes the token the moment it is copied", async () => {
  const t = tok();
  const s = ksefSetup({ clip: ["some text", null, "some text", t] });
  expect(await run(["read-key"], s.d)).toBe(0);
  expect(s.opened).toEqual([KSEF_APP_LIVE]);
  expect(s.text()).toContain("Tokeny, then Generuj token");
  expect(s.text()).toContain("Got the token from the clipboard.");
  expect(s.text()).toContain("The key works until 2027-03-10");
  expect(readFileSync(s.d.readToken, "utf8")).toBe(`${t}\n`);
  expect(s.stopped()).toBeGreaterThan(0);
});

test("read-key: a pasted token counts too; Enter alone stops; a typed token KSeF refuses is not saved", async () => {
  const typed = ksefSetup({ lines: ["ref|read"], opens: false });
  expect(await run(["read-key"], typed.d)).toBe(0);
  expect(typed.text()).toContain(`Open ${KSEF_APP_LIVE} in your browser.`);
  expect(typed.text()).not.toContain("works until");
  expect(readFileSync(typed.d.readToken, "utf8")).toBe("ref|read\n");
  expect(typed.cleared()).toBe(0);
  const empty = ksefSetup({ lines: [""] });
  expect(await run(["read-key"], empty.d)).toBe(1);
  expect(empty.text()).toContain("No token, nothing changed.");
  const bad = ksefSetup({ lines: ["t"], refuse: ["t"] });
  expect(await run(["read-key"], bad.d)).toBe(1);
  expect(bad.text()).toContain("refused the token, nothing saved: 401");
  expect(existsSync(bad.d.readToken)).toBe(false);
});

test("read-key: another firm's token, or one KSeF refuses, is not saved, and it waits for the next one", async () => {
  const other = tok("2222222222"), old = tok(undefined, undefined, "b"), good = tok(undefined, undefined, "c");
  const s = ksefSetup({ clip: [other, other, old, old, good], refuse: [old] });
  expect(await run(["read-key"], s.d)).toBe(0);
  expect(s.text()).toContain("That token is for another firm, not yours: not saved.");
  expect(s.text()).toContain("Copy another token, or paste it here.");
  expect(s.tried.map((x) => x.split(" ")[1])).toEqual([old, good]);
  expect(s.made()).toBe(2);
  expect(readFileSync(s.d.readToken, "utf8")).toBe(`${good}\n`);
  const first = ksefSetup({ clip: [old, null], refuse: [old], lines: [""] });
  expect(await run(["read-key"], first.d)).toBe(1);
  expect(first.text()).toContain("The clipboard holds a KSeF token: trying it.");
  expect(first.opened).toEqual([KSEF_APP_LIVE]);
});

test("read-key: no token in time, nothing changed", async () => {
  const s = ksefSetup();
  expect(await run(["read-key"], s.d)).toBe(1);
  expect(s.out.at(-1)).toContain("No token came, nothing changed.");
  expect(existsSync(s.d.readToken)).toBe(false);
});

test("status names the sending switch too, once go-live turned it on", async () => {
  const s = ksefSetup({ answers: [Q1, Q2, "tok"] });
  expect(await goLive(["ksef"], s.d)).toBe(0);
  await run(["status"], s.d);
  expect(s.out.at(-1)).toBe("KSeF sending: REAL (go-live)");
});

test("read-key: refused under Claude Code or with no terminal; usage; no firm", async () => {
  for (const o of [{ env: { CLAUDECODE: "1" } }, { tty: false }]) {
    const s = ksefSetup({ ...o, clip: [tok()] });
    expect(await run(["read-key"], s.d)).toBe(3);
    expect(s.text()).toContain("only you");
    expect(s.tried).toEqual([]);
  }
  const u = ksefSetup();
  for (const argv of [[], ["read-key", "x"], ["read-key", "off", "x"], ["status", "x"], ["ksef"]]) expect(await run(argv, u.d)).toBe(2);
  expect(u.out.at(-1)).toBe(USAGE);
  const none = ksefSetup({ company: null });
  expect(await run(["read-key"], none.d)).toBe(1);
  expect(none.text()).toContain("not ready");
});

test("the real parts: the list goes to the live host only; sleep waits", async () => {
  const hosts: string[] = [];
  const d = realKsefDeps(undefined, async (url) => { hosts.push(new URL(url).hostname); throw new Error("offline"); });
  await expect(d.sales("1", "t", FROM)).rejects.toThrow(/offline/);
  expect(hosts).toEqual([["api", "ksef", "mf", "gov", "pl"].join(".")]);
  await d.sleep(0);
  expect(d.waitMs).toBe(15 * 60e3);
});
