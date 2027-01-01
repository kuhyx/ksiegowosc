// Shared by the cli tests: a temp fx.home with made-up settings and snapshot, a fake clock, fake provider, no network, no programs, no phone.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, afterEach, beforeAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import type { CliDeps } from "./cli-deps";
import { run } from "./cli";
import { type FetchFn, ProviderClient } from "./client";

// Made-up ids: a checksum-valid NIP and PESEL, and NRBs with a valid IBAN check.
export const NIP = "1234563218", PESEL = "44051401359";
const mod97 = (s: string) => [...s].reduce((r, c) => (r * 10 + Number(c)) % 97, 0);
export const nrb = (bban: string) => String(98 - mod97(bban + "252100")).padStart(2, "0") + bban;
const ZUS_MINE = nrb("600000000000000000000001"), ZUS_THEIRS = nrb("600000000000000000000002");

const sale = (p: string) => ({ number: `1/${p}`, issueDate: `${p}-28`, workEnd: `${p}-28`, kind: "np-28b" as const, net: gr(1_000_000),
  buyer: { name: "Client Ltd", country: "IE", taxId: "1234567X" }, ksef: { mode: "outside" as const } });
const months = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const books = async () => ({ sales: months.map(sale), buys: [] });

const account = {
  firm: { tax_id: NIP, ownerFirst: "Jan", ownerLast: "Testowy", city: "Kraków", street: "ul. Prosta 1", postal_code: "30-001" },
  taxSetup: { zus: { value: "startRelief" }, zusAccountNo: ZUS_THEIRS },
};

export const fx = { home: "" };
const snapName = "2026-12-07T08-00-00";
export const snap = () => join(fx.home, ".local/share/ksiegowosc/provider", snapName);
export const put = (dir: string, name: string, data: unknown) => (mkdirSync(dir, { recursive: true }), writeFileSync(join(dir, name), JSON.stringify(data)));
export const settings = (extra: object = {}) => put(join(fx.home, ".config/ksiegowosc"), "tax.json",
  { firmStart: "2026-02-02", pesel: PESEL, zusAccount: ZUS_MINE, pit11From: { 2026: "Zlecenie Sp." }, ...extra });

/** Call at the top of a test file: a fresh temp home for its tests, removed after. */
export function useHome() {
  beforeAll(() => {
    fx.home = mkdtempSync(join(tmpdir(), "cli-"));
    settings();
    for (const [n, v] of Object.entries({
      "account.json": account, "jpk_files.json": [], "pit_rows.json": [{ period: "2026-11-01", payableSum: 1, status: "unpaid" }],
      "zus_rows.json": [{ period: "2026-11-01", totalSum: 1, socialSum: 1, status: "unpaid" }],
      "costs.json": [], "invoices-full.json": [],
    })) put(snap(), n, v);
  });
  afterAll(() => rmSync(fx.home, { recursive: true, force: true }));
  afterEach(() => settings());
}

/** Run one command with fakes; what it printed, and its exit code. */
export async function cli(argv: string[], over: Partial<CliDeps> = {}, now = "2026-12-07T09:00:00Z") {
  const out: string[] = [], err: string[] = [], spawned: string[][] = [];
  const code = await run(argv, {
    home: fx.home, now: () => new Date(now), log: (s) => void out.push(s), err: (s) => void err.push(s), books,
    client: () => { throw new Error("no provider in tests"); }, fetch: async () => { throw new Error("no network in tests"); },
    which: () => null, spawn: (c) => (spawned.push(c), { exitCode: 0, stderr: "" }), note: () => "phone: off in tests", tasks: () => undefined,
    pdf: (_html, out) => writeFileSync(out, "%PDF"), ...over,
  });
  return { code, out: out.join("\n"), err: err.join("\n"), spawned };
}

export const fakeProvider = (answer: (path: string) => Response) => () =>
  new ProviderClient({ apiKey: "k", fetch: (async (url: string) => answer(new URL(url).pathname.replace(/^\/v1/, ""))) as FetchFn });

