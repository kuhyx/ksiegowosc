#!/usr/bin/env bun
// jpk-gate: sends a JPK to the MF TEST gate (docs/legal/jpk-bramka.md). Fake data only: a made-up firm,
// one made-up sale, and made-up AuthData. Your real books never go to the test gate.
//   bun tools/jpk-gate/src/cli.ts send-fake [YYYY-MM]   build, check with xmllint, pack, send, wait for the UPO
//   bun tools/jpk-gate/src/cli.ts status <reference>    ask the test gate for the state of a send
//   bun tools/jpk-gate/src/cli.ts upo-pdf <upo.xml> [out.pdf]   print a UPO as the MF's PDF (upo.pdf next to it)
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { renderPdf } from "../../invoice/src/pdf";
import { type Sale, gr, vatMonth } from "@ksiegowosc/domain";
import { buildJpkV7m } from "@ksiegowosc/xml/jpk";
import { TestGate, checkUpo, sendPacked, waitForStatus } from "@ksiegowosc/xml/jpk-gate";
import { type AuthData, formCodeOf, mfTestKeyPem, packJpk } from "@ksiegowosc/xml/jpk-pack";
import { ensureJpkXsd } from "@ksiegowosc/xml/xsd";
import { upoHtml } from "./upo-pdf";

const OUT = join(homedir(), ".local/share/ksiegowosc/jpk-test");

/** A made-up taxpayer. NIP 2222222222 passes the check digit. The test gate passes AuthData whose NIP ends
 *  in an even digit and fails it (419) on an odd one (MF note on the test gate; unitsoftware.com.pl). */
const FAKE = { nip: "2222222222", firstName: "Jan", lastName: "Testowy", birthDate: "1980-01-01", email: "jan.testowy@example.com" };
const FAKE_AUTH: AuthData = { nip: FAKE.nip, firstName: FAKE.firstName, lastName: FAKE.lastName, birthDate: FAKE.birthDate, income: gr(0) };

function prevMonth(now: Date): string {
  const d = new Date(now);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

function fakeJpk(period: string, now: Date): string {
  const last = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const sale: Sale = {
    number: `1/${period.slice(5, 7)}/${period.slice(0, 4)}`, issueDate: last, workEnd: last, kind: "np-28b", net: gr(100000),
    buyer: { name: "Example Client Ltd", country: "GB" }, ksef: { mode: "outside" },
  };
  return buildJpkV7m(
    { generatedAt: now.toISOString().slice(0, 19) + "Z", systemName: "ksiegowosc-test", purpose: 1, taxOffice: "0202" },
    FAKE, vatMonth(period, [sale], []),
  );
}

function validate(xml: string, xsd: string, which: (cmd: string) => string | null) {
  const xmllint = which("xmllint");
  if (!xmllint) throw new Error("xmllint is missing: install libxml2 to check the JPK before a send");
  const p = Bun.spawnSync([xmllint, "--noout", "--nonet", "--schema", xsd, "-"], { stdin: Buffer.from(xml) });
  if (p.exitCode !== 0) throw new Error(`the JPK fails its schema:\n${p.stderr}`);
}

function save(out: string, ref: string, files: Record<string, string>) {
  const dir = join(out, ref);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(out, 0o700);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, { mode: 0o600 });
  return dir;
}

/** What a test swaps out: the gate's fetch (the only way out), the clock, the paths, the poll pace. */
export interface Deps {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  log?: (m: string) => void;
  now?: Date;
  out?: string;
  xsd?: () => Promise<string>;
  which?: (cmd: string) => string | null;
  everyMs?: number;
  /** Prints HTML to a PDF (renderPdf: headless Chromium). */
  pdf?: (html: string, out: string) => void;
}

export async function run(argv: string[], d: Deps = {}): Promise<number> {
  const [cmd, arg] = argv;
  const gate = new TestGate(d.fetch);
  const log = d.log ?? console.log, now = d.now ?? new Date(), out = d.out ?? OUT;
  if (cmd === "send-fake") {
    const period = arg ?? prevMonth(now);
    if (!/^\d{4}-\d{2}$/.test(period)) throw new Error(`period must be YYYY-MM: ${period}`);
    const xml = fakeJpk(period, now);
    validate(xml, await (d.xsd ?? ensureJpkXsd)(), d.which ?? Bun.which);
    log(`fake JPK_V7M(3) for ${period}: ${Buffer.byteLength(xml)} B, valid against the MF schema`);
    const fileName = `JPK_V7M_${period}.xml`;
    const packed = packJpk({ xml, fileName, ...formCodeOf(xml), gateKeyPem: mfTestKeyPem(), auth: FAKE_AUTH });
    const ref = await sendPacked(gate, packed, log);
    let dir = save(out, ref, { [fileName]: xml, "initupload.xml": packed.initUpload });
    const s = await waitForStatus(gate, ref, { log, everyMs: d.everyMs });
    dir = save(out, ref, { "status.json": JSON.stringify(s, null, 2), ...(s.Upo ? { "upo.xml": s.Upo } : {}) });
    if (s.Code === 200 && s.Upo) {
      const u = checkUpo(s.Upo, ref, packed.sha256);
      log(`UPO: accepted ${u.received}, form ${u.form}, NIP ${u.nip}, hash matches ours`);
    }
    log(`${s.Code === 200 ? "UPO received" : `ended with code ${s.Code}`}; files in ${dir}`);
    return s.Code === 200 ? 0 : 1;
  }
  if (cmd === "upo-pdf" && arg) {
    const to = argv[2] ?? join(dirname(arg), "upo.pdf");
    (d.pdf ?? renderPdf)(upoHtml(readFileSync(arg, "utf8")), to);
    log(`UPO printed to ${to}`);
    return 0;
  }
  if (cmd === "status" && arg) {
    const s = await gate.status(arg);
    log(JSON.stringify({ ...s, Upo: s.Upo ? `${s.Upo.length} chars` : undefined }, null, 2));
    if (s.Upo) log(`saved to ${save(out, arg, { "status.json": JSON.stringify(s, null, 2), "upo.xml": s.Upo })}`);
    return 0;
  }
  log("usage: cli.ts send-fake [YYYY-MM] | status <reference> | upo-pdf <upo.xml> [out.pdf]   (MF TEST gate only, fake data only)");
  return 2;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
