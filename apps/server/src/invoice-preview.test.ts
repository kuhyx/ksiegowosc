// "Podgląd PDF": the invoice the client would get, marked PREVIEW, as a PDF or as a JPEG for the app; nothing sent.
import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Hono } from "hono";
import { invoiceRoute } from "./invoice-route";
import { BODY, COMPANY, world } from "./invoice-world";

test("preview: the PDF the client would get, our firm and the client, marked PREVIEW; nothing sent or kept", async () => {
  for (const live of [false, true]) {
    const w = world({ live, company: { ...COMPANY, phone: "111 222 333" } });
    const r = await w.app.request("/api/invoices/preview", { method: "POST", body: JSON.stringify(BODY) });
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(await r.text()).toBe("%PDF");
    const html = w.pdfs[0]!.html;
    for (const t of ["PREVIEW", "No 1/12/2026", "Acme Corp (fikcyjna)", "Firma Fikcyjna", "Phone number: 111 222 333", "nadany po wysłaniu"]) expect(html).toContain(t);
    expect(html).toContain(live ? "https://qr." : "https://qr-test.");
    expect(w.calls).toEqual([]);
    expect(existsSync(w.share)).toBe(false);
  }
  // No company.json while off: the made-up seller; a bad draft: 400; a failed print: 502.
  const w = world({ company: null });
  await w.app.request("/api/invoices/preview", { method: "POST", body: JSON.stringify(BODY) });
  expect(w.pdfs[0]!.html).not.toContain("Phone number");
  expect((await w.app.request("/api/invoices/preview", { method: "POST", body: "{bad" })).status).toBe(400);
  w.d.render = () => { throw new Error("no chromium"); };
  const r = await w.app.request("/api/invoices/preview", { method: "POST", body: JSON.stringify(BODY) });
  expect([r.status, ((await r.json()) as any).error]).toEqual([502, "no chromium"]);
  w.d.render = (_h, out) => writeFileSync(out, "%PDF");
  w.d.page = (f) => (readFileSync(f, "utf8") === "%PDF" ? Buffer.from("PNG") : null);
  const png = await w.app.request("/api/invoices/preview?png=1", { method: "POST", body: JSON.stringify(BODY) });
  expect([png.status, png.headers.get("content-type"), await png.text()]).toEqual([200, "image/jpeg", "PNG"]);
  w.d.page = () => null;
  expect((await w.app.request("/api/invoices/preview?png=1", { method: "POST", body: JSON.stringify(BODY) })).status).toBe(400);
  delete w.d.page; // poppler's own: "%PDF" alone is no PDF, so no picture
  expect((await w.app.request("/api/invoices/preview?png=1", { method: "POST", body: JSON.stringify(BODY) })).status).toBe(400);

  // The kept Chromium prints it when there is one; when it fails, the fresh one does; /ksef starts it.
  const printed: string[] = [];
  let warmed = 0;
  w.d.printer = { print: async (html) => { printed.push(html); if (printed.length > 1) throw new Error("gone"); return Buffer.from("%PDF kept"); },
    warm: () => void warmed++, close: async () => {} };
  const kept = await w.app.request("/api/invoices/preview", { method: "POST", body: JSON.stringify(BODY) });
  expect(await kept.text()).toBe("%PDF kept");
  expect(printed[0]).toContain("PREVIEW");
  expect(await (await w.app.request("/api/invoices/preview", { method: "POST", body: JSON.stringify(BODY) })).text()).toBe("%PDF");
  expect(printed).toHaveLength(2); // the kept one failed; render's "%PDF" came instead
  await w.app.request("/api/invoices/ksef");
  expect(warmed).toBe(1);
  const none = new Hono();
  invoiceRoute(none);
  expect((await none.request("/api/invoices/preview", { method: "POST", body: "{}" })).status).toBe(503);
});
