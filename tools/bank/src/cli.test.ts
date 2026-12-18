// The bank CLI in a temp home: CSV import, report, sums, and the routes to link/fetch/unlink/switch. No network.
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { taxMicroAccount } from "@ksiegowosc/domain";
import { run } from "./cli";
import { ACC1, APP, PEM, T0, bankFetch, fakeIo, tx } from "./fake-io";

const NIP = "1234563218"; // made up, passes the check sum
const US = taxMicroAccount(NIP);
const STORE = ".local/share/ksiegowosc/bank/ops.json";
const csv = (account: string, rows: string[]) => [
  "#Numer rachunku;", `'${account}';`, "",
  "#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;", ...rows,
].join("\r\n");
const ROWS = [
  `2026-11-09;2026-11-09;"PRZELEW";"Invoice 1/10/2026";"ACME INC";'22 1140 2004 0000 3002 0135 0000';10 000,00;20 000,00;`,
  `2026-11-20;2026-11-20;"PRZELEW PODATKOWY";"/TI/N${NIP}/OKR/26M10/SFP/PIT/";"US";'${US}';-512,00;19 488,00;`,
];
const setup = (over = {}) => {
  const x = fakeIo(over);
  x.put(".config/ksiegowosc/tax.json", { firmStart: "2026-10-01" });
  return x;
};

test("usage: exit 2; switch runs switch-cli.ts and passes its exit code on", async () => {
  const x = setup();
  expect(await run([], x.io)).toBe(2);
  expect(x.out[0]).toStartWith("E usage: cli.ts link");
  expect(await run(["switch", "told"], x.io)).toBe(3);
  expect(x.spawned[0]!.slice(1)).toEqual([join(import.meta.dir, "switch-cli.ts"), "told"]);
  x.io.spawnSync = () => ({ exitCode: null });
  expect(await run(["switch"], x.io)).toBe(0);
  x.done();
});

test("no link: unlink, fetch and link say so; link closes the input even when it fails", async () => {
  const x = setup();
  expect(await run(["unlink"], x.io)).toBe(0);
  expect(await run(["fetch"], x.io)).toBe(0);
  expect(x.out).toEqual(["no bank link", "no bank link yet: run `ksiegowosc bank link` once"]);
  await expect(run(["link"], x.io)).rejects.toThrow(/no .pem came/);
  expect(x.spawned.at(-1)).toEqual(["closeInput"]);
  x.done();
});

test("link, then import with no file fetches over PSD2", async () => {
  const bank = bankFetch({ tx: [[tx("a", "2026-12-01", 100)], [tx("b", "2026-12-02", 5)]] });
  const x = setup({ fetch: bank.f });
  x.put(`Downloads/${APP}.pem`, PEM);
  x.answers.push(() => ` https://x/cb?state=${x.get(".local/share/ksiegowosc/bank/eb-pending.json").state}&code=c`);
  expect(await run(["link"], x.io)).toBe(0);
  expect(await run(["import"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("next: ksiegowosc bank report");
  expect(x.get(STORE).ops).toHaveLength(2);
  x.done();
});

test("import: no file is an error; at the terminal it opens mBank and waits for the export in Downloads", async () => {
  const x = setup();
  await expect(run(["import"], x.io)).rejects.toThrow(/no file: export the history/);
  x.io.stdoutTTY = true;
  const old = x.put("Downloads/mbank-old.csv", csv(ACC1, ROWS.slice(0, 1)));
  utimesSync(old, new Date(T0 - 86_400_000), new Date(T0 - 86_400_000));
  x.onSleep.push(() => {}, () => void x.put("Downloads/12345678_261209_100000.csv", csv(ACC1, ROWS)));
  expect(await run(["import"], x.io)).toBe(0);
  expect(x.spawned).toContainEqual(["xdg-open", "https://online.mbank.pl/"]);
  expect(x.t.now - T0).toBe(5000);
  expect(x.out).toContain("12345678_261209_100000.csv: 2 lines, 2 new (2026-11-09 .. 2026-11-20)");
  expect(readdirSync(join(x.home, ".local/share/ksiegowosc/bank/raw"))).toEqual(["2026-12-09-12345678_261209_100000.csv"]);
  x.done();
});

test("import: given files; another account's file is skipped; a fresh export needs no wait", async () => {
  const x = setup({ stdoutTTY: true });
  const a = x.put("in/a.csv", csv(ACC1, ROWS)), b = x.put("in/b.csv", csv("33 1140 2004 0000 3002 0135 1111", ROWS));
  expect(await run(["import", a, b], x.io)).toBe(0);
  expect(x.out.join("\n")).toMatch(/! b\.csv is for another account \(\*+1111\)/);
  x.put("Downloads/mbank-new.csv", csv(ACC1, ROWS));
  expect(await run(["import"], x.io)).toBe(0);
  expect(x.out).toContain("mbank-new.csv: 2 lines, 0 new (2026-11-09 .. 2026-11-20)");
  expect(x.spawned).toEqual([]);
  x.put("in/c.csv", csv("", []));
  expect(await run(["import", join(x.home, "in/c.csv")], x.io)).toBe(0);
  expect(x.out).toContain("c.csv: 0 lines, 0 new (- .. -)");
  x.done();
});

test("report and sums: the bank against the newest provider snapshot; a month filter; exit 1 on a warning", async () => {
  const x = setup();
  await expect(run(["report"], x.io)).rejects.toThrow(/no bank data/);
  x.put("in/a.csv", csv(ACC1, ROWS));
  await run(["import", join(x.home, "in/a.csv")], x.io);
  await expect(run(["report"], x.io)).rejects.toThrow(/no provider snapshot/);
  const snap = ".local/share/ksiegowosc/provider/2026-12-09/";
  const inv = (number: string, status: string) => ({ number, status, currency: "PLN", tax_price: 0, services: [{ tax_symbol: "np" }],
    invoice_date: "2026-10-31", sale_date: "2026-10-31", net_price: 1_000_000, gross_price: 1_000_000, client_company_name: "ACME", client_country: "US" });
  x.put(`${snap}invoices.json`, [inv("1/10/2026", "paid"), inv("2/10/2026", "draft")]);
  for (const f of ["costs", "saf_v7_files", "income_taxes", "insurance_fees"]) x.put(`${snap}${f}.json`, []);
  x.put(`${snap}account.json`, { company_data: { tax_id: NIP } });
  x.out.length = 0;
  expect(await run(["report"], x.io)).toBe(1);
  expect(x.out[0]).toContain("invoice 1/10/2026 (by number)");
  expect(x.out[0]).toContain("Check these:");
  expect(x.out[0]).not.toContain(NIP);
  expect(await run(["report", "1999-01"], x.io)).toBe(0);
  expect(x.out.at(-1)).toContain("All matches.");
  expect(await run(["sums"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("2026-11  PLN  in    10000.00  out      512.00  (2 lines)");
  expect(existsSync(join(x.home, STORE))).toBe(true);
  x.done();
});

test("spend: every ops*.json, your name, the dues and costs of the newest snapshot; find; no data is an error", async () => {
  const x = setup();
  await expect(run(["spend"], x.io)).rejects.toThrow(/no bank data/);
  const bank = ".local/share/ksiegowosc/bank/";
  const op = (id: string, date: string, zl: number, title: string, party = "") =>
    ({ id, date, kind: "PRZELEW WYCHODZĄCY", title, party, account: "", amount: Math.round(zl * 100), currency: "PLN" });
  const orange = (id: string, date: string) => op(id, date, -60, "ORANGE.PL ZAKUP PRZY UŻYCIU KARTY");
  x.put(`${bank}ops.json`, { account: ACC1, ops: [orange("a", "2026-09-10"), orange("b", "2026-10-10")] });
  x.put(`${bank}ops-old.json`, { account: ACC1, ops: [orange("b", "2026-10-10"), orange("c", "2026-11-10"), op("d", "2026-11-12", -100, "Przelew", "Jan Testowy ul. Prosta 1")] });
  x.put(`${bank}ops-firm.json`, { ops: [op("e", "2026-11-20", -512, "Transakcja kartą"), op("f", "2026-11-21", -30, "INFAKT.PL ZAKUP PRZY UŻYCIU KARTY")] });
  x.put(".config/ksiegowosc/company.json", { name: "Jan Testowy" });
  const snap = ".local/share/ksiegowosc/provider/2026-12-09/";
  x.put(`${snap}income_taxes.json`, [{ payment_date: "2026-11-20", real_pay: 51_200 }, { payment_date: "2026-11-20", to_pay_price: 0 }]);
  x.put(`${snap}costs.json`, [{ seller_name: "Infakt Sp. z o.o.", issue_date: "2026-11-21" }, { issue_date: "2026-01-01" }]);
  expect(await run(["spend"], x.io)).toBe(0);
  const out = x.out.at(-1)!;
  expect(out).toStartWith("Spending 2026-09-10 .. 2026-11-21 (2.4 months, 2 accounts)");
  expect(out).toContain("512 tax and ZUS, 100 moved to your own accounts");
  expect(out).toContain("  ORANGE                         60.00        720  phone");
  expect(out).not.toContain("INFAKT: ");
  expect(await run(["spend", "find", "orange"], x.io)).toBe(0);
  expect(x.out.at(-1)).toEndWith("3 lines, -180.00 zł");
  x.done();
});

test("cap: set, show, off; a bad sum is an error; fetch leaves the note for remind while a limit needs you", async () => {
  const x = setup();
  const note = join(x.home, ".local/share/ksiegowosc/caps/note.txt");
  const card = (id: string, date: string, zl: number) =>
    ({ id, date, kind: "ZAKUP", title: "ZABKA Z1 K.1 ZAKUP PRZY UŻYCIU KARTY", party: "", account: "", amount: Math.round(zl * 100), currency: "PLN" });
  x.put(".local/share/ksiegowosc/bank/ops.json", { account: ACC1, ops: [card("a", "2026-12-02", -150), card("b", "2026-12-08", -120)] });
  expect(await run(["cap"], x.io)).toBe(0);
  expect(x.out.at(-1)).toStartWith("no limits yet");
  await expect(run(["cap", "zabka", "lots"], x.io)).rejects.toThrow(/usage: bank cap/);
  await expect(run(["cap", "250"], x.io)).rejects.toThrow(/usage: bank cap/);
  expect(await run(["cap", "Zabka", "250"], x.io)).toBe(0);
  expect(x.out).toContain("limit: zabka 250 zł a month");
  expect(x.out.at(-1)).toBe("limit zabka: 270 zł this month, 20 over the 250 limit (2 payments)");
  expect(readFileSync(note, "utf8")).toBe("limit zabka: 270 zł this month, 20 over the 250 limit (2 payments)\n");
  expect(await run(["cap", "zabka", "1000"], x.io)).toBe(0);
  expect(existsSync(note)).toBe(false);
  expect(await run(["fetch", "quiet"], x.io)).toBe(0);
  expect(existsSync(note)).toBe(false);
  expect(await run(["cap", "zabka", "off"], x.io)).toBe(0);
  expect(x.out).toContain("no limit for zabka now");
  x.done();
});

test("wait: on the list, the note once a night has passed, bought or drop; drops add up what it saved", async () => {
  const x = setup();
  const note = join(x.home, ".local/share/ksiegowosc/wait/note.txt");
  expect(await run(["wait"], x.io)).toBe(0);
  expect(x.out.at(-1)).toStartWith("nothing on the list");
  await expect(run(["wait", "229"], x.io)).rejects.toThrow(/usage: bank wait/);
  await expect(run(["wait", "socks", "drop"], x.io)).rejects.toThrow(/not on the list: socks/);
  expect(await run(["wait", "Wrangler", "jeans", "229"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("on the list: wrangler jeans (229 zł). Buy it tomorrow if you still want it.");
  expect(await run(["wait", "shoes"], x.io)).toBe(0);
  expect(await run(["wait", "shoes"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("shoes is on the list already, since 2026-12-09");
  expect(existsSync(note)).toBe(false);
  x.t.now += 12 * 3600_000; // 2026-12-09 23:00 in Warsaw: the same day, no note yet
  expect(await run(["wait"], x.io)).toBe(0);
  expect(x.out.at(-1)).toContain("wrangler jeans (229 zł): wait till tomorrow (since 2026-12-09)");
  expect(existsSync(note)).toBe(false);
  x.t.now += 9 * 3600_000; // the next morning
  await run(["fetch", "quiet"], x.io).catch(() => {}); // not linked: fetch may fail, the note is there anyway
  expect(readFileSync(note, "utf8")).toBe("still want wrangler jeans (229 zł)? bank wait wrangler jeans bought | drop\nstill want shoes? bank wait shoes bought | drop\n");
  expect(await run(["wait", "wrangler", "jeans", "drop"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("dropped: wrangler jeans (229 zł). The list has saved 229 zł so far.");
  expect(await run(["wait", "shoes", "bought"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("bought: shoes, off the list");
  expect(existsSync(note)).toBe(false);
  expect(await run(["wait"], x.io)).toBe(0);
  expect(x.out.at(-1)).toBe("  nothing waiting now\ndropped: 1, saved 229 zł");
  x.done();
});

test("allegro: the copied page's orders saved once; no file is an error", async () => {
  const x = setup();
  const { PAGE } = await import("./fake-allegro");
  x.put("in/kupione.txt", PAGE);
  await expect(run(["allegro"], x.io)).rejects.toThrow(/usage: bank allegro FILE/);
  expect(await run(["allegro", "setup"], x.io)).toBe(0);
  expect(x.out.join("\n")).toMatch(/restart Helium once/);
  expect(await run(["allegro", join(x.home, "in/kupione.txt")], x.io)).toBe(0);
  expect(x.out.at(-1)).toStartWith("4 orders in the page, 4 new; 4 saved in ");
  x.done();
});
