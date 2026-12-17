#!/usr/bin/env bun
// ksef-gate: sends ONE fake FA(3) invoice to the KSeF 2.0 TEST environment (docs/legal/ksef-test.md).
// Fake data only: a random made-up NIP for the seller, a made-up foreign buyer, a self-signed cert that only the
// TEST host accepts. The client refuses every host but the TEST one. Your real books never go there.
//   bun tools/ksef-gate/src/cli.ts send-fake    build, check with xmllint, log in, send, wait, close, fetch the UPO
//   bun tools/ksef-gate/src/cli.ts costs-fake   a fake supplier bills a fake buyer; the buyer lists and downloads
//                                               its cost invoices (docs/costs-ksef.md)
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { buildFa3 } from "@ksiegowosc/xml";
import { buildFakeCostFa3 } from "@ksiegowosc/xml/fa3-fake-cost";
import { type CostResult, fetchCosts, listCostInvoices } from "@ksiegowosc/xml/ksef-costs";
import { KSEF_TEST_API, KsefTestClient, login, sendOneInvoice } from "@ksiegowosc/xml/ksef-gate";
import { fakeNip, selfSignedCert } from "@ksiegowosc/xml/ksef-xades";
import { ensureFa3Xsd } from "@ksiegowosc/xml/xsd";

const OUT = join(homedir(), ".local/share/ksiegowosc/ksef-test");

/** Today in Warsaw, as YYYY-MM-DD. */
const today = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(now);
const stampOf = (now: Date) => now.toISOString().replace(/[:.]/g, "-");
type Which = (cmd: string) => string | null;

function fakeInvoice(nip: string, now: Date) {
  const day = today(now), [y, m] = day.split("-");
  const number = `TEST/${now.getTime().toString(36).toUpperCase()}/${m}/${y}`;
  const xml = buildFa3({
    generatedAt: now.toISOString().replace(/\.\d+Z$/, "Z"), systemInfo: "ksiegowosc-test",
    seller: { nip, name: "Jan Testowy (fikcyjny)", country: "PL", addressL1: "ul. Testowa 1, 00-001 Warszawa" },
    buyer: { name: "Test Buyer Inc. (fictitious)", country: "US", addressL1: "1 Test St, 10001 New York" },
    currency: "PLN", issueDate: day, number, saleDate: day,
    lines: [{ name: "Usługa testowa / test service", unit: "szt.", quantity: 1, unitNet: gr(10000), net: gr(10000), rate: "np I" }],
    reverseCharge: true, notes: [{ key: "Uwagi", value: "Faktura testowa, dane fikcyjne / test invoice, fake data" }],
    payment: { due: day, form: 6, account: "00000000000000000000000000", bankName: "Bank Testowy" },
  });
  return { xml, number };
}

function validate(xml: string, xsd: string, which: Which) {
  const xmllint = which("xmllint");
  if (!xmllint) throw new Error("xmllint is missing: install libxml2 to check the invoice before a send");
  const p = Bun.spawnSync([xmllint, "--noout", "--nonet", "--schema", xsd, "-"], { stdin: Buffer.from(xml) });
  if (p.exitCode !== 0) throw new Error(`the invoice fails the FA(3) schema:\n${p.stderr}`);
}

/** The MF seals each UPO (XML signature). xmlsec1 checks that no byte changed since; --insecure skips only the
 *  check of the cert chain up to a root, since we hold no root list here. */
function sealCheck(file: string, which: Which): string {
  const x = which("xmlsec1");
  if (!x) return "seal not checked (xmlsec1 is missing)";
  const p = Bun.spawnSync([x, "--verify", "--insecure", file]);
  if (p.exitCode !== 0) throw new Error(`the MF seal on ${file} does not verify:\n${p.stderr}`);
  return "MF seal verifies (content unchanged; cert chain not checked)";
}

function save(out: string, name: string, files: Record<string, string>) {
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(out, 0o700);
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body, { mode: 0o600 });
  return dir;
}

const errText = (e: unknown) => String(e instanceof Error ? e.stack ?? e.message : e);

/** What a test swaps out: the KSeF TEST client's fetch (the only way out), the KSeF steps, the clock, the paths. */
export interface Deps {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  ksef?: { sendOneInvoice?: typeof sendOneInvoice; login?: typeof login; listCostInvoices?: typeof listCostInvoices; fetchCosts?: typeof fetchCosts };
  log?: (m: string) => void;
  now?: Date;
  out?: string;
  xsd?: () => Promise<string>;
  which?: Which;
  sleep?: (ms: number) => Promise<void>;
  nip?: () => string;
}

export async function run(argv: string[], d: Deps = {}): Promise<number> {
  const log = d.log ?? console.log, now = d.now ?? new Date(), out = d.out ?? OUT, which = d.which ?? Bun.which;
  const nipOf = d.nip ?? fakeNip, k = { sendOneInvoice, login, listCostInvoices, fetchCosts, ...d.ksef };
  const [cmd] = argv;
  if (cmd === "send-fake") {
    log(`KSeF TEST environment only: ${KSEF_TEST_API}`);
    const nip = nipOf(), cert = selfSignedCert(nip);
    log(`fake seller NIP ${nip} (random), self-signed cert ${cert.certB64.length} chars`);
    const inv = fakeInvoice(nip, now);
    validate(inv.xml, await (d.xsd ?? ensureFa3Xsd)(), which);
    log(`fake invoice ${inv.number}: ${Buffer.byteLength(inv.xml)} B, valid against the FA(3) schema`);
    const stamp = stampOf(now);
    save(out, stamp, { "invoice.xml": inv.xml, "cert.pem": cert.certPem });
    try {
      const r = await k.sendOneInvoice(new KsefTestClient(d.fetch), nip, cert, inv.xml, inv.number, { log });
      const dir = save(out, stamp, {
        "upo.xml": r.upo, ...(r.sessionUpo ? { "session-upo.xml": r.sessionUpo } : {}),
        "result.json": JSON.stringify({ nip, number: inv.number, session: r.session, invoiceRef: r.invoiceRef,
          status: r.status, sessionStatus: r.sessionStatus, upo: r.upoFacts }, null, 2),
      });
      for (const f of ["upo.xml", ...(r.sessionUpo ? ["session-upo.xml"] : [])]) log(`${f}: ${sealCheck(join(dir, f), which)}`);
      const u = r.upoFacts;
      log(`UPO from "${u.receiver}": KSeF number ${u.ksefNumber}, invoice ${u.invoiceNumber}, NIP ${u.sellerNip}, hash matches ours`);
      log(`files in ${dir}`);
    } catch (e) {
      save(out, stamp, { "error.txt": errText(e) });
      throw e;
    }
    return 0;
  }
  if (cmd === "costs-fake") {
    log(`KSeF TEST environment only: ${KSEF_TEST_API}`);
    const seller = nipOf();
    let buyer = nipOf();
    while (buyer === seller) buyer = nipOf();
    const sCert = selfSignedCert(seller), bCert = selfSignedCert(buyer);
    log(`fake supplier NIP ${seller}, fake buyer (plays us) NIP ${buyer}, both random`);
    const day = today(now), [y, m] = day.split("-");
    const number = `FV/${now.getTime().toString(36).toUpperCase()}/${m}/${y}`;
    const xml = buildFakeCostFa3({ sellerNip: seller, buyerNip: buyer, number, day, net: gr(12345),
      generatedAt: now.toISOString().replace(/\.\d+Z$/, "Z") });
    validate(xml, await (d.xsd ?? ensureFa3Xsd)(), which);
    const stamp = `costs-${stampOf(now)}`;
    save(out, stamp, { "sent.xml": xml });
    const c = new KsefTestClient(d.fetch);
    try {
      const sent = await k.sendOneInvoice(c, seller, sCert, xml, number, { log });
      const ks = sent.upoFacts.ksefNumber;
      log(`supplier side done: ${number} has KSeF number ${ks}`);
      const token = await k.login(c, buyer, bCert, { log });
      const from = new Date(now.getTime() - 86400e3).toISOString(), to = new Date(now.getTime() + 3600e3).toISOString();
      let got: CostResult[] = [];
      for (let i = 0; i < 30 && !got.length; i++) {
        const list = await k.listCostInvoices(c, token, from, to);
        log(`buyer's cost list: ${list.length} invoice(s)`);
        const mine = list.filter((x) => x.ksefNumber === ks);
        if (mine.length) got = await k.fetchCosts(c, token, buyer, mine);
        else await (d.sleep ?? Bun.sleep)(5000);
      }
      const r = got[0];
      if (!r) throw new Error(`the invoice ${ks} never showed up in the buyer's list`);
      save(out, stamp, { "downloaded.xml": r.xml, "result.json": JSON.stringify({ seller, buyer, number, ksefNumber: ks, meta: r.meta,
        purchase: r.purchase, problem: r.problem }, null, 2) });
      if (r.problem) throw new Error(`downloaded, but not bookable: ${r.problem}`);
      const p = r.purchase!;
      if (r.xml !== xml) throw new Error("the downloaded XML differs from what the supplier sent");
      if (p.net !== gr(12345) || p.vat !== gr(2839) || p.ksef.number !== ks) throw new Error(`wrong purchase: ${JSON.stringify(p)}`);
      log(`buyer side OK: ${p.number} from NIP ${p.seller.taxId}, net ${p.net} gr, VAT ${p.vat} gr, received ${p.receivedOn}` +
        ` (KSeF day); same bytes as sent, SHA-256 matches KSeF's list`);
      log(`files in ${join(out, stamp)}`);
    } catch (e) {
      save(out, stamp, { "error.txt": errText(e) });
      throw e;
    }
    return 0;
  }
  log("usage: cli.ts send-fake | costs-fake   (KSeF TEST environment only, fake data only)");
  return 2;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
