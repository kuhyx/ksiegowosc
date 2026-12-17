// invoice issue-test against a fake KSeF send: no network (the client's fetch throws), all files in a temp dir.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NS } from "@ksiegowosc/xml";
import type { sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { run } from "./cli";

const noNet = async (): Promise<Response> => { throw new Error("no network in tests"); };
const xsd = (dir: string, root: string) => {
  const f = join(dir, `${root}.xsd`);
  writeFileSync(f, `<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${NS}" ` +
    `elementFormDefault="qualified"><xs:element name="${root}"><xs:complexType><xs:sequence><xs:any minOccurs="0" ` +
    `maxOccurs="unbounded" processContents="skip"/></xs:sequence><xs:anyAttribute processContents="skip"/></xs:complexType>` +
    `</xs:element></xs:schema>`);
  return f;
};

function world() {
  const dir = mkdtempSync(join(tmpdir(), "invoice-cli-"));
  const snap = join(dir, "snapshots", "2026-12-08T10-00-00");
  mkdirSync(snap, { recursive: true });
  writeFileSync(join(snap, "invoices.json"), JSON.stringify([{ number: "1/11/2026" }, { number: "1/12/2026" }]));
  const sent: { xml: string; number: string }[] = [], logs: string[] = [], pdfs: { html: string; out: string }[] = [];
  const send = (async (_c, _nip, _cert, invs) => {
    sent.push(...invs);
    return { invoices: [{ upo: "<UPO/>", upoFacts: { ksefNumber: "2222222222-20261209-0123456789AB-CD" } }] };
  }) as typeof sendInvoices;
  const deps = { fetch: noNet, send, log: (m: string) => logs.push(m), now: new Date("2026-12-09T10:00:00Z"), out: join(dir, "out"),
    snapshots: join(dir, "snapshots"), contract: join(dir, "contract.json"), xsd: async () => xsd(dir, "Faktura"),
    render: (html: string, out: string) => { pdfs.push({ html, out }); } };
  return { dir, deps, sent, logs, pdfs };
}

test("usage without issue-test", async () => {
  const logs: string[] = [];
  expect(await run([], { log: (m) => logs.push(m) })).toBe(2);
  expect(logs[0]).toContain("usage");
});

test.skipIf(!Bun.which("qrencode") || !Bun.which("xmllint"))("issue-test: next number, the contract's rate, the UPO and a PDF with the KSeF number", async () => {
  const w = world();
  try {
    writeFileSync(join(w.dir, "contract.json"), JSON.stringify({ client: "X", rates: [{ from: "2026-06", net: "10 000,00", source: "s" }] }));
    expect(await run(["issue-test"], w.deps)).toBe(0);
    expect(w.sent[0]!.number).toBe("2/12/2026");
    expect(w.sent[0]!.xml).toContain("<tns:P_15>10000<");
    expect(w.logs.join("\n")).toContain("KSeF number 2222222222-20261209-0123456789AB-CD");
    expect(w.pdfs[0]!.html).toContain("Notes: Faktura testowa");
    const out = w.pdfs[0]!.out.replace(/\/invoice\.pdf$/, "");
    expect(readFileSync(join(out, "upo.xml"), "utf8")).toBe("<UPO/>");
    expect(existsSync(join(out, "invoice.xml"))).toBe(true);
    // A net on the command line wins; with no contract and no snapshot: 10,000 zł and number 1.
    expect(await run(["issue-test", "123.45"], w.deps)).toBe(0);
    expect(w.sent[1]!.xml).toContain("<tns:P_15>123.45<");
    rmSync(join(w.dir, "contract.json"));
    rmSync(join(w.dir, "snapshots"), { recursive: true });
    expect(await run(["issue-test"], w.deps)).toBe(0);
    expect(w.sent[2]!.number).toBe("1/12/2026");
    expect(w.sent[2]!.xml).toContain("<tns:P_15>10000<");
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
}, 30000);

test.skipIf(!Bun.which("xmllint"))("stops on a numbering gap or an invoice that fails the schema, before any send", async () => {
  const w = world();
  try {
    await expect(run(["issue-test"], { ...w.deps, xsd: async () => xsd(w.dir, "Other") })).rejects.toThrow(/FA\(3\) schema/);
    writeFileSync(join(w.deps.snapshots, "2026-12-08T10-00-00", "invoices.json"), JSON.stringify([{ number: "1/12/2026" }, { number: "3/12/2026" }]));
    await expect(run(["issue-test"], w.deps)).rejects.toThrow(/numbering/);
    expect(w.sent).toEqual([]);
  } finally {
    rmSync(w.dir, { recursive: true, force: true });
  }
});
