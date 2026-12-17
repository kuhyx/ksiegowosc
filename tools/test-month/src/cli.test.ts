// test-month run on a made-up snapshot: KSeF send faked, the MF test gate faked at its fetch, the provider faked at its fetch.
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NS } from "@ksiegowosc/xml";
import { JPK_NS } from "@ksiegowosc/xml/jpk";
import type { sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { type Deps, run } from "./cli";
import { COMPANY, snapshotIn } from "./test-fixture";

const REF = "d4fd41850323d2f6000000b013016327";
const BLOB = "https://taxdocumentstorage02tst.blob.core.windows.net/ref/blob?sv=2015&sig=x";
const noNet = async (): Promise<Response> => { throw new Error("no network in tests"); };

/** The MF test gate: one upload slot, then status 200 with a UPO for what it got. */
async function gate(url: string, init?: RequestInit): Promise<Response> {
  if (url.endsWith("InitUploadSigned")) {
    const body = String(init!.body);
    (gate as { sha?: string }).sha = /<HashValue algorithm="SHA-256" encoding="Base64">([^<]+)</.exec(body)![1]!;
    return Response.json({ ReferenceNumber: REF, TimeoutInSec: 900, RequestToUploadFileList: [{ BlobName: "b1",
      FileName: /<FileName>([^<]+\.aes)</.exec(body)![1]!, Url: BLOB, Method: "PUT", HeaderList: [] }] });
  }
  if (init?.method === "PUT") return new Response(null, { status: 201 });
  if (url.endsWith("FinishUpload")) return new Response(null, { status: 200 });
  return Response.json({ Code: 200, Description: "d", Upo: `<P><NumerReferencyjny>${REF}</NumerReferencyjny><SkrotDokumentu>` +
    `${(gate as { sha?: string }).sha}</SkrotDokumentu><KodFormularza>JPK_V7M (3)</KodFormularza><Przyjeto>true</Przyjeto></P>` });
}

const xsd = (dir: string, ns: string, root: string) => async () => {
  const f = join(dir, `${root}.xsd`);
  writeFileSync(f, `<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${ns}" ` +
    `elementFormDefault="qualified"><xs:element name="${root}"><xs:complexType><xs:sequence><xs:any minOccurs="0" ` +
    `maxOccurs="unbounded" processContents="skip"/></xs:sequence><xs:anyAttribute processContents="skip"/></xs:complexType>` +
    `</xs:element></xs:schema>`);
  return f;
};

function world(sealTool: string | null = Bun.which("true")) {
  const { root, dir } = snapshotIn(), logs: string[] = [], sent: string[] = [];
  const send = (async (_c, _nip, _cert, invs) => {
    sent.push(...invs.map((x) => x.xml));
    return { session: "S", sessionUpo: "<SUPO/>", invoices: invs.map((x, i) => ({ number: x.number, upo: "<UPO/>", upoFacts: { ksefNumber: `K${i}` } })) };
  }) as typeof sendInvoices;
  const d: Deps = { fetch: gate, providerFetch: noNet, sendInvoices: send, log: (m) => logs.push(m), now: new Date("2026-12-09T10:00:00Z"),
    which: (c) => (c === "xmlsec1" ? sealTool : Bun.which(c)), out: join(root, "out"), keyFile: join(root, "api_key"),
    snapshots: join(root, "snapshots"), settings: join(root, "config", "tax.json"), company: join(root, "config", "company.json"),
    fa3Xsd: xsd(root, NS, "Faktura"), jpkXsd: xsd(root, JPK_NS, "JPK") };
  const report = () => {
    const p = join(root, "out", "2026-11", readdirSync(join(root, "out", "2026-11"))[0]!);
    return JSON.parse(readFileSync(join(p, "report.json"), "utf8")) as { ok: boolean; checks: { what: string; ok: boolean; theirs: string }[] };
  };
  return { root, dir, d, logs, sent, report, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("usage, a bad month, a month not ended, no snapshot, a snapshot from before the month ended", async () => {
  const w = world();
  try {
    expect(await run([], w.d)).toBe(2);
    expect(w.logs[0]).toContain("usage");
    await expect(run(["run", "2026-1"], w.d)).rejects.toThrow(/YYYY-MM/);
    await expect(run(["run", "2026-12"], w.d)).rejects.toThrow(/not ended/);
    await expect(run(["run", "2026-12", "--no-export"], { ...w.d, now: new Date("2027-01-10T10:00:00Z") })).rejects.toThrow(/taken before/);
    rmSync(join(w.root, "snapshots"), { recursive: true });
    await expect(run(["run", "--no-export"], w.d)).rejects.toThrow(/no snapshot/);
  } finally {
    w.done();
  }
});

test.skipIf(!Bun.which("xmllint") || !Bun.which("true"))("a month through both fake test servers, with fake data only", async () => {
  const w = world();
  try {
    writeFileSync(w.d.company!, JSON.stringify(COMPANY));
    await run(["run", "--no-export"], w.d);
    const r = w.report();
    const by = (what: string) => r.checks.find((c) => c.what.startsWith(what))!;
    expect(by("KSeF TEST UPO 1/11/2026")).toMatchObject({ ok: true, theirs: "MF seal verifies" });
    expect(by("MF TEST gate JPK 2026-11")).toMatchObject({ ok: true, theirs: "UPO, hash matches, form JPK_V7M (3)" });
    expect(by("fake JPK 2026-11 sums like the real one").ok).toBe(true);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]).not.toContain("Test Buyer Inc.");
    expect(w.logs.at(-1)).toMatch(/(ALL OK|SOME CHECKS FAIL) for 2026-11/);
  } finally {
    w.done();
  }
});

test.skipIf(!Bun.which("xmllint") || !Bun.which("false"))("a seal that fails, no xmlsec1, a missing invoice, a real value in a file: each a failed check", async () => {
  for (const [tool, want] of [[Bun.which("false"), "MF seal FAILS"], [null, "seal not checked (no xmlsec1)"]] as const) {
    const w = world(tool);
    try {
      expect(await run(["run", "2026-11", "--no-export"], w.d)).toBe(1);
      expect(w.report().checks.find((c) => c.what.startsWith("KSeF TEST UPO"))!.theirs).toBe(want);
    } finally {
      w.done();
    }
  }
  const w = world();
  try {
    writeFileSync(join(w.dir, "invoices-full.json"), "[]");
    // Our own name in company.json is what the fake JPK calls its first buyer: the guard must refuse the JPK.
    writeFileSync(w.d.company!, JSON.stringify({ ...COMPANY, name: "Kontrahent 1 (fikcyjny)" }));
    expect(await run(["run", "2026-11", "--no-export"], w.d)).toBe(1);
    const cs = w.report().checks;
    expect(cs.find((c) => c.what === "KSeF TEST 2026-11")!.theirs).toContain("is not in invoices-full.json");
    expect(cs.find((c) => c.what === "MF TEST gate JPK 2026-11")!.theirs).toContain("refused to send the JPK");
    expect(w.sent).toEqual([]);
  } finally {
    w.done();
  }
});

test.skipIf(!Bun.which("xmllint"))("without --no-export: a fresh read-only snapshot from (fake) the provider first", async () => {
  const w = world();
  try {
    writeFileSync(w.d.keyFile!, "made-up-key\n");
    const gets: string[] = [];
    const providerFetch = async (url: string, init: RequestInit) => {
      expect(init.method).toBe("GET");
      gets.push(url);
      return Response.json(url.includes("/account/") ? {} : { entities: [], metainfo: { total_count: 0 } });
    };
    expect(await run(["run"], { ...w.d, providerFetch, fetch: noNet })).toBe(1);
    expect(existsSync(join(w.root, "snapshots", "2026-12-09T10-00-00", "books.json"))).toBe(true);
    expect(gets.length).toBeGreaterThan(5);
    const cs = w.report().checks;
    expect(cs.find((c) => c.what === "KSeF TEST 2026-11")).toMatchObject({ ok: true, theirs: "-" });
    expect(cs.find((c) => c.what === "MF TEST gate JPK 2026-11")!.theirs).toContain("no network");
  } finally {
    w.done();
  }
});
