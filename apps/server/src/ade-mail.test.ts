import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Gmail, gmailCli, hits, lookupMailAde, mailAdeNow, readMailAde, refreshMailAde, warsawDay } from "./ade-mail";

const dir = () => mkdtempSync(join(tmpdir(), "ade-mail-"));

// What gmail_mcp.py prints (search: newest first; read: headers, then the text).
const MADE = `1000000000000000001  Mon, 02 Feb 2026 10:00:00 +0100
  from kontakt@edoreczenia.gov.pl
  to JAN@EXAMPLE.COM
  Adres do e-Doręczeń został utworzony  (thread 1000000000000000001)
1000000000000000002  Mon, 03 Nov 2025 10:00:00 +0000
  from kontakt@edoreczenia.gov.pl
  Adres do e-Doręczeń został utworzony  (thread 1000000000000000002)
`;
const ABOUT = `1000000000000000003  Tue, 17 Feb 2026 10:00:00 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: przypomnienie o oczekujących przesyłkach.  (thread 1000000000000000003)
1000000000000000004  Tue, 10 Feb 2026 10:05:00 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: nowe przesyłki.  (thread 1000000000000000004)
1000000000000000005  Tue, 10 Feb 2026 10:00:00 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: Regulamin świadczenia usługi  (thread 1000000000000000005)
1000000000000000001  Mon, 02 Feb 2026 10:00:00 +0100
  from kontakt@edoreczenia.gov.pl
  Adres do e-Doręczeń został utworzony  (thread 1000000000000000001)
`;
const fake = (made = MADE, about = ABOUT, asked: string[][] = []): Gmail => async (args) => {
  asked.push(args);
  const L = "PPSA-E-00000000-0000-0000-0000-000000000000";
  if (args[0] === "read" && args[1] === "1000000000000000004") return `numer: ${L}.\n(${L})`;
  if (args[0] === "read") return args[1] === "1000000000000000001" ? "Subject: x\n\nAdres to:\n\nAE:PL-00000-00000-AAAAA-00\n" : "Subject: y\n\nAE:PL-11111-11111-BBBBB-11";
  return args[1]!.startsWith('"AE:PL-00000') ? about : args[1]!.startsWith('"AE:') ? "" : made;
};

test("warsawDay: the day in Warsaw; empty for no date", () => {
  expect(warsawDay("Thu, 01 Jan 2026 23:30:00 +0000")).toBe("2026-01-02");
  expect(warsawDay("Mon, 02 Feb 2026 10:00:00 +0100")).toBe("2026-02-02");
  expect(warsawDay("nonsense")).toBe("");
});

test("hits reads the CLI's list: id, day, subject without the thread", () => {
  expect(hits(MADE)).toEqual([
    { id: "1000000000000000001", day: "2026-02-02", subject: "Adres do e-Doręczeń został utworzony" },
    { id: "1000000000000000002", day: "2025-11-03", subject: "Adres do e-Doręczeń został utworzony" }]);
  expect(hits("no messages\n")).toEqual([]);
  expect(hits("1  Tue, 10 Feb 2026 10:05:00 +0000\n  from a\n")).toEqual([{ id: "1", day: "2026-02-10", subject: "" }]);
});

test("lookupMailAde: the firm's box (made on or after the CEIDG-1 day), activated, its letters", async () => {
  const asked: string[][] = [];
  expect(await lookupMailAde(fake(MADE, ABOUT, asked), "2026-01-26")).toEqual(
    { ade: "AE:PL-00000-00000-AAAAA-00", created: "2026-02-02", active: "2026-02-10", letters: [{ day: "2026-02-10", id: "PPSA-E-00000000-0000-0000-0000-000000000000" }] });
  expect(asked).toEqual([["search", 'from:edoreczenia.gov.pl subject:"został utworzony"', "-n", "10"], ["read", "1000000000000000001"],
    ["search", '"AE:PL-00000-00000-AAAAA-00"', "-n", "50"], ["read", "1000000000000000004"]]);
  // With no day: the oldest made; one made before the day only: that one; nothing about it: no activation, no letters.
  expect(await lookupMailAde(fake())).toEqual({ ade: "AE:PL-11111-11111-BBBBB-11", created: "2025-11-03" });
  expect((await lookupMailAde(fake(MADE.split("\n").slice(4).join("\n")), "2026-01-26")).created).toBe("2025-11-03");
  expect(await lookupMailAde(fake("no messages\n"))).toEqual({});
  expect(await lookupMailAde(async (a) => a[0] === "read" ? "no address" : MADE)).toEqual({});
});

test("refreshMailAde asks once a day, keeps the answer or the error, asks again an hour after an error", async () => {
  const f = join(dir(), "sub", "ade-mail.json");
  let asks = 0;
  const ok: Gmail = async (a) => (asks++, fake()(a));
  expect(readMailAde(f)).toBeNull();
  await refreshMailAde(f, "2026-12-05", ok, "2026-01-26");
  expect(readMailAde(f)).toEqual({ at: "2026-12-05", ade: "AE:PL-00000-00000-AAAAA-00", created: "2026-02-02", active: "2026-02-10", letters: [{ day: "2026-02-10", id: "PPSA-E-00000000-0000-0000-0000-000000000000" }] });
  await refreshMailAde(f, "2026-12-05", ok);
  expect(asks).toBe(4);
  await refreshMailAde(f, "2026-12-06", async () => { throw new Error("Gmail: no app password"); }, "", 1000);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ at: "2026-12-06", error: "Gmail: no app password", tried: 1000 });
  await refreshMailAde(f, "2026-12-06", ok, "", 1000 + 3_599_999);
  expect(readMailAde(f)?.error).toBe("Gmail: no app password");
  await refreshMailAde(f, "2026-12-06", ok, "", 1000 + 3_600_000);
  expect(readMailAde(f)?.error).toBeUndefined();
  writeFileSync(f, '{"at":"2026-12-06","error":"old, no time"}');
  await refreshMailAde(f, "2026-12-06", ok);
  expect(readMailAde(f)?.ade).toBe("AE:PL-11111-11111-BBBBB-11");
});

test("mailAdeNow gives the answer kept so far and starts one new ask, not two at once", async () => {
  const f = join(dir(), "ade-mail.json");
  writeFileSync(f, '{"at":"2026-12-04","ade":"AE:old"}');
  let release!: () => void, asks = 0;
  const slow: Gmail = () => (asks++, new Promise<string>((r) => (release = () => r("no messages\n"))));
  expect(mailAdeNow(f, "2026-12-05", slow)).toEqual({ at: "2026-12-04", ade: "AE:old" });
  expect(mailAdeNow(f, "2026-12-05", slow)).toEqual({ at: "2026-12-04", ade: "AE:old" });
  expect(asks).toBe(1);
  release();
  await Bun.sleep(10);
  expect(readMailAde(f)).toEqual({ at: "2026-12-05" });
});

test("gmailCli runs the script with python and gives its output; its last error line when it fails; no script, no run", async () => {
  const d = dir(), py = join(d, "py");
  writeFileSync(py, '#!/bin/sh\nshift\nif [ "$1" = fail ]; then echo "Traceback" >&2; echo "GmailError: not set up" >&2; exit 1; fi\nif [ "$1" = quiet ]; then exit 3; fi\necho "ran $*"\n');
  chmodSync(py, 0o755);
  writeFileSync(join(d, "gmail.py"), "");
  const g = gmailCli(join(d, "gmail.py"), py);
  expect(await g(["search", "q"])).toBe("ran search q\n");
  await expect(g(["fail"])).rejects.toThrow("Gmail: GmailError: not set up");
  await expect(g(["quiet"])).rejects.toThrow("Gmail: kod 3");
  await expect(gmailCli(join(d, "none.py"), py)(["x"])).rejects.toThrow("brak ");
});
