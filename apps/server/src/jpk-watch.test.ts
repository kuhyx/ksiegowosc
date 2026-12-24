// The accountant's JPK file comes by itself: to Dokumenty firmy, to Pobrane, and as a note. Gmail is a fake; the names are made up.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { readNote, saveNote } from "@ksiegowosc/provider-export/phone-note";
import { askAgain } from "./jpk-mail";
import { lookJpk, pcNotify, tellJpk, watchJpk } from "./jpk-watch";

const XML = "jpk_v7m_2026-11-01_1.xml";
const sale = { number: "1", issueDate: "2026-11-28", workEnd: "2026-11-28", kind: "np-28b", net: gr(1_000_000), buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" } };
const books = { snapshot: "s", settings: { taxOffice: "0202", firmStart: "2026-11-02", sickness: false, cut: {}, pit11From: {}, jobs: {} }, books: { sales: [sale], buys: [] }, account: {}, inf: { saf: [], pit: [], zus: [] } } as any;

test("lookJpk: a new file goes to both folders and is told once; a corrected one again; nothing without the accountant's address or books", async () => {
  const h = mkdtempSync(join(tmpdir(), "jpk-watch-")), downloads = join(h, "Pobrane"), told: string[] = [];
  mkdirSync(downloads);
  let id = "", reply = "", asked = 0;
  const jpk = { file: join(h, "jpk-mail.json"), documents: join(h, "documents"), downloads, came: (p: string, m: { id: string }) => void told.push(`${p} ${m.id}`),
    gmail: async (a: string[]) => {
      asked++;
      if (a[0] === "save") writeFileSync(join(a[2]!, XML), "x");
      return a[0] === "save" ? "" : a[1]!.startsWith("in:sent") ? reply : id && `${id}  Mon, 21 Dec 2026 09:00:00 +0100\n  from x\n  JPK 1126  (thread ${id})\n`;
    } };
  const x = { load: async () => books, today: () => "2026-12-21" as any, config: h, jpk }, look = (y = x) => { askAgain(); return lookJpk(y); };
  await look();
  expect(asked).toBe(0);
  writeFileSync(join(h, "accountant.json"), JSON.stringify({ email: "biuro@example.com" }));
  await look({ ...x, load: async () => { throw new Error("no snapshot"); } });
  await look();
  expect([asked, told, existsSync(jpk.documents)]).toEqual([1, [], false]);
  id = "7";
  await look();
  expect([told, readdirSync(jpk.documents), readdirSync(downloads)]).toEqual([["2026-11 7"], [XML], [XML]]);
  rmSync(join(downloads, XML)); // you tidied Pobrane: it does not come back
  await look();
  expect([told.length, readdirSync(downloads)]).toEqual([1, []]);
  id = "8";
  askAgain();
  await watchJpk(x, 5);
  expect([told, readdirSync(downloads)]).toEqual([["2026-11 7", "2026-11 8"], [XML]]);
  // You sent the UPO back already: nothing to tell.
  id = "9"; reply = "5  Tue, 22 Dec 2026 10:00:00 +0100\n  from x\n  Re: JPK 1126  (thread 5)\n";
  await look();
  await Bun.sleep(20); // the watch's own looks
  expect(told).toHaveLength(2);
});

test("tellJpk: a note on the PC, and first in the phone's note of the day", () => {
  const note = join(mkdtempSync(join(tmpdir(), "jpk-tell-")), "note.json"), pc: string[][] = [], m = { id: "7", day: "2026-12-21", file: { folder: "firma", file: XML } };
  const tell = tellJpk({ note, today: () => "2026-12-21" as any, notify: pcNotify(() => "/bin/n", (c) => pc.push(c)) });
  const line = `JPK 2026-11: plik z biura przyszedł i jest pobrany (${XML}). Wyślij go: aplikacja > Terminy`;
  saveNote(note, { title: "t", body: "old", urgent: true }, "2026-12-20");
  tell("2026-11", m);
  expect(readNote(note)).toMatchObject({ body: line, urgent: false, day: "2026-12-21" });
  saveNote(note, { title: "t", body: "TODAY ZUS", urgent: true, actions: [{ label: "a", path: "/api/note/act/b" }] }, "2026-12-21");
  tell("2026-11", m);
  expect(readNote(note)).toMatchObject({ body: `${line}\nTODAY ZUS`, urgent: true, actions: [{ label: "a", path: "/api/note/act/b" }] });
  expect(pc[0]).toEqual(["notify-send", "Księgowość: do zrobienia", line]);
  pcNotify(() => null, () => { throw new Error("no notify-send here"); })("a", "b");
});
