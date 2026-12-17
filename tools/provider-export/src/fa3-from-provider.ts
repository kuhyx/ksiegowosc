// Turns a provider invoice (invoices-full.json) into our FA(3) input. The test-month run uses it;
// its tests use made-up invoices only (tools/test-month/src/month.test.ts, gate-cli.test.ts).
import { gr } from "@ksiegowosc/domain";
import type { Fa3Invoice, Party } from "@ksiegowosc/xml";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** seller: our firm as company.json holds it. reverseCharge: P_18 (the provider set 2 on Jul-Oct, a known flaw). */
export function fa3FromProvider(i: any, seller: Party & { nip: string }, generatedAt: string, reverseCharge = true): Fa3Invoice {
  const street = [i.client_street, [i.client_street_number, i.client_flat_number].filter(Boolean).join("/")].join(" ");
  return {
    generatedAt, systemInfo: "Provider", seller,
    buyer: { name: i.client_company_name, country: i.client_country,
      addressL1: `${street}, ${i.client_post_code} ${i.client_city}`, ...(i.client_tax_code ? { nip: i.client_tax_code } : {}) },
    currency: i.currency, issueDate: i.invoice_date, number: i.number, saleDate: i.sale_date,
    lines: i.services.map((s: any) => ({ name: s.name, unit: s.unit, quantity: s.quantity,
      unitNet: gr(s.unit_net_price), net: gr(s.net_price), rate: s.tax_symbol === "np" ? "np I" : s.tax_symbol })),
    reverseCharge,
    notes: i.notes ? [{ key: "Uwagi", value: i.notes }] : [],
    payment: { due: i.payment_date, form: 6,
      // paid before the XML was made (1/07 went to KSeF on 07-28, paid 07-09)
      ...(i.paid_date && i.paid_date <= generatedAt.slice(0, 10) ? { paidOn: i.paid_date } : {}),
      account: String(i.bank_account).replace(/^PL/, ""), bankName: i.bank_name },
  };
}
