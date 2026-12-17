// jpk-gate send-fake and status against a fake MF test gate: the gate client gets a fake fetch, files go to a temp dir.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_GATE } from "@ksiegowosc/xml/jpk-gate";
import { JPK_NS } from "@ksiegowosc/xml/jpk";
import { run } from "./cli";

const REF = "d4fd41850323d2f6000000b013016327";
const BLOB = "https://taxdocumentstorage02tst.blob.core.windows.net/ref/blob?sv=2015&sig=x";

/** The test gate: hands out one upload slot, takes the part, then answers each status with `code`. */
function fakeGate(code: number, upo = true) {
  const seen: string[] = [];
  let sha = "", fileName = "";
  const f = async (url: string, init?: RequestInit) => {
    seen.push(url);
    expect(url.startsWith(TEST_GATE) || url.startsWith(BLOB)).toBe(true);
    if (url.endsWith("InitUploadSigned")) {
      const body = String(init!.body);
      sha = /<HashValue algorithm="SHA-256" encoding="Base64">([^<]+)</.exec(body)![1]!;
      fileName = /<FileName>([^<]+\.aes)<\/FileName>/.exec(body)![1]!;
      return Response.json({ ReferenceNumber: ` ${REF}`, TimeoutInSec: 900,
        RequestToUploadFileList: [{ BlobName: "b1", FileName: fileName, Url: BLOB, Method: "PUT", HeaderList: [] }] });
    }
    if (init?.method === "PUT") return new Response(null, { status: 201 });
    if (url.endsWith("FinishUpload")) return new Response(null, { status: 200 });
    return Response.json({ Code: code, Description: "d", ...(upo ? { Upo: `<Potwierdzenie><NumerReferencyjny>${REF}</NumerReferencyjny>` +
      `<SkrotDokumentu>${sha}</SkrotDokumentu><DataWplyniecia>2026-12-09</DataWplyniecia><NIP1>2222222222</NIP1>` +
      `<KodFormularza>JPK_V7M (3)</KodFormularza><Przyjeto>true</Przyjeto></Potwierdzenie>` } : {}) });
  };
  return { f, seen };
}

const xsd = (dir: string, root: string) => {
  const f = join(dir, `${root}.xsd`);
  writeFileSync(f, `<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${JPK_NS}" ` +
    `elementFormDefault="qualified"><xs:element name="${root}"><xs:complexType><xs:sequence><xs:any minOccurs="0" ` +
    `maxOccurs="unbounded" processContents="skip"/></xs:sequence><xs:anyAttribute processContents="skip"/></xs:complexType>` +
    `</xs:element></xs:schema>`);
  return f;
};

async function inTemp(fn: (dir: string, logs: string[]) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "jpk-gate-cli-"));
  try { await fn(dir, []); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("usage on no or an unknown command", async () => {
  const logs: string[] = [];
  expect(await run([], { log: (m) => logs.push(m) })).toBe(2);
  expect(await run(["status"], { log: (m) => logs.push(m) })).toBe(2);
  expect(logs[0]).toContain("usage");
});

test.skipIf(!Bun.which("xmllint"))("send-fake: last month by default, sends, checks the UPO, keeps the files", () => inTemp(async (dir, logs) => {
  const g = fakeGate(200);
  const d = { fetch: g.f, log: (m: string) => logs.push(m), now: new Date("2026-12-09T10:00:00Z"), out: join(dir, "out"), xsd: async () => xsd(dir, "JPK") };
  expect(await run(["send-fake"], d)).toBe(0);
  expect(logs.join("\n")).toContain("fake JPK_V7M(3) for 2026-11");
  expect(logs.join("\n")).toContain("hash matches ours");
  for (const f of ["JPK_V7M_2026-11.xml", "initupload.xml", "status.json", "upo.xml"]) expect(existsSync(join(dir, "out", REF, f))).toBe(true);
  expect(g.seen.length).toBe(4);
}));

test.skipIf(!Bun.which("xmllint"))("send-fake: a fault code ends with 1; bad period, schema or no xmllint stop before a send", () => inTemp(async (dir, logs) => {
  const g = fakeGate(419, false);
  const d = { fetch: g.f, log: (m: string) => logs.push(m), out: join(dir, "out"), xsd: async () => xsd(dir, "JPK") };
  expect(await run(["send-fake", "2026-10"], d)).toBe(1);
  expect(logs.at(-1)).toContain("ended with code 419");
  expect(existsSync(join(dir, "out", REF, "upo.xml"))).toBe(false);
  const n = g.seen.length;
  await expect(run(["send-fake", "2026-1"], d)).rejects.toThrow(/YYYY-MM/);
  await expect(run(["send-fake", "2026-10"], { ...d, xsd: async () => xsd(dir, "Other") })).rejects.toThrow(/fails its schema/);
  await expect(run(["send-fake", "2026-10"], { ...d, which: () => null })).rejects.toThrow(/xmllint is missing/);
  expect(g.seen.length).toBe(n);
}));

test("status: prints the answer, saves a UPO when there is one", () => inTemp(async (dir, logs) => {
  const d = { log: (m: string) => logs.push(m), out: join(dir, "out") };
  expect(await run(["status", REF], { ...d, fetch: fakeGate(200).f })).toBe(0);
  expect(logs[0]).toMatch(/"Upo": "\d+ chars"/);
  expect(readFileSync(join(dir, "out", REF, "upo.xml"), "utf8")).toContain("<Przyjeto>true</Przyjeto>");
  logs.length = 0;
  expect(await run(["status", REF], { ...d, fetch: fakeGate(120, false).f })).toBe(0);
  expect(logs).toHaveLength(1);
}));

test("upo-pdf: prints next to the XML, or to the path given", () => inTemp(async (dir, logs) => {
  writeFileSync(join(dir, "upo.xml"), "<NumerReferencyjny>abc</NumerReferencyjny>");
  const printed: [string, string][] = [];
  const d = { log: (m: string) => logs.push(m), pdf: (h: string, o: string) => printed.push([h, o]) };
  expect(await run(["upo-pdf", join(dir, "upo.xml")], d)).toBe(0);
  expect(await run(["upo-pdf", join(dir, "upo.xml"), join(dir, "x.pdf")], d)).toBe(0);
  expect(printed.map((p) => p[1])).toEqual([join(dir, "upo.pdf"), join(dir, "x.pdf")]);
  expect(printed[0]![0]).toContain("abc");
  expect(logs.at(-1)).toBe(`UPO printed to ${join(dir, "x.pdf")}`);
}));
