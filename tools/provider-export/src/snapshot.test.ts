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
  put(file, { firmStart: "2026-02-02", sickness: 1, draFiledBy: "accountant", form: { 2027: "ryczalt12" }, pitIncome: { 2025: "1.00" } });
  put(join(snap, "account.json"), { taxSetup: { formHistory: [{ value: "regular", fromDay: "2026-02-01" }, { value: "?", fromDay: "2028-01-01" }] } });
  const s = loadSettings(file, snap);
  expect(s).toMatchObject({ taxOffice: "", firmStart: "2026-02-02", sickness: true, cut: {}, pit11From: {}, jobs: {}, draFiledBy: "accountant", pitIncome: { 2025: "1.00" } });
  expect(s.form).toEqual({ 2026: "skala", 2027: "ryczalt12" });
  expect(s.formWarnings).toEqual([expect.stringMatching(/do not know/), expect.stringMatching(/^tax form 2027: the provider runs skala/)]);
  const bare = loadSettings(file, join(tmp, "no-snap"));
  expect([bare.form, bare.formWarnings]).toEqual([{ 2027: "ryczalt12" }, []]);
  put(file, { firmStart: "2026-02-02", draFiledBy: "someone" });
  expect(loadSettings(file)).toMatchObject({ draFiledBy: "me", form: {}, pitIncome: {} });
  expect(() => loadSettings(join(tmp, "none.json"))).toThrow(/set "firmStart"/);
});

test("loadBooks: sales, costs from the firm's start, a foreign cost at the NBP rate of the work day before", async () => {
  const dir = join(tmp, "books"), cache = join(tmp, "cache/nbp.json");
  put(join(dir, "invoices.json"), [{
    number: "1/02/2026", invoice_date: "2026-02-28", sale_date: "2026-02-28", netSum: 100_000, currency: "PLN", vatSum: 0,
    services: [{ vatMark: "np" }], buyerFirm: "Example Client Ltd", buyerCountry: "GB", buyerTaxNo: "",
  }]);
  put(join(dir, "costs.json"), [
    { number: "OLD", issue_date: "2026-01-20", currency: "PLN", netSum: 1, vatSum: 0, vendorName: "S", vendorTaxNo: "" },
    { number: "K/1", issue_date: "2026-07-03", currency: "PLN", netSum: 10_000, vatSum: 2_300, vendorName: "S", vendorTaxNo: "5260250274" },
    { number: "USD/1", issue_date: "2026-08-10", currency: "USD", netSum: 1_000, vatSum: 0, vendorName: "X", vendorTaxNo: "PL1234567X" },
  ]);
  const asked: string[] = [];
  const f = async (u: string) => (asked.push(u), { status: 200, json: async () => ({ rates: [{ no: "151/A/NBP/2026", effectiveDate: "2026-08-07", mid: 4 }] }) });
  const b = await loadBooks(dir, "2026-02-02", f, cache);
  expect(b.sales.map((s) => s.number)).toEqual(["1/02/2026"]);
  expect(b.buys.map((p) => [p.number, p.net])).toEqual([["K/1", gr(10_000)], ["USD/1", gr(4_000)]]);
  expect(asked).toEqual(["https://api.nbp.pl/api/exchangerates/rates/a/usd/2026-08-07/?format=json"]);
  expect(existsSync(cache) && JSON.parse(readFileSync(cache, "utf8"))["USD:2026-08-10"].rate).toBe("4.0000");
});
