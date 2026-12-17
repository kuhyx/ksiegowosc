// Turns the provider snapshot records (invoices.json, costs.json) into our domain types.
// Used by snapshot.ts, jpk-year.ts and simulate.ts; later by the one-off import. Its tests use made-up books only.
import { type IsoDate, type KsefState, type Party, type Purchase, type Sale, gr, toPln } from "@ksiegowosc/domain";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** "8506553500-20260728-AB12CD340000-7F" -> "2026-07-28" (the day KSeF gave the number). */
export function ksefDate(n: string): IsoDate {
  const m = /^\d{10}-(\d{4})(\d{2})(\d{2})-/.exec(n);
  if (!m) throw new SyntaxError(`not a KSeF number: ${n}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Splits "IE7509203XO" into country IE + number; a bare Polish NIP stays PL. */
export function party(name: string, country: string, taxCode: string | null | undefined): Party {
  const t = (taxCode ?? "").replace(/[\s-]/g, "");
  if (!t) return { name, country };
  const m = /^([A-Z]{2})(.+)$/.exec(t);
  return m ? { name, country: m[1]!, taxId: m[2]! } : { name, country, taxId: t };
}

export function saleFromProvider(i: any): Sale {
  if (i.currency !== "PLN") throw new Error(`${i.number}: only PLN sales so far`);
  if (i.tax_price !== 0 || !i.services.every((s: any) => s.tax_symbol === "np")) {
    throw new Error(`${i.number}: only np sales so far`);
  }
  let ksef: KsefState = { mode: "outside" };
  if (i.ksef_number) {
    const assignedOn = ksefDate(i.ksef_number);
    // Sent to KSeF on a later day than issued: the invoice itself went out of KSeF (e.g. as a PDF).
    ksef = { mode: assignedOn === i.invoice_date ? "ksef" : "outside", number: i.ksef_number, assignedOn };
  }
  return {
    number: i.number, issueDate: i.invoice_date, workEnd: i.sale_date, kind: "np-28b", net: gr(i.net_price),
    buyer: party(i.client_company_name || `${i.client_first_name} ${i.client_last_name}`, i.client_country, i.client_tax_code),
    ksef,
  };
}

/**
 * rates: NBP mid rates for foreign-currency costs, by cost number (the API does not carry them).
 * ksef: KSeF numbers for costs fetched from KSeF, by cost number (the list API does not carry them).
 */
export function purchaseFromProvider(c: any, rates: Record<string, string>, ksef: Record<string, string> = {}): Purchase {
  const seller = party(c.seller_name, "PL", c.seller_tax_code);
  const base = { number: c.number, issueDate: c.issue_date, receivedOn: c.received_date ?? c.issue_date, seller };
  const k = ksef[c.number];
  const ksefState: KsefState = c.source === "ksef"
    ? { mode: "ksef", number: k ?? `unknown-${c.number}`, assignedOn: k ? ksefDate(k) : c.issue_date }
    : { mode: "outside" };
  if (c.currency === "PLN") {
    if (seller.country !== "PL") throw new Error(`${c.number}: foreign seller billing in PLN not supported yet`);
    return { ...base, ksef: ksefState, kind: "domestic", net: gr(c.net_price), vat: gr(c.tax_price) };
  }
  const rate = rates[c.number];
  if (!rate) throw new Error(`${c.number}: need the NBP rate for ${c.currency}`);
  if (c.tax_price !== 0) throw new Error(`${c.number}: a foreign invoice with VAT is not an import`);
  // A subscription paid by card on the invoice day: paid before the service, so that day is the tax point.
  return { ...base, ksef: ksefState, kind: "import-28b", net: toPln(c.net_price, rate), rate: 23, taxPoint: c.issue_date };
}
