// The accountant's monthly e-mail with the JPK file, and the UPO among your files. Gmail is a fake; the names are made up.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Gmail } from "./ade-mail";
import { askAgain, findJpkMail, jpkMailFresh, jpkMailKnown, jpkMailNow, jpkSubject, jpkUpo } from "./jpk-mail";

const dir = () => mkdtempSync(join(tmpdir(), "jpk-mail-"));
const ACCOUNTANT = "biuro@example.com", XML = "jpk_v7m_2026-11-01_1111111111.xml";
const hit = (id: string, day: string) => `${id}  ${day}\n  from x\n  JPK 1126  (thread ${id})\n`;
const SENT = hit("9", "Fri, 04 Dec 2026 10:00:00 +0100");

/** Gmail with the accountant's e-mail (its files) and, if any, your reply. */
const fake = (files: string[], reply = "no messages\n", asked: string[][] = []): Gmail => async (args) => {
  asked.push(args);
  if (args[0] === "save") {
    for (const f of files) writeFileSync(join(args[2]!, f), `<JPK>${f}</JPK>`);
    return "";
  }
  return args[1]!.startsWith("in:sent") ? reply : hit("7", "Thu, 03 Dec 2026 09:00:00 +0100");
};
const deps = (gmail: Gmail) => { const d = dir(); return { file: join(d, "jpk-mail.json"), documents: join(d, "documents"), gmail }; };

test("jpkSubject: the month as the accountant writes it", () => expect(jpkSubject("2026-11")).toBe("JPK 1126"));

test("findJpkMail: the month's file goes to Dokumenty firmy, another month's never; your reply means sent", async () => {
  const asked: string[][] = [], x = deps(fake(["jpk_v7m_2026-10-01_1.xml", XML, "pismo.pdf"], SENT, asked));
  expect(await findJpkMail(x, ACCOUNTANT, "2026-11")).toEqual({ id: "7", day: "2026-12-03", file: { folder: "firma", file: XML }, answered: "2026-12-04" });
  expect(readdirSync(x.documents)).toEqual([XML]);
  expect(readFileSync(join(x.documents, XML), "utf8")).toContain("<JPK>");
  expect(asked.map((a) => a.slice(0, 2))).toEqual([["search", `from:${ACCOUNTANT} subject:JPK has:attachment after:2026/12/01`], ["save", "7"],
    ["search", `in:sent to:${ACCOUNTANT} subject:JPK has:attachment after:2026/12/03`]]);
  expect(existsSync(asked[1]![2]!)).toBe(false); // the temp folder is gone
  // The newest e-mail is a reply with another file: the one before it holds the file, whatever its subject says.
  const y = deps(async (args) => {
    if (args[0] === "save") writeFileSync(join(args[2]!, args[1] === "7" ? XML : "image.png"), "x");
    return args[0] === "save" || args[1]!.startsWith("in:sent") ? "" : hit("8", "Wed, 09 Dec 2026 09:00:00 +0100") + hit("7", "Thu, 03 Dec 2026 09:00:00 +0100").replace("JPK 1126", "JPK");
  });
  expect(await findJpkMail(y, ACCOUNTANT, "2026-11")).toEqual({ id: "7", day: "2026-12-03", file: { folder: "firma", file: XML } });
  // An e-mail without this month's file, and no e-mail at all.
  const z = deps(fake(["jpk_v7m_2026-10-01_1.xml"]));
  expect(await findJpkMail(z, ACCOUNTANT, "2026-11")).toBeNull();
  expect(existsSync(z.documents)).toBe(false);
  expect(await findJpkMail(deps(async () => "no messages\n"), ACCOUNTANT, "2026-11")).toBeNull();
});

test("jpkMailNow: answers from its file, looks behind each 10 minutes, at once after askAgain, never once answered", async () => {
  const asked: string[][] = [], x = deps(fake([XML], undefined, asked)), T = 1_800_000_000_000;
  expect(jpkMailNow(x, null, "2026-11", T)).toEqual({ mail: null }); // no address: nobody to look for
  const first = jpkMailNow(x, ACCOUNTANT, "2026-11", T);
  expect(first.mail).toBeNull();
  await first.asked;
  const kept = { id: "7", day: "2026-12-03", file: { folder: "firma", file: XML } };
  expect(jpkMailNow(x, ACCOUNTANT, "2026-11", T + 60_000)).toEqual({ mail: kept }); // under 10 minutes: no new look
  askAgain();
  await jpkMailNow({ ...x, gmail: fake([XML], SENT) }, ACCOUNTANT, "2026-11", T + 60_000).asked;
  askAgain();
  expect(jpkMailNow(x, ACCOUNTANT, "2026-11", T + 120_000)).toEqual({ mail: { ...kept, answered: "2026-12-04" } }); // answered: done for good
  expect(asked).toHaveLength(3);
  // Nothing yet, or no network: nothing is written, and it is asked again.
  const none = deps(async () => "no messages\n"), down = deps(async () => { throw new Error("no app password"); });
  for (const y of [none, down]) {
    await jpkMailNow(y, ACCOUNTANT, "2026-11", T).asked;
    expect(existsSync(y.file)).toBe(false);
    expect(jpkMailNow(y, ACCOUNTANT, "2026-11", T + 600_000).asked).toBeDefined();
  }
});

test("jpkMailFresh: the row you open sees the reply you just sent; a slow Gmail does not hold it, and its answer is kept", async () => {
  let reply = "no messages\n", slow = 0;
  const asked: string[] = [], gmail = fake([XML]), x = deps(async (args) => {
    asked.push(args[1]!);
    if (args[1]!.startsWith("in:sent")) { const now = reply; await Bun.sleep(slow); return now; }
    return gmail(args);
  });
  const kept = { id: "7", day: "2026-12-03", file: { folder: "firma", file: XML } }, sent = { ...kept, answered: "2026-12-04" };
  expect(await jpkMailFresh(x, null, "2026-11")).toBeNull(); // no address: nobody to look for
  expect(asked).toEqual([]);
  expect(await jpkMailFresh(x, ACCOUNTANT, "2026-11")).toEqual(kept); // not known yet: it waits for the file
  expect(await jpkMailFresh(x, ACCOUNTANT, "2026-11")).toEqual(kept); // no reply yet
  reply = SENT; slow = 30;
  const before = asked.length, two = [jpkMailFresh(x, ACCOUNTANT, "2026-11", 1), jpkMailFresh(x, ACCOUNTANT, "2026-11")];
  expect(await two[0]!).toEqual(kept);
  expect(await two[1]!).toEqual(sent);
  expect(asked.slice(before)).toEqual([`in:sent to:${ACCOUNTANT} subject:JPK has:attachment after:2026/12/03`]); // one search for both
  expect(await jpkMailFresh(x, ACCOUNTANT, "2026-11")).toEqual(sent);
  expect(asked).toHaveLength(before + 1); // answered: done for good
  // A whole look that began before your reply does not take it back.
  writeFileSync(x.file, JSON.stringify({ "2026-11": kept }));
  askAgain();
  const old = jpkMailNow({ ...x, gmail: fake([XML]) }, ACCOUNTANT, "2026-11").asked;
  writeFileSync(x.file, JSON.stringify({ "2026-11": sent }));
  await old;
  expect(jpkMailKnown(x, "2026-11")).toEqual(sent);
  // No network: what is known.
  writeFileSync(x.file, JSON.stringify({ "2026-11": kept }));
  expect(await jpkMailFresh({ ...x, gmail: async () => { throw new Error("offline"); } }, ACCOUNTANT, "2026-11")).toEqual(kept);
});

const REF = "0123456789abcdef0123456789abcdef";
const upoText = (month: number) => `Identyfikator dokumentu ${REF}\nCzęść deklaracyjna: ${month}/2026`;

test("jpkUpo: the month's UPO from the phone, Dokumenty firmy, or Pobrane (then copied), read only when newer than the month", () => {
  const d = dir(), documents = join(d, "documents"), downloads = join(d, "Pobrane"), phone = join(documents, "z-telefonu");
  const read: string[] = [], text = (f: string) => { read.push(f); const t = readFileSync(f, "utf8"); if (t === "bad") throw new Error("not a PDF"); return t; };
  expect(jpkUpo({ documents, downloads }, "2026-11", text)).toBeNull(); // no folders yet
  for (const f of [documents, downloads, phone]) mkdirSync(f, { recursive: true });
  const put = (f: string, t: string, day = "2026-12-04") => { writeFileSync(f, t); utimesSync(f, new Date(day), new Date(day)); };
  put(join(documents, "umowa.pdf"), "x", "2026-06-01"); // older than the month's end: not opened
  put(join(documents, "zly.pdf"), "bad");
  put(join(documents, "upo.pdf"), upoText(10)); // October's
  put(join(downloads, "przepis.pdf"), upoText(11)); // Pobrane: only a name with UPO
  expect(jpkUpo({ documents, downloads }, "2026-11", text)).toBeNull();
  expect(read.map((f) => f.split("/").at(-1)).sort()).toEqual(["upo.pdf", "zly.pdf"]);
  expect(jpkUpo({ documents }, "2026-10", text)).toEqual({ folder: "firma", file: "upo.pdf", ref: REF });
  put(join(downloads, "UPO_123.pdf"), upoText(11));
  expect(jpkUpo({ documents, downloads }, "2026-11", text)).toEqual({ folder: "firma", file: "UPO-JPK-2026-11.pdf", ref: REF });
  expect(existsSync(join(documents, "UPO-JPK-2026-11.pdf"))).toBe(true);
  put(join(phone, "skan.pdf"), upoText(11));
  expect(jpkUpo({ documents, downloads }, "2026-11", text)).toEqual({ folder: "telefon", file: "skan.pdf", ref: REF });
});

test("your own file in Dokumenty firmy: nothing waits for the accountant; your e-mail with the UPO means sent", async () => {
  let sent = "no messages\n";
  const asked: string[] = [], x = deps(async (args) => { asked.push(args[1]!); return args[1]!.startsWith("in:sent") ? sent : "no messages\n"; });
  expect(jpkMailKnown(x, "2026-11")).toBeNull(); // no folder yet
  mkdirSync(x.documents);
  writeFileSync(join(x.documents, XML), "x");
  utimesSync(join(x.documents, XML), new Date("2026-12-27T10:00:00Z"), new Date("2026-12-27T10:00:00Z"));
  const own = { id: "", day: "2026-12-27", file: { folder: "firma", file: XML }, own: true as const };
  expect(jpkMailKnown(x, "2026-11")).toEqual(own);
  expect(jpkMailKnown(x, "2026-10")).toBeNull();
  expect(await findJpkMail(x, ACCOUNTANT, "2026-11")).toBeNull();
  expect(asked[1]).toBe(`in:sent to:${ACCOUNTANT} subject:"JPK 1126" has:attachment`);
  sent = SENT;
  expect(await findJpkMail(x, ACCOUNTANT, "2026-11")).toEqual({ ...own, answered: "2026-12-04" });
});
