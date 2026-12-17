#!/usr/bin/env bun
// test-month: one month on the TEST servers, with fake data of the real shape (docs/test-month.md).
//   bun tools/test-month/src/cli.ts run [YYYY-MM] [--no-export]
// 1. takes a fresh provider snapshot (read-only), unless --no-export;
// 2. checks our JPK VAT, PIT-5, ZUS and KPiR sums for the month against the provider's;
// 3. sends the month's invoices, with fake names and ids, to the KSeF TEST host in one session, and checks each UPO;
// 4. builds the month's JPK from the same fake books, checks it sums like the real one, and sends it to the
//    MF TEST gate, then checks the UPO.
// Your real data never leaves the PC: the clients only talk to the TEST hosts (ksef-gate.ts, jpk-gate.ts).
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Period, addMonths, gr } from "@ksiegowosc/domain";
import { type FetchFn, ProviderClient } from "@ksiegowosc/provider-export/client";
import { exportAll } from "@ksiegowosc/provider-export/export";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { latestSnapshot, loadBooks, loadSettings, readJson, SETTINGS, SNAPSHOTS } from "@ksiegowosc/provider-export/snapshot";
import { buildFa3 } from "@ksiegowosc/xml";
import { buildJpkV7m } from "@ksiegowosc/xml/jpk";
import { TestGate, checkUpo, sendPacked, waitForStatus } from "@ksiegowosc/xml/jpk-gate";
import { formCodeOf, mfTestKeyPem, packJpk } from "@ksiegowosc/xml/jpk-pack";
import { KSEF_TEST_API, KsefTestClient, sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { selfSignedCert } from "@ksiegowosc/xml/ksef-xades";
import { ensureFa3Xsd, ensureJpkXsd } from "@ksiegowosc/xml/xsd";
import { FAKE_SELLER, Faker, leakCount, realValues } from "./fake";
import { type Check, formatChecks, providerChecks, sameShape, salesOf, vatOf } from "./month";

const OUT = join(homedir(), ".local/share/ksiegowosc/test-month");
const KEY_FILE = join(homedir(), ".config/ksiegowosc/provider-api-key");
const COMPANY_FILE = join(homedir(), ".config/ksiegowosc/company.json");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Which = (cmd: string) => string | null;

function validate(what: string, xml: string, xsd: string, which: Which) {
  const xmllint = which("xmllint");
  if (!xmllint) throw new Error("xmllint is missing: install libxml2");
  const p = Bun.spawnSync([xmllint, "--noout", "--nonet", "--schema", xsd, "-"], { stdin: Buffer.from(xml) });
  if (p.exitCode !== 0) throw new Error(`${what} fails its schema:\n${p.stderr}`);
}

/** The MF seal on a KSeF UPO; --insecure skips only the cert chain (we hold no root list). */
function sealOk(file: string, which: Which): boolean | undefined {
  const x = which("xmlsec1");
  return x ? Bun.spawnSync([x, "--verify", "--insecure", file]).exitCode === 0 : undefined;
}

/** What a test swaps out: the TEST hosts' fetch and the provider's (the only ways out), the KSeF send, the clock, the paths. */
export interface Deps {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  providerFetch?: FetchFn;
  sendInvoices?: typeof sendInvoices;
  log?: (m: string) => void;
  now?: Date;
  which?: Which;
  everyMs?: number;
  out?: string; keyFile?: string; snapshots?: string; settings?: string; company?: string;
  fa3Xsd?: () => Promise<string>; jpkXsd?: () => Promise<string>;
}

export async function run(argv: string[], d: Deps = {}): Promise<number> {
  const log = d.log ?? console.log, now = d.now ?? new Date(), which = d.which ?? Bun.which;
  const out = d.out ?? OUT, snapshots = d.snapshots ?? SNAPSHOTS, company = d.company ?? COMPANY_FILE;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(now);
  const nowZ = now.toISOString().replace(/\.\d+Z$/, "Z");
  const [cmd, ...rest] = argv;
  const arg = rest.find((a) => !a.startsWith("--"));
  if (cmd !== "run") {
    log("usage: cli.ts run [YYYY-MM] [--no-export]   (TEST servers only, fake data only)");
    return 2;
  }
  const period: Period = arg ?? addMonths(today.slice(0, 7), -1);
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error(`period must be YYYY-MM: ${period}`);
  if (`${addMonths(period, 1)}-01` > today) throw new Error(`${period} has not ended yet`);

  let dir: string | undefined;
  if (rest.includes("--no-export")) dir = latestSnapshot(snapshots);
  else {
    dir = join(snapshots, now.toISOString().slice(0, 19).replace(/:/g, "-"));
    log(`The provider snapshot (read-only) to ${dir}`);
    await exportAll(new ProviderClient({ apiKey: readFileSync(d.keyFile ?? KEY_FILE, "utf8").trim(), fetch: d.providerFetch }), dir, () => {});
  }
  if (!dir) throw new Error("no snapshot: drop --no-export");
  if (dir.split("/").at(-1)!.slice(0, 10) < `${addMonths(period, 1)}-01`) throw new Error(`${dir} was taken before ${period} ended`);

  const s = loadSettings(d.settings ?? SETTINGS, latestSnapshot(snapshots));
  const books = await loadBooks(dir, s.firmStart);
  const inf = { saf: readJson(dir, "saf_v7_files.json"), pit: readJson(dir, "income_taxes.json"),
    zus: readJson(dir, "insurance_fees.json"), books: readJson(dir, "books.json") };
  const checks: Check[] = providerChecks(books, inf, s, period);
  log(`\n${period} vs the provider (snapshot ${dir}):\n${formatChecks(checks)}`);

  const run = join(out, period, now.toISOString().replace(/[:.]/g, "-"));
  mkdirSync(run, { recursive: true, mode: 0o700 });
  for (const x of [out, join(out, period)]) chmodSync(x, 0o700);
  const save = (name: string, body: string) => writeFileSync(join(run, name), body, { mode: 0o600 });
  const f = new Faker();
  const real = realValues(readJson(dir, "invoices-full.json"), readJson(dir, "costs.json"),
    existsSync(company) ? JSON.parse(readFileSync(company, "utf8")) : undefined);
  /** The last guard before a send: refuse a file that holds any real value. */
  function guard(what: string, xml: string) {
    const n = leakCount(xml, real);
    if (n) throw new Error(`refused to send ${what}: it holds ${n} real value(s) from your books`);
  }
  log(`\nfake seller NIP ${f.nip} (random), "${FAKE_SELLER.name}"; ${real.length} real values guarded`);

  // KSeF TEST: the month's invoices, faked, in one session.
  const full: any[] = readJson(dir, "invoices-full.json"); // eslint-disable-line @typescript-eslint/no-explicit-any
  const testNumbers: Record<string, string> = {};
  const sales = salesOf(books, period);
  const report: Record<string, unknown> = { period, snapshot: dir, nip: f.nip, ksef: KSEF_TEST_API };
  try {
    const xsd = await (d.fa3Xsd ?? ensureFa3Xsd)(), gen = nowZ;
    const invoices = sales.map((x) => {
      const i = full.find((y) => y.number === x.number);
      if (!i) throw new Error(`${x.number} is not in invoices-full.json`);
      const xml = buildFa3(f.invoice(fa3FromProvider(i, { nip: f.nip, name: "-", country: "PL", addressL1: "-" }, gen), gen));
      validate(`invoice ${x.number}`, xml, xsd, which);
      guard(`invoice ${x.number}`, xml);
      save(`invoice-${x.number.replace(/[^\w.-]+/g, "_")}.xml`, xml);
      return { xml, number: x.number };
    });
    if (!invoices.length) checks.push({ what: `KSeF TEST ${period}`, ours: "no invoices this month", theirs: "-", ok: true, vs: "KSeF" });
    else {
      log(`\nKSeF TEST (${KSEF_TEST_API}): ${invoices.length} fake invoice(s), valid against FA(3)`);
      const r = await (d.sendInvoices ?? sendInvoices)(new KsefTestClient(d.fetch), f.nip, selfSignedCert(f.nip), invoices, { log });
      for (const x of r.invoices) {
        const file = `upo-${x.number.replace(/[^\w.-]+/g, "_")}.xml`;
        save(file, x.upo);
        testNumbers[x.number] = x.upoFacts.ksefNumber;
        const seal = sealOk(join(run, file), which);
        checks.push({ what: `KSeF TEST UPO ${x.number}`, ours: `hash matches, ${x.upoFacts.ksefNumber}`,
          theirs: seal === undefined ? "seal not checked (no xmlsec1)" : seal ? "MF seal verifies" : "MF seal FAILS", ok: seal !== false, vs: "KSeF" });
      }
      if (r.sessionUpo) save("session-upo.xml", r.sessionUpo);
      report.ksefSession = r.session;
    }
  } catch (e) {
    checks.push({ what: `KSeF TEST ${period}`, ours: "failed", theirs: errText(e).slice(0, 300), ok: false, vs: "KSeF" });
  }

  // MF TEST gate: the JPK of the same fake books.
  try {
    const fake = { sales: books.sales.map((x) => f.sale(x, testNumbers[x.number])), buys: books.buys.map((x) => f.purchase(x)) };
    const fm = vatOf(fake, s, period);
    checks.push(sameShape(vatOf(books, s, period), fm));
    const who = { nip: f.nip, firstName: "Jan", lastName: "Testowy", birthDate: "1980-01-01", email: "jan.testowy@example.com" };
    const xml = buildJpkV7m({ generatedAt: nowZ, systemName: "ksiegowosc-test", purpose: 1, taxOffice: "1471" }, who, fm);
    validate("the JPK", xml, await (d.jpkXsd ?? ensureJpkXsd)(), which);
    guard("the JPK", xml);
    const fileName = `JPK_V7M_${period}.xml`;
    save(fileName, xml);
    log(`\nMF TEST gate: fake JPK_V7M(3) for ${period}, valid against the MF schema`);
    const packed = packJpk({ xml, fileName, ...formCodeOf(xml), gateKeyPem: mfTestKeyPem(), auth: { ...who, income: gr(0) } });
    const gate = new TestGate(d.fetch), ref = await sendPacked(gate, packed, log);
    const st = await waitForStatus(gate, ref, { log, everyMs: d.everyMs });
    save("jpk-status.json", JSON.stringify(st, null, 2));
    if (st.Upo) save("jpk-upo.xml", st.Upo);
    const u = st.Code === 200 && st.Upo ? checkUpo(st.Upo, ref, packed.sha256) : undefined;
    checks.push({ what: `MF TEST gate JPK ${period}`, ours: `ref ${ref}`, theirs: u ? `UPO, hash matches, form ${u.form}` : `code ${st.Code}`, ok: !!u, vs: "gate" });
    report.jpkRef = ref;
  } catch (e) {
    checks.push({ what: `MF TEST gate JPK ${period}`, ours: "failed", theirs: errText(e).slice(0, 300), ok: false, vs: "gate" });
  }

  const ok = checks.every((c) => c.ok);
  save("report.json", JSON.stringify({ ...report, ok, checks }, null, 2));
  log(`\n${formatChecks(checks)}\n\n${ok ? "ALL OK" : "SOME CHECKS FAIL"} for ${period}; files in ${run}`);
  return ok ? 0 : 1;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
