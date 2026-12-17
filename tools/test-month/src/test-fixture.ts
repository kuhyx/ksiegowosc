// A made-up provider snapshot for the tests of cli.ts and gate-cli.ts: two months of a made-up firm, all in a temp dir.
// Nothing here is real: NIP 1111111111 and 2222222222 only pass the check digit; the PESEL is the ZUS test-set one.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SNAP = "2026-12-08T10-00-00";
export const ACCOUNT = [{ company_data: { tax_id: "111-111-11-11", pesel: "18111193241", regon: "", owner_name: "Jan", owner_surname: "Testowy" } }];
export const COMPANY = { nip: "1111111111", name: "Firma Przykładowa", country: "PL", addressL1: "ul. Przykładowa 5, 00-950 Warszawa" };

export function invoice(n: number, month: string, bank = "Bank Testowy") {
  const day = `2026-${month}-28`;
  return { uuid: `u${n}`, number: `${n}/${month}/2026`, invoice_date: day, sale_date: day, payment_date: day, paid_date: null,
    net_price: 1_000_000, tax_price: 0, currency: "PLN", status: "sent", ksef_number: null, notes: "",
    client_company_name: "Test Buyer Inc.", client_country: "US", client_tax_code: null, client_street: "Elm Road",
    client_street_number: "1", client_flat_number: "", client_post_code: "10001", client_city: "Springfield",
    bank_account: "PL11111111111111111111111111", bank_name: bank,
    services: [{ name: "IT", unit: "szt.", quantity: 1, unit_net_price: 1_000_000, net_price: 1_000_000, tax_symbol: "np" }] };
}

/** root/snapshots/SNAP with the given invoices; returns the root (a fresh temp dir) and the snapshot dir. */
export function snapshotIn(invoices = [invoice(1, "10"), invoice(1, "11", "Provider usługi bankowe")]) {
  const root = mkdtempSync(join(tmpdir(), "test-month-"));
  const dir = join(root, "snapshots", SNAP);
  mkdirSync(join(dir, "ksef-xml"), { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v));
  w("invoices.json", invoices);
  w("invoices-full.json", invoices);
  w("costs.json", [{ number: "K/1", issue_date: "2026-11-05", received_date: "2026-11-05", seller_name: "Sklep", seller_tax_code: "2222222222",
    currency: "PLN", net_price: 10_000, tax_price: 2_300, source: "manual" }]);
  w("saf_v7_files.json", [{ period: "2026-10-01", tax_to_pay_price: 0, submission_status: "sent", status: "paid" }]);
  w("income_taxes.json", [{ period: "2026-10-01", to_pay_price: 0, status: "paid" }]);
  w("insurance_fees.json", [{ period: "2026-10-01", sum_amount_price: 1, status: "paid", correction: false }]);
  w("books.json", [{ period: "2026-10-01", income_price: 1_000_000, expenses_price: 0 }]);
  w("account.json", ACCOUNT);
  mkdirSync(join(root, "config"));
  writeFileSync(join(root, "config", "tax.json"), JSON.stringify({ firmStart: "2026-10-01", taxOffice: "1471" }));
  return { root, dir };
}
