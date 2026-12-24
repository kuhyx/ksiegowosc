// A made-up provider snapshot for the tests of cli.ts and gate-cli.ts: two months of a made-up firm, all in a temp dir.
// Nothing here is real: NIP 1111111111 and 2222222222 only pass the check digit; the PESEL is the ZUS test-set one.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SNAP = "2026-12-08T10-00-00";
export const ACCOUNT = [{ firm: { tax_id: "111-111-11-11", pesel: "18111193241", regon: "", ownerFirst: "Jan", ownerLast: "Testowy" } }];
export const COMPANY = { nip: "1111111111", name: "Firma Przykładowa", country: "PL", addressL1: "ul. Przykładowa 5, 00-000 Miasto" };

export function invoice(n: number, month: string, bank = "Bank Testowy") {
  const day = `2026-${month}-28`;
  return { uuid: `u${n}`, number: `${n}/${month}/2026`, invoice_date: day, sale_date: day, payment_date: day, paid_date: null,
    netSum: 1_000_000, vatSum: 0, currency: "PLN", status: "sent", ksef_number: null, notes: "",
    buyerFirm: "Example Client Ltd", buyerCountry: "GB", buyerTaxNo: null, buyerStreet: "Main St",
    buyerHouse: "1", buyerFlat: "", buyerZip: "", buyerCity: "London",
    bank_account: "PL11111111111111111111111111", bank_name: bank,
    services: [{ name: "IT", unit: "szt.", quantity: 1, unitNet: 1_000_000, netSum: 1_000_000, vatMark: "np" }] };
}

/** root/snapshots/SNAP with the given invoices; returns the root (a fresh temp dir) and the snapshot dir. */
export function snapshotIn(invoices = [invoice(1, "10"), invoice(1, "11", "Provider Bank")]) {
  const root = mkdtempSync(join(tmpdir(), "test-month-"));
  const dir = join(root, "snapshots", SNAP);
  mkdirSync(join(dir, "ksef-xml"), { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v));
  w("invoices.json", invoices);
  w("invoices-full.json", invoices);
  w("costs.json", [{ number: "K/1", issue_date: "2026-11-05", received_date: "2026-11-05", vendorName: "Sklep", vendorTaxNo: "2222222222",
    currency: "PLN", netSum: 10_000, vatSum: 2_300, source: "manual" }]);
  w("jpk_files.json", [{ period: "2026-10-01", taxDue: 0, sentState: "sent", status: "paid" }]);
  w("pit_rows.json", [{ period: "2026-10-01", payableSum: 0, status: "paid" }]);
  w("zus_rows.json", [{ period: "2026-10-01", totalSum: 1, status: "paid", correction: false }]);
  w("books.json", [{ period: "2026-10-01", incomeSum: 1_000_000, costSum: 0 }]);
  w("account.json", ACCOUNT);
  mkdirSync(join(root, "config"));
  writeFileSync(join(root, "config", "tax.json"), JSON.stringify({ firmStart: "2026-10-01", taxOffice: "0202" }));
  return { root, dir };
}
