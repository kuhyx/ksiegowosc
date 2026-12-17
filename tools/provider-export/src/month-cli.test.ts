// month-cli: a made-up firm (NIP 1111111111, the common IBAN sample as its NRS) in a temp HOME. Nothing runs for
// real: no provider export, no browser, no xmllint/pdftotext/qrencode/xclip, no network.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MonthDeps, type Spawn, run, runCli, spawnSync, xdgOpen } from "./month-cli";

const tmp = mkdtempSync(join(tmpdir(), "month-cli-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const put = (f: string, v: unknown) => (mkdirSync(join(f, ".."), { recursive: true }), writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)));
const NRS = "61109010140000071219812874";
const inv = (p: string) => ({ number: `1/${p}`, invoice_date: `${p}-28`, sale_date: `${p}-28`, net_price: 1_000_000, currency: "PLN", tax_price: 0,
  services: [{ tax_symbol: "np" }], client_company_name: "Acme", client_country: "US", client_tax_code: "" });
const page = (health: string, pay: string, id: string) => `ZUS DRA
 6   01. Termin przysyłania                    02. Identyfikator deklaracji (numer/mm/rrrr)
     deklaracji i raportów                      ${id}
VI. ZESTAWIENIE NALEŻNYCH SKŁADEK NA UBEZPIECZENIE ZDROWOTNE
01. Kwota należnych składek                        0 , 0 0 05. Kwota należnych                 ${health}
IX. ZESTAWIENIE NALEŻNYCH SKŁADEK DO ZWROTU/ ZAPŁATY (P.IV.37 + P.VI.07)
01. Kwota do zwrotu przez ZUS                                               02. Kwota do zapłaty
                          0 , 0 0                                                    ${pay}
`;

/** A fresh HOME with a snapshot of 2026-12-01; `tax` goes into tax.json. */
const setup = (tax: object, o: Partial<MonthDeps> = {}) => {
  const home = mkdtempSync(join(tmp, "home-")), snap = join(home, ".local/share/ksiegowosc/provider/2026-12-01T06-00-00");
  put(join(snap, "invoices.json"), ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map(inv));
  put(join(snap, "costs.json"), []);
  put(join(snap, "account.json"), [{ company_data: { tax_id: "1111111111", pesel: "18111193241", owner_name: "Jan", owner_surname: "Testowy" },
    accounting_settings: { insurance_fee_account_number: NRS } }]);
  for (const f of ["saf_v7_files.json", "income_taxes.json", "insurance_fees.json"]) put(join(snap, f), []);
  put(join(home, ".config/ksiegowosc/tax.json"), { firmStart: "2026-06-08", taxOffice: "1471", ...tax });
  mkdirSync(join(home, "Downloads"));
  const out: string[] = [], errs: string[] = [], opened: string[] = [], cli: string[] = [], spawned: string[][] = [];
  const spawn: Spawn = (cmd) => (spawned.push(cmd), { exitCode: 0, stdout: "", stderr: "" });
  const d: Partial<MonthDeps> = {
    home, today: "2026-12-07", now: () => Date.parse("2026-12-07T08:00:00Z"), log: (s) => out.push(s), err: (s) => errs.push(s),
    cli: (a) => (cli.push(a[0]!), a[0] === "dra" ? (put(join(home, ".local/share/ksiegowosc/dra/2026-11.xml"), "<DRA/>"), 0) : 1),
    open: (u) => opened.push(u), spawn, which: () => "/usr/bin/xclip", keduXsd: async () => "/kedu.xsd",
    fetch: async () => { throw new Error("no network"); }, temps: [], ...o,
  };
  return { home, d, out, errs, opened, cli, spawned };
};

test("by yourself: fresh books tried, the DRA checked and copied for eZUS, eZUS opens, transfers with a ZUS QR code", async () => {
  const t = setup({});
  const older = join(t.home, ".local/share/ksiegowosc/dra/2026-10.xml");
  put(older, "<OLD/>");
  utimesSync(older, new Date("2026-11-07"), new Date("2026-11-07"));
  expect(await run([], t.d)).toBe(0); // the newest DRA file is the one just made
  expect(t.cli).toEqual(["export", "dra"]);
  expect(t.out.slice(0, 3)).toEqual(["== 1. books", "The provider not reachable: the last snapshot is used", "\n== 2. ZUS DRA for last month"]);
  expect(t.spawned[0]).toEqual(["xmllint", "--noout", "--schema", "/kedu.xsd", join(t.home, ".local/share/ksiegowosc/dra/2026-11.xml")]);
  expect(readFileSync(join(t.home, "Downloads/DRA-2026-11.xml"), "utf8")).toBe("<DRA/>");
  expect(t.opened).toEqual(["https://www.zus.pl/portal/logowanie.npi"]);
  expect(t.out).toContain("\n== 4. pay (open dues, not yet paid in the provider)");
  expect(t.spawned.map((c) => c[0])).toEqual(["xmllint", "qrencode", "xclip"]);
  expect(t.spawned[1]!.at(-1)).toStartWith(`|PL|${NRS}|`);
  expect(t.out.some((l) => l.startsWith("\nTax: in mBank pick Przelew podatkowy"))).toBe(true);
  expect(t.out.at(-1)).toStartWith("\nAfter paying: `ksiegowosc bank import`");
});

test("fresh books and nothing open: no export, no QR code, nothing to pay", async () => {
  const t = setup({}, { now: () => Date.parse("2026-12-01T07:00:00Z"), today: "2026-06-03", which: () => null });
  expect(await run([], t.d)).toBe(0);
  expect(t.cli).toEqual(["dra"]);
  expect(t.out).toContain("nothing to pay");
  expect(t.spawned.map((c) => c[0])).toEqual(["xmllint"]);
});

test("it stops when the DRA can't be made or fails the ZUS schema", async () => {
  const a = setup({}, { cli: () => 1 });
  expect(await run([], a.d)).toBe(1);
  const b = setup({}, { spawn: () => ({ exitCode: 1, stdout: "", stderr: "bad P_5" }) });
  expect(await run([], b.d)).toBe(1);
  expect(b.errs).toEqual(["the DRA fails the ZUS schema; don't send it:\nbad P_5"]);
  expect(existsSync(join(b.home, "Downloads/DRA-2026-11.xml"))).toBe(false);
});

test("the accountant sends: eZUS's PDFs kept from Firefox's temp and Downloads, checked against ours", async () => {
  const fox = join(tmp, "fox"), moz = join(fox, "mozilla_kuhy0");
  put(join(moz, "Deklaracja rozliczeniowa ZUS DRA 01 10-2026.pdf"), "pdf-10");
  put(join(fox, "other/x.pdf"), "x");
  const pdfs: Record<string, string> = { "pdf-10": page("8 7 7 , 5 0", "8 7 7 , 5 0", "0 1      1 0 / 2 0 2 6") };
  const spawn: Spawn = (cmd) => {
    if (cmd[0] !== "pdftotext") return { exitCode: 0, stdout: "", stderr: "" };
    const body = readFileSync(cmd[2]!, "utf8");
    return pdfs[body] ? { exitCode: 0, stdout: pdfs[body]!, stderr: "" } : { exitCode: 1, stdout: "", stderr: "" };
  };
  const t = setup({ draFiledBy: "accountant" }, { temps: [fox, undefined, join(tmp, "none")], spawn });
  put(join(t.home, "Downloads/Deklaracja rozliczeniowa ZUS DRA 01 09-2026.pdf"), "unreadable");
  expect(await run([], t.d)).toBe(0);
  const manual = join(t.home, ".local/share/ksiegowosc/provider-manual");
  expect(statSync(join(manual, "zus-dra-2026-10-filed.pdf")).mode & 0o777).toBe(0o600);
  expect(t.out).toContain(`kept Deklaracja rozliczeniowa ZUS DRA 01 10-2026.pdf as ${manual}/zus-dra-2026-10-filed.pdf`);
  expect(t.out).toContain("zus-dra-2026-09-filed.pdf: can't read it (is pdftotext there?)");
  expect(t.out.find((l) => l.startsWith("2026-10 DRA nr 01: filed 877.50"))).toBeDefined();
  expect(t.out.some((l) => l.startsWith("\nThe DRA for 2026-11 isn't here yet."))).toBe(true);
  expect(t.opened).toEqual(["https://www.zus.pl/portal/logowanie.npi"]);
  expect(t.out).toContain("\n== 3. pay (open dues, not yet paid in the provider)");

  // November filed too, but our books can't count that month: no second copy, no eZUS.
  pdfs["pdf-11"] = page("1 0 , 0 0", "1 0 , 0 0", "0 1      1 1 / 2 0 2 6");
  put(join(t.home, "Downloads/Deklaracja rozliczeniowa ZUS DRA 01 11-2026.pdf"), "pdf-11");
  rmSync(join(t.home, ".local/share/ksiegowosc/provider/2026-12-01T06-00-00/insurance_fees.json"));
  t.out.length = 0;
  t.opened.length = 0;
  await expect(run([], t.d)).rejects.toThrow(); // insurance_fees.json is read for the dues too
  expect(t.out).toContain("2026-11 DRA nr 01: filed 10.00, ours: can't count that month");
  expect(t.out.some((l) => l.includes("kept Deklaracja rozliczeniowa ZUS DRA 01 10-2026.pdf"))).toBe(false);
  expect(t.opened).toEqual([]);
});

test("the runners: bun cli.ts on the terminal, xdg-open detached, a local program waited for", () => {
  const seen: unknown[] = [];
  expect(runCli(["export"], (cmd, o) => (seen.push(cmd, o), { exitCode: 3, stdout: "", stderr: "" }))).toBe(3);
  expect(seen).toEqual([["bun", join(import.meta.dir, "cli.ts"), "export"], { stdout: "inherit", stderr: "inherit" }]);
  let unref = false;
  xdgOpen("https://example.invalid/", (cmd) => (seen.push(cmd), { unref: () => void (unref = true) }));
  expect([seen.at(-1), unref]).toEqual([["xdg-open", "https://example.invalid/"], true]);
  const r = spawnSync(["printf", "ok"]);
  expect([r.exitCode, r.stdout.toString()]).toEqual([0, "ok"]);
  expect(spawnSync(["true"], { stdout: "inherit", stderr: "inherit" }).stderr.toString()).toBe("");
});
