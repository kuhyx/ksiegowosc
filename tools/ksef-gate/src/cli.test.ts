// ksef-gate send-fake and costs-fake with the KSeF steps faked: the client's fetch throws, files go to a temp dir.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NS } from "@ksiegowosc/xml";
import type { CostResult } from "@ksiegowosc/xml/ksef-costs";
import type { SendResult } from "@ksiegowosc/xml/ksef-gate";
import { fakeNip } from "@ksiegowosc/xml/ksef-xades";
import { type Deps, run } from "./cli";

const noNet = async (): Promise<Response> => { throw new Error("no network in tests"); };
const xsd = (dir: string, root: string) => {
  const f = join(dir, `${root}.xsd`);
  writeFileSync(f, `<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${NS}" ` +
    `elementFormDefault="qualified"><xs:element name="${root}"><xs:complexType><xs:sequence><xs:any minOccurs="0" ` +
    `maxOccurs="unbounded" processContents="skip"/></xs:sequence><xs:anyAttribute processContents="skip"/></xs:complexType>` +
    `</xs:element></xs:schema>`);
  return f;
};
const KS = "2222222222-20261209-0123456789AB-CD";
const tool = (name: string) => Bun.which(name)!;

/** A temp world; `sent` collects what would have gone to KSeF. */
async function inTemp(fn: (dir: string, d: Deps, sent: string[], logs: string[]) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "ksef-gate-cli-")), sent: string[] = [], logs: string[] = [];
  const sendOneInvoice = async (_c: unknown, _nip: string, _cert: unknown, xml: string, number: string) => {
    sent.push(xml);
    return { upo: "<UPO/>", sessionUpo: sent.length === 1 ? "<SUPO/>" : undefined, session: "S", invoiceRef: "R", status: {}, sessionStatus: {},
      upoFacts: { receiver: "MF TE", ksefNumber: KS, invoiceNumber: number, sellerNip: "x" } } as unknown as SendResult;
  };
  const d: Deps = { fetch: noNet, log: (m) => logs.push(m), now: new Date("2026-12-09T10:00:00Z"), out: join(dir, "out"),
    xsd: async () => xsd(dir, "Faktura"), ksef: { sendOneInvoice }, which: (c) => (c === "xmlsec1" ? tool("true") : Bun.which(c)) };
  try { await fn(dir, d, sent, logs); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("usage on an unknown command", async () => {
  const logs: string[] = [];
  expect(await run(["nope"], { log: (m) => logs.push(m) })).toBe(2);
  expect(logs[0]).toContain("usage");
});

test.skipIf(!Bun.which("xmllint"))("send-fake: a valid fake invoice, the UPOs saved and their seals checked", () => inTemp(async (dir, d, sent, logs) => {
  expect(await run(["send-fake"], d)).toBe(0);
  expect(sent[0]).toContain("<tns:P_2>TEST/");
  expect(logs.join("\n")).toContain("session-upo.xml: MF seal verifies");
  const out = join(dir, "out", readdirSync(join(dir, "out"))[0]!);
  expect(readdirSync(out).sort()).toEqual(["cert.pem", "invoice.xml", "result.json", "session-upo.xml", "upo.xml"]);
  expect(JSON.parse(readFileSync(join(out, "result.json"), "utf8")).upo.ksefNumber).toBe(KS);
  // No session UPO, no xmlsec1: said so. A seal that fails, or a refused send, stops with error.txt kept.
  rmSync(join(dir, "out"), { recursive: true });
  expect(await run(["send-fake"], { ...d, which: (c) => (c === "xmlsec1" ? null : Bun.which(c)) })).toBe(0);
  expect(logs.join("\n")).toContain("upo.xml: seal not checked");
  rmSync(join(dir, "out"), { recursive: true });
  await expect(run(["send-fake"], { ...d, which: (c) => (c === "xmlsec1" ? tool("false") : Bun.which(c)) })).rejects.toThrow(/does not verify/);
  expect(existsSync(join(dir, "out", readdirSync(join(dir, "out"))[0]!, "error.txt"))).toBe(true);
  await expect(run(["send-fake"], { ...d, ksef: { sendOneInvoice: async () => { throw "refused"; } } })).rejects.toBe("refused");
  await expect(run(["send-fake"], { ...d, xsd: async () => xsd(dir, "Other") })).rejects.toThrow(/FA\(3\) schema/);
  await expect(run(["send-fake"], { ...d, which: () => null })).rejects.toThrow(/xmllint is missing/);
}), 30000);

test.skipIf(!Bun.which("xmllint"))("costs-fake: the buyer finds, downloads and books the supplier's invoice", () => inTemp(async (dir, d, sent, logs) => {
  const a = fakeNip(), b = a === "2222222222" ? "1111111111" : "2222222222";
  const nips = () => { const q = [a, a, b]; return () => q.shift()!; };
  const lists: number[] = [];
  const good = (xml: string): CostResult => ({ meta: {} as CostResult["meta"], xml, purchase: { number: "FV", net: 12345, vat: 2839,
    ksef: { mode: "ksef", number: KS, assignedOn: "2026-12-09" }, seller: { name: "S", country: "PL", taxId: a }, receivedOn: "2026-12-09" } as CostResult["purchase"] });
  const ksef = (got: (xml: string) => CostResult, emptyLists = 1) => ({ ...d.ksef,
    login: async () => "token",
    listCostInvoices: async () => (lists.push(1), lists.length <= emptyLists ? [] : [{ ksefNumber: "other" }, { ksefNumber: KS }] as CostResult["meta"][]),
    fetchCosts: async (_c: unknown, _t: string, buyer: string, metas: CostResult["meta"][]) => {
      expect(buyer).toBe(b);
      expect(metas).toHaveLength(1);
      return [got(sent.at(-1)!)];
    } });
  const sleeps: number[] = [];
  const dd = { ...d, nip: nips(), sleep: async (ms: number) => { sleeps.push(ms); }, ksef: ksef(good) };
  expect(await run(["costs-fake"], dd)).toBe(0);
  expect(sleeps).toEqual([5000]);
  expect(logs.join("\n")).toContain(`fake supplier NIP ${a}, fake buyer (plays us) NIP ${b}`);
  expect(logs.join("\n")).toContain("buyer side OK: FV");
  const out = join(dir, "out", readdirSync(join(dir, "out"))[0]!);
  expect(readdirSync(out).sort()).toEqual(["downloaded.xml", "result.json", "sent.xml"]);

  const bad = async (got: (xml: string) => CostResult, re: RegExp, empty = 1) => {
    lists.length = 0;
    await expect(run(["costs-fake"], { ...dd, nip: nips(), ksef: ksef(got, empty) })).rejects.toThrow(re);
  };
  await bad((x) => ({ ...good(x), problem: "no NIP" }), /not bookable: no NIP/);
  await bad((x) => good(x + " "), /XML differs/);
  await bad((x) => ({ ...good(x), purchase: { ...good(x).purchase!, vat: 1 } as CostResult["purchase"] }), /wrong purchase/);
  await bad(good, /never showed up/, 99);
  expect(readFileSync(join(out, "error.txt"), "utf8")).toContain("never showed up");
}), 30000);
