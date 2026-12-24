// Turns a provider invoice (invoices-full.json) into our FA(3) input. The test-month run uses it;
// its tests use made-up invoices only (tools/test-month/src/month.test.ts, gate-cli.test.ts).
import { gr } from "@ksiegowosc/domain";
import type { Fa3Invoice, Party } from "@ksiegowosc/xml";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** seller: our firm as company.json holds it. reverseCharge: P_18. */
export function fa3FromProvider(i: any, seller: Party & { nip: string }, generatedAt: string, reverseCharge = true): Fa3Invoice {
  const street = [i.buyerStreet, [i.buyerHouse, i.buyerFlat].filter(Boolean).join("/")].join(" ");
  return {
    generatedAt, systemInfo: "Provider", seller,
    buyer: { name: i.buyerFirm, country: i.buyerCountry,
      addressL1: `${street}, ${i.buyerZip} ${i.buyerCity}`, ...(i.buyerTaxNo ? { nip: i.buyerTaxNo } : {}) },
    currency: i.currency, issueDate: i.invoice_date, number: i.number, saleDate: i.sale_date,
    lines: i.services.map((s: any) => ({ name: s.name, unit: s.unit, quantity: s.quantity,
      unitNet: gr(s.unitNet), net: gr(s.netSum), rate: s.vatMark === "np" ? "np I" : s.vatMark })),
    reverseCharge,
    notes: i.notes ? [{ key: "Uwagi", value: i.notes }] : [],
    payment: { due: i.payment_date, form: 6,
      // paid before the XML was made
      ...(i.paid_date && i.paid_date <= generatedAt.slice(0, 10) ? { paidOn: i.paid_date } : {}),
      account: String(i.bank_account).replace(/^PL/, ""), bankName: i.bank_name },
  };
}
