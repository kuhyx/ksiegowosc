import { expect, test } from "bun:test";
import { gr } from "@ksiegowosc/domain";
import { buildFakeCostFa3 } from "./fa3-fake-cost";
import { type InvoiceMetadata, fetchCosts, listCostInvoices } from "./ksef-costs";
import { sha256b64 } from "./ksef-crypto";
import { KsefTestClient } from "./ksef-gate";

const US = "2222222222", S = "1111111111";
const num = (i: number) => `${S}-20261208-0100001AF62${i}-AF`;
const xmlOf = (i: number, net = 10000) => buildFakeCostFa3({ sellerNip: S, buyerNip: US, number: `FV ${i}/12/2026`,
  day: "2026-12-07", net: gr(net), generatedAt: "2026-12-07T10:00:00Z" });
const meta = (i: number, over: Partial<InvoiceMetadata> = {}): InvoiceMetadata => ({
  ksefNumber: num(i), invoiceNumber: `FV ${i}/12/2026`, issueDate: "2026-12-07", invoicingDate: "2026-12-08T09:00:00Z",
  permanentStorageDate: `2026-12-08T09:00:0${i}Z`, seller: { nip: S }, buyer: { identifier: { type: "Nip", value: US } },
  netAmount: 100, vatAmount: 23, grossAmount: 123, currency: "PLN", invoiceType: "Vat",
  formCode: { systemCode: "FA (3)", schemaVersion: "1-0E", value: "FA" }, invoiceHash: sha256b64(Buffer.from(xmlOf(i))), ...over,
});

/** Fake KSeF TEST server: pages of metadata as given, and the invoice files by KSeF number. */
function server(pages: { hasMore: boolean; isTruncated: boolean; invoices: InvoiceMetadata[] }[], files: Record<string, string>) {
  const asks: { offset: string | null; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  let n = 0;
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    expect(u.hostname).toBe("api-test.ksef.mf.gov.pl");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    if (u.pathname === "/v2/invoices/query/metadata") {
      expect(u.searchParams.get("sortOrder")).toBe("Asc");
      asks.push({ offset: u.searchParams.get("pageOffset"), body: JSON.parse(String(init!.body)) });
      return new Response(JSON.stringify(pages[n++]), { status: 200 });
    }
    const k = decodeURIComponent(u.pathname.replace("/v2/invoices/ksef/", ""));
    return files[k] ? new Response(files[k], { status: 200 }) : new Response("{}", { status: 404 });
  };
  return { client: new KsefTestClient(fetch), asks };
}

test("lists our cost invoices page by page, restarting on a truncated list", async () => {
  const { client, asks } = server([
    { hasMore: true, isTruncated: false, invoices: [meta(1)] },
    { hasMore: true, isTruncated: true, invoices: [meta(2)] },
    { hasMore: false, isTruncated: false, invoices: [meta(2), meta(3)] },
  ], {});
  const list = await listCostInvoices(client, "tok", "2026-12-01T00:00:00Z", "2026-12-31T23:59:59Z");
  expect(list.map((m) => m.ksefNumber)).toEqual([num(1), num(2), num(3)]);
  expect(asks.map((a) => a.offset)).toEqual(["0", "1", "0"]);
  expect(asks[0]!.body).toEqual({ subjectType: "Subject2",
    dateRange: { dateType: "PermanentStorage", from: "2026-12-01T00:00:00Z", to: "2026-12-31T23:59:59Z" } });
  expect(asks[2]!.body.dateRange.from).toBe("2026-12-08T09:00:02Z");
  await expect(listCostInvoices(client, "tok", "2026-01-01T00:00:00Z", "2026-12-31T00:00:00Z")).rejects.toThrow(/90 days/);
});

test("downloads, checks the hash and books what it safely can", async () => {
  const files = { [num(1)]: xmlOf(1), [num(2)]: xmlOf(2, 20000), [num(3)]: xmlOf(3) };
  const { client } = server([], files);
  const r = await fetchCosts(client, "tok", US, [meta(1),
    meta(2, { invoiceHash: sha256b64(Buffer.from(xmlOf(2, 20000))) }), meta(3, { buyer: { identifier: { type: "Nip", value: US } } })]);
  expect(r[0]!.purchase).toMatchObject({ number: "FV 1/12/2026", net: gr(10000), vat: gr(2300), receivedOn: "2026-12-08" });
  expect(r[0]!.problem).toBeUndefined();
  expect(r[1]!.purchase).toBeUndefined();
  expect(r[1]!.problem).toMatch(/differ: sums/);
  const bad = await fetchCosts(client, "tok", "9999999999", [meta(3)]);
  expect(bad[0]!.problem).toMatch(/buyer NIP/);
  await expect(fetchCosts(client, "tok", US, [meta(1, { invoiceHash: "x" })])).rejects.toThrow(/SHA-256/);
});

test("gives up on a list that never ends or a truncated list whose date does not move", async () => {
  let asks = 0;
  const endless = new KsefTestClient(async () => (asks++, Response.json({ hasMore: true, isTruncated: false, invoices: [] })));
  await expect(listCostInvoices(endless, "tok", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z")).rejects.toThrow(/too many pages/);
  expect(asks).toBe(1000);
  const stuck = server([{ hasMore: true, isTruncated: true, invoices: [] }], {}).client;
  await expect(listCostInvoices(stuck, "tok", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z")).rejects.toThrow(/did not move/);
});
