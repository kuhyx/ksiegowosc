#!/usr/bin/env bun
// invoice: issue our own invoices (docs/invoices.md). Before the cutover only on the KSeF TEST host, with fake data:
//   bun tools/invoice/src/cli.ts issue-test [net zł]   next number after the provider's, FA(3), KSeF TEST, UPO, PDF with QR
//   (net: by default the month's rate in contract.json, else 10,000 zł)
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gr, nextInvoiceNumber, numberingProblems } from "@ksiegowosc/domain";
import { latestSnapshot, readJson, SNAPSHOTS } from "@ksiegowosc/provider-export/snapshot";
import { CONTRACT, rateFor, readContract } from "@ksiegowosc/provider-export/contract";
import { buildFa3, type Fa3Invoice } from "@ksiegowosc/xml";
import { KsefTestClient, sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { invoiceQrLink, qrLabel } from "@ksiegowosc/xml/ksef-qr";
import { fakeNip, selfSignedCert } from "@ksiegowosc/xml/ksef-xades";
import { ensureFa3Xsd } from "@ksiegowosc/xml/xsd";
import { invoiceHtml, qrSvg, renderPdf } from "./pdf";

const OUT = join(homedir(), ".local/share/ksiegowosc/invoice-test");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** What a test swaps out: the KSeF TEST client's fetch (the only way out), the send, the clock, the paths. */
export interface Deps {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  send?: typeof sendInvoices;
  log?: (m: string) => void;
  now?: Date;
  out?: string;
  snapshots?: string;
  contract?: string;
  xsd?: () => Promise<string>;
  render?: typeof renderPdf;
}

export async function run(argv: string[], d: Deps = {}): Promise<number> {
  const log = d.log ?? console.log, now = d.now ?? new Date(), OUTDIR = d.out ?? OUT;
  const [cmd, arg] = argv;
  if (cmd !== "issue-test") {
    log("usage: cli.ts issue-test [net zł]   (KSeF TEST host only, fake seller and buyer)");
    return 2;
  }
  const dir = latestSnapshot(d.snapshots ?? SNAPSHOTS);
  const used: string[] = dir ? readJson(dir, "invoices.json").map((i) => i.number) : [];
  const problems = numberingProblems(used);
  if (problems.length) throw new Error(`fix the numbering first: ${problems.join("; ")}`);
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(now);
  const number = nextInvoiceNumber(used, day), contract = readContract(d.contract ?? CONTRACT);
  const net = arg ? gr(Math.round(Number(arg) * 100)) : (contract && rateFor(contract, day.slice(0, 7))?.net) || gr(1_000_000);
  log(`next number after the provider's ${used.length} invoices: ${number}`);
  const nip = fakeNip();
  const inv: Fa3Invoice = {
    generatedAt: now.toISOString().replace(/\.\d+Z$/, "Z"), systemInfo: "ksiegowosc-test",
    seller: { nip, name: "Jan Testowy (fikcyjny)", country: "PL", addressL1: "ul. Testowa 1, 00-001 Warszawa" },
    buyer: { name: "Test Buyer Inc. (fictitious)", country: "US", addressL1: "1 Test St, 10001 New York" },
    currency: "PLN", issueDate: day, number, saleDate: day,
    lines: [{ name: "Usługi programistyczne (test)", unit: "szt.", quantity: 1, unitNet: net, net, rate: "np I" }],
    reverseCharge: true, notes: [{ key: "Uwagi", value: "Faktura testowa, dane fikcyjne" }],
    payment: { due: addDays(day, 14), form: 6, account: "0".repeat(26), bankName: "Bank Testowy" },
  };
  const xml = buildFa3(inv);
  const p = Bun.spawnSync(["xmllint", "--noout", "--nonet", "--schema", await (d.xsd ?? ensureFa3Xsd)(), "-"], { stdin: Buffer.from(xml) });
  if (p.exitCode !== 0) throw new Error(`the invoice fails the FA(3) schema:\n${p.stderr}`);
  const out = join(OUTDIR, `${day}-${number.replace(/\//g, "_")}-${now.getTime().toString(36)}`);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  chmodSync(OUTDIR, 0o700);
  writeFileSync(join(out, "invoice.xml"), xml, { mode: 0o600 });
  const r = await (d.send ?? sendInvoices)(new KsefTestClient(d.fetch), nip, selfSignedCert(nip), [{ xml, number }], { log });
  const ksef = r.invoices[0]!.upoFacts.ksefNumber;
  writeFileSync(join(out, "upo.xml"), r.invoices[0]!.upo, { mode: 0o600 });
  // The QR hashes the very bytes KSeF got, so a scan finds this invoice.
  const link = invoiceQrLink(nip, day, xml);
  (d.render ?? renderPdf)(invoiceHtml(inv, { link, label: qrLabel(ksef), svg: qrSvg(link) }), join(out, "invoice.pdf"));
  log(`KSeF number ${ksef}\nQR ${link}\nPDF ${join(out, "invoice.pdf")}`);
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
