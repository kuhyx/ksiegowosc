// The made-up world the invoice route's tests share: a firm, a client, a provider invoice to copy, and a fake KSeF send.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { NS } from "@ksiegowosc/xml";
import type { sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { type InvoiceDeps, invoiceRoute } from "./invoice-route";

export const xsdFile = (dir: string, root: string) => {
  const f = join(dir, `${root}.xsd`);
  writeFileSync(f, `<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${NS}" ` +
    `elementFormDefault="qualified"><xs:element name="${root}"><xs:complexType><xs:sequence><xs:any minOccurs="0" ` +
    `maxOccurs="unbounded" processContents="skip"/></xs:sequence><xs:anyAttribute processContents="skip"/></xs:complexType>` +
    `</xs:element></xs:schema>`);
  return f;
};

export const RAW = {
  number: "1/11/2026", currency: "PLN", client_company_name: "Acme Corp (fikcyjna)", client_street: "Main St", client_street_number: "1",
  client_flat_number: "", client_post_code: "10001", client_city: "New York", client_country: "US", client_tax_code: "",
  invoice_date: "2026-11-30", sale_date: "2026-11-30", payment_date: "2026-12-14", paid_date: "2026-12-02",
  notes: "Odwrotne obciążenie / Reverse charge", bank_account: "PL11111111111111111111111111", bank_name: "Bank Fikcyjny",
  services: [{ name: "Usługi (fikcyjne)", unit: "godz.", quantity: 1, unit_net_price: 100000, net_price: 100000, tax_symbol: "np" }],
};
export const COMPANY = { nip: "1111111111", name: "Firma Fikcyjna", country: "PL", addressL1: "ul. Zmyślona 1, 00-001 Warszawa" };
export const BODY = { from: "1/11/2026", issued: "2026-12-10", sold: "2026-12-09", name: "Usługi (fikcyjne)", quantity: 2, unitNet: 150050, vat: "np" };
export const UPO = "<Potwierdzenie/>", KSEF = "1111111111-20261210-0123456789AB-CD";

export type Send = typeof sendInvoices;
export function world(o: { live?: boolean; invoices?: object[]; send?: Send; company?: object | null; token?: string | null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ks-inv-")), config = join(dir, "cfg"), share = join(dir, "share"), snap = join(dir, "snap");
  mkdirSync(config); mkdirSync(snap);
  writeFileSync(join(snap, "invoices.json"), JSON.stringify(o.invoices ?? [RAW]));
  if (o.company !== null) writeFileSync(join(config, "company.json"), JSON.stringify(o.company ?? COMPANY));
  if (o.live) writeFileSync(join(config, "live.json"), JSON.stringify({ ksef: { on: true, at: "2026-12-10T09:00:00.000Z" } }));
  if (o.token !== null) writeFileSync(join(config, "ksef-token"), `${o.token ?? "ref|tok"}\n`);
  const calls: { client: any; nip: string; cert: unknown; xml: string; number: string }[] = [], pdfs: { html: string; out: string }[] = [];
  const ok: Send = async (client, nip, cert, invs, opt) => {
    calls.push({ client, nip, cert, xml: invs[0]!.xml, number: invs[0]!.number });
    opt?.log?.(`invoice ${invs[0]!.number}: r sent (1 B, SHA-256 x)`);
    return { session: "s-1", sessionStatus: {} as never, invoices: [{ upo: UPO, upoFacts: { ksefNumber: KSEF } } as never] };
  };
  const w0 = { n: 0 };
  const d: InvoiceDeps = {
    load: async () => ({ snapshot: snap }), today: () => "2026-12-10", config, share,
    fetch: async () => { throw new Error("no network in tests"); }, send: o.send ?? ok,
    xsd: async () => xsdFile(dir, "Faktura"), render: (html, out) => { pdfs.push({ html, out }); writeFileSync(out, "%PDF"); },
    qr: (t) => `<svg>${t}</svg>`, now: () => new Date(Date.parse("2026-12-10T10:00:00.123Z") + w0.n++),
  };
  const app = new Hono();
  invoiceRoute(app, d);
  const post = async (body: unknown) => {
    const r = await app.request("/api/invoices", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { dir, d, app, post, calls, pdfs, share };
}
