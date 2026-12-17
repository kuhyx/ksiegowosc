#!/usr/bin/env bun
// bun tools/provider-export/src/jpk-year-cli.ts [YEAR] [korekta]
// The yearly JPK of the income-tax books (JPK_PKPIR on skala, JPK_EWP on ryczałt) from the newest provider snapshot,
// checked with the MF schema and saved to ~/.local/share/ksiegowosc/jpk-year (docs/jpk-year.md), then a simulated
// send: the gate's package built and checked, sent nowhere (jpk-year-simulate.ts). The provider sends the real file.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { formatPln } from "@ksiegowosc/domain";
import { mfLiveKeyPem } from "@ksiegowosc/xml/jpk-pack";
import { ensureEwpXsd, ensurePkpirXsd } from "@ksiegowosc/xml/xsd";
import { jpkYear } from "./jpk-year";
import { simulateYearJpk } from "./jpk-year-simulate";
import { latestSnapshot, loadBooks, loadSettings, readJson } from "./snapshot";

type Fetch = (url: string, init?: { method?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The MF schema of each file, fetched once into ~/.cache (packages/xml/src/xsd.ts). */
export const SCHEMAS = { JPK_EWP: ensureEwpXsd, JPK_PKPIR: ensurePkpirXsd };

/** xmllint of `xml` against `xsd`, offline. */
export const lintXml = (xmllint: string, xsd: string, xml: string): { exitCode: number | null; stderr: { toString(): string } } =>
  Bun.spawnSync([xmllint, "--noout", "--nonet", "--schema", xsd, "-"], { stdin: Buffer.from(xml) });

export interface JpkYearDeps {
  home: string;
  /** YYYY-MM-DD in Warsaw. */
  today: string;
  /** The file's time stamp, e.g. 2027-03-01T10:00:00Z. */
  generatedAt: string;
  log: (s: string) => void;
  /** GET only: the white list, VIES, NBP. */
  fetch: Fetch;
  xmllint: string | null;
  schemas: Record<"JPK_EWP" | "JPK_PKPIR", () => Promise<string>>;
  lint: typeof lintXml;
  keyPem: () => string;
}

export async function run(args: string[], deps: Partial<JpkYearDeps> = {}): Promise<number> {
  const d: JpkYearDeps = {
    home: homedir(), today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }),
    generatedAt: new Date().toISOString().slice(0, 19) + "Z", log: console.log, fetch, xmllint: Bun.which("xmllint"),
    schemas: SCHEMAS, lint: lintXml, keyPem: mfLiveKeyPem, ...deps,
  };
  const { home, today, log } = d;
  const year = Number(args.find((a) => /^\d{4}$/.test(a)) ?? Number(today.slice(0, 4)) - 1);
  const dir = latestSnapshot(join(home, ".local/share/ksiegowosc/provider"));
  if (!dir) throw new Error("no snapshot: run `cli.ts export` first");
  const s = loadSettings(join(home, ".config/ksiegowosc/tax.json"), dir);
  if (args.includes("send") || args.includes("status")) log("The tool never sends (read-only): it simulates the send instead.");
  const book = await loadBooks(dir, s.firmStart, d.fetch, join(home, ".cache/ksiegowosc/nbp.json"));
  const addrFile = join(home, ".config/ksiegowosc/addresses.json");
  const r = await jpkYear(
    { year, invoices: readJson(dir, "invoices-full.json"), costs: readJson(dir, "costs.json"), buys: book.buys, account: readJson(dir, "account.json"), books: readJson(dir, "books.json") },
    s, d.generatedAt,
    { korekta: args.includes("korekta"), fetch: d.fetch, ...(existsSync(addrFile) ? { addresses: JSON.parse(readFileSync(addrFile, "utf8")) } : {}) },
  );
  if (!d.xmllint) throw new Error("xmllint is missing: install libxml2 to check the file");
  const xsd = await d.schemas[r.kind]();
  const lint = d.lint(d.xmllint, xsd, r.xml);
  if (lint.exitCode !== 0) throw new Error(`the file fails the MF schema:\n${lint.stderr}`);
  const out = join(home, ".local/share/ksiegowosc/jpk-year");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const file = join(out, `${r.kind}_${year}${args.includes("korekta") ? "_korekta" : ""}.xml`);
  writeFileSync(file, r.xml, { mode: 0o600 });
  chmodSync(file, 0o600);
  const z = (g: number) => formatPln(g as never).padStart(12);
  log(`${r.kind} for ${year}: ${r.lines} line(s), passes the MF schema (books from ${dir})`);
  log(`income ${z(r.income)}${r.provider ? `   provider ${z(r.provider.income)}  ${r.provider.income === r.income ? "same" : "DIFF"}` : ""}`);
  if (r.kind === "JPK_PKPIR") log(`costs  ${z(r.costs)}${r.provider ? `   provider ${z(r.provider.costs)}  ${r.provider.costs === r.costs ? "same" : "DIFF"}` : ""}`);
  log(`saved to ${file}`);
  const sim = simulateYearJpk(r, year, file.split("/").at(-1)!, s.pitIncome ?? {}, { keyPem: d.keyPem(), today });
  const simDir = file.replace(/\.xml$/, ".sim");
  mkdirSync(simDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(simDir, "InitUpload.xml"), sim.packed.initUpload, { mode: 0o600 });
  writeFileSync(join(simDir, sim.packed.part.fileName), sim.packed.part.bytes, { mode: 0o600 });
  if (sim.authXml) writeFileSync(join(simDir, "AuthData.xml"), sim.authXml, { mode: 0o600 });
  log(`simulated send (nothing sent), saved to ${simDir}:`);
  for (const l of sim.report) log(`  ${l}`);
  log(`The provider sends it by 30 April ${year + 1}, with the ${r.kind === "JPK_EWP" ? "PIT-28" : "PIT-36"}; this file is your check (docs/jpk-year.md).`);
  return sim.ok ? 0 : 1;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
