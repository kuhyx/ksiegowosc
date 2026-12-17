// snapshot: tax.json and a made-up provider snapshot in a temp dir; the NBP rate from a fake fetch (no network).
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gr } from "@ksiegowosc/domain";
import { latestSnapshot, loadBooks, loadSettings } from "./snapshot";

const tmp = mkdtempSync(join(tmpdir(), "snapshot-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const put = (f: string, v: unknown) => (mkdirSync(join(f, ".."), { recursive: true }), writeFileSync(f, JSON.stringify(v)));

test("latestSnapshot: the newest folder, none when the root is missing", () => {
  const root = join(tmp, "snaps");
  expect(latestSnapshot(root)).toBeUndefined();
  mkdirSync(join(root, "2026-12-01"), { recursive: true });
  mkdirSync(join(root, "2026-12-08"));
  expect(latestSnapshot(root)).toBe(join(root, "2026-12-08"));
});

test("loadSettings: tax.json with the provider's form history under it; firmStart is a must", () => {
  const file = join(tmp, "tax.json"), snap = join(tmp, "snap");
  put(file, { firmStart: "2026-06-08", sickness: 1, draFiledBy: "accountant", form: { 2027: "ryczalt12" }, pitIncome: { 2025: "1.00" } });
  put(join(snap, "account.json"), { accounting_settings: { pit_history: [{ value: "regular", start_on: "2026-06-01" }, { value: "?", start_on: "2028-01-01" }] } });
  const s = loadSettings(file, snap);
  expect(s).toMatchObject({ taxOffice: "", firmStart: "2026-06-08", sickness: true, cut: {}, pit11From: {}, jobs: {}, draFiledBy: "accountant", pitIncome: { 2025: "1.00" } });
  expect(s.form).toEqual({ 2026: "skala", 2027: "ryczalt12" });
  expect(s.formWarnings).toEqual([expect.stringMatching(/do not know/), expect.stringMatching(/^tax form 2027: the provider runs skala/)]);
  const bare = loadSettings(file, join(tmp, "no-snap"));
  expect([bare.form, bare.formWarnings]).toEqual([{ 2027: "ryczalt12" }, []]);
  put(file, { firmStart: "2026-06-08", draFiledBy: "someone" });
  expect(loadSettings(file)).toMatchObject({ draFiledBy: "me", form: {}, pitIncome: {} });
  expect(() => loadSettings(join(tmp, "none.json"))).toThrow(/set "firmStart"/);
});

test("loadBooks: sales, costs from the firm's start, a foreign cost at the NBP rate of the work day before", async () => {
  const dir = join(tmp, "books"), cache = join(tmp, "cache/nbp.json");
  put(join(dir, "invoices.json"), [{
    number: "1/06/2026", invoice_date: "2026-06-30", sale_date: "2026-06-30", net_price: 100_000, currency: "PLN", tax_price: 0,
    services: [{ tax_symbol: "np" }], client_company_name: "Acme", client_country: "US", client_tax_code: "",
  }]);
  put(join(dir, "costs.json"), [
    { number: "OLD", issue_date: "2026-05-20", currency: "PLN", net_price: 1, tax_price: 0, seller_name: "S", seller_tax_code: "" },
    { number: "K/1", issue_date: "2026-07-03", currency: "PLN", net_price: 20_000, tax_price: 4_600, seller_name: "S", seller_tax_code: "5260250274" },
    { number: "USD/1", issue_date: "2026-08-10", currency: "USD", net_price: 1_000, tax_price: 0, seller_name: "X", seller_tax_code: "PL7509203XO" },
  ]);
  const asked: string[] = [];
  const f = async (u: string) => (asked.push(u), { status: 200, json: async () => ({ rates: [{ no: "151/A/NBP/2026", effectiveDate: "2026-08-07", mid: 4 }] }) });
  const b = await loadBooks(dir, "2026-06-08", f, cache);
  expect(b.sales.map((s) => s.number)).toEqual(["1/06/2026"]);
  expect(b.buys.map((p) => [p.number, p.net])).toEqual([["K/1", gr(20_000)], ["USD/1", gr(4_000)]]);
  expect(asked).toEqual(["https://api.nbp.pl/api/exchangerates/rates/a/usd/2026-08-07/?format=json"]);
  expect(existsSync(cache) && JSON.parse(readFileSync(cache, "utf8"))["USD:2026-08-10"].rate).toBe("4.0000");
});
