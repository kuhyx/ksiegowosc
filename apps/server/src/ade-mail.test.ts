import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Gmail, gmailCli, hits, lookupMailAde, mailAdeNow, readMailAde, refreshMailAde, warsawDay } from "./ade-mail";

const dir = () => mkdtempSync(join(tmpdir(), "ade-mail-"));

// What gmail_mcp.py prints (search: newest first; read: headers, then the text).
const MADE = `1866857501158304594  Tue, 02 Jun 2026 06:20:50 +0200
  from kontakt@edoreczenia.gov.pl
  to KRZYSZTOFRUDNICKI0@GMAIL.COM
  Adres do e-Doręczeń został utworzony  (thread 1866857501158304594)
1852000000000000001  Sun, 21 Dec 2025 18:30:00 +0000
  from kontakt@edoreczenia.gov.pl
  Adres do e-Doręczeń został utworzony  (thread 1852000000000000001)
`;
const ABOUT = `1869317410593600545  Mon, 29 Jun 2026 08:00:03 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: przypomnienie o oczekujących przesyłkach.  (thread 1869317410593600545)
1868683640048969896  Mon, 22 Jun 2026 08:06:32 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: nowe przesyłki.  (thread 1868683640048969896)
1868683196834106051  Mon, 22 Jun 2026 07:59:29 +0000
  from Poczta Polska <informacja@poczta-polska.pl>
  eDoręczenie: Regulamin świadczenia usługi  (thread 1868683196834106051)
1866857501158304594  Tue, 02 Jun 2026 06:20:50 +0200
  from kontakt@edoreczenia.gov.pl
  Adres do e-Doręczeń został utworzony  (thread 1866857501158304594)
`;
const fake = (made = MADE, about = ABOUT, asked: string[][] = []): Gmail => async (args) => {
  asked.push(args);
  const L = "PPSA-E-b0047b2b-2eb7-4741-aa59-bfcf65f7484b";
  if (args[0] === "read" && args[1] === "1868683640048969896") return `numer: ${L}.\n(${L})`;
  if (args[0] === "read") return args[1] === "1866857501158304594" ? "Subject: x\n\nAdres to:\n\nAE:PL-22902-69717-VBJHT-23\n" : "Subject: y\n\nAE:PL-31572-13420-CGHII-23";
  return args[1]!.startsWith('"AE:PL-22902') ? about : args[1]!.startsWith('"AE:') ? "" : made;
};

test("warsawDay: the day in Warsaw; empty for no date", () => {
  expect(warsawDay("Mon, 29 Jun 2026 23:30:00 +0000")).toBe("2026-06-30");
  expect(warsawDay("Tue, 02 Jun 2026 06:20:50 +0200")).toBe("2026-06-02");
  expect(warsawDay("nonsense")).toBe("");
});

test("hits reads the CLI's list: id, day, subject without the thread", () => {
  expect(hits(MADE)).toEqual([
    { id: "1866857501158304594", day: "2026-06-02", subject: "Adres do e-Doręczeń został utworzony" },
    { id: "1852000000000000001", day: "2025-12-21", subject: "Adres do e-Doręczeń został utworzony" }]);
  expect(hits("no messages\n")).toEqual([]);
  expect(hits("1  Mon, 22 Jun 2026 08:06:32 +0000\n  from a\n")).toEqual([{ id: "1", day: "2026-06-22", subject: "" }]);
});

test("lookupMailAde: the firm's box (made on or after the CEIDG-1 day), activated, its letters", async () => {
  const asked: string[][] = [];
  expect(await lookupMailAde(fake(MADE, ABOUT, asked), "2026-05-25")).toEqual(
    { ade: "AE:PL-22902-69717-VBJHT-23", created: "2026-06-02", active: "2026-06-22", letters: [{ day: "2026-06-22", id: "PPSA-E-b0047b2b-2eb7-4741-aa59-bfcf65f7484b" }] });
  expect(asked).toEqual([["search", 'from:edoreczenia.gov.pl subject:"został utworzony"', "-n", "10"], ["read", "1866857501158304594"],
    ["search", '"AE:PL-22902-69717-VBJHT-23"', "-n", "50"], ["read", "1868683640048969896"]]);
  // With no day: the oldest made; one made before the day only: that one; nothing about it: no activation, no letters.
  expect(await lookupMailAde(fake())).toEqual({ ade: "AE:PL-31572-13420-CGHII-23", created: "2025-12-21" });
  expect((await lookupMailAde(fake(MADE.split("\n").slice(4).join("\n")), "2026-05-25")).created).toBe("2025-12-21");
  expect(await lookupMailAde(fake("no messages\n"))).toEqual({});
  expect(await lookupMailAde(async (a) => a[0] === "read" ? "no address" : MADE)).toEqual({});
});

test("refreshMailAde asks once a day, keeps the answer or the error, asks again an hour after an error", async () => {
  const f = join(dir(), "sub", "ade-mail.json");
  let asks = 0;
  const ok: Gmail = async (a) => (asks++, fake()(a));
  expect(readMailAde(f)).toBeNull();
  await refreshMailAde(f, "2026-12-12", ok, "2026-05-25");
  expect(readMailAde(f)).toEqual({ at: "2026-12-12", ade: "AE:PL-22902-69717-VBJHT-23", created: "2026-06-02", active: "2026-06-22", letters: [{ day: "2026-06-22", id: "PPSA-E-b0047b2b-2eb7-4741-aa59-bfcf65f7484b" }] });
  await refreshMailAde(f, "2026-12-12", ok);
  expect(asks).toBe(4);
  await refreshMailAde(f, "2026-12-13", async () => { throw new Error("Gmail: no app password"); }, "", 1000);
  expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ at: "2026-12-13", error: "Gmail: no app password", tried: 1000 });
  await refreshMailAde(f, "2026-12-13", ok, "", 1000 + 3_599_999);
  expect(readMailAde(f)?.error).toBe("Gmail: no app password");
  await refreshMailAde(f, "2026-12-13", ok, "", 1000 + 3_600_000);
  expect(readMailAde(f)?.error).toBeUndefined();
  writeFileSync(f, '{"at":"2026-12-13","error":"old, no time"}');
  await refreshMailAde(f, "2026-12-13", ok);
  expect(readMailAde(f)?.ade).toBe("AE:PL-31572-13420-CGHII-23");
});

test("mailAdeNow gives the answer kept so far and starts one new ask, not two at once", async () => {
  const f = join(dir(), "ade-mail.json");
  writeFileSync(f, '{"at":"2026-12-11","ade":"AE:old"}');
  let release!: () => void, asks = 0;
  const slow: Gmail = () => (asks++, new Promise<string>((r) => (release = () => r("no messages\n"))));
  expect(mailAdeNow(f, "2026-12-12", slow)).toEqual({ at: "2026-12-11", ade: "AE:old" });
  expect(mailAdeNow(f, "2026-12-12", slow)).toEqual({ at: "2026-12-11", ade: "AE:old" });
  expect(asks).toBe(1);
  release();
  await Bun.sleep(10);
  expect(readMailAde(f)).toEqual({ at: "2026-12-12" });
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
