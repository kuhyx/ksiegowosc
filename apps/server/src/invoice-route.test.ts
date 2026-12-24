// "Wyślij do KSeF" with a fake send: no network, made-up firm and client, all files in a temp dir.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { readDraft, invoiceRoute, usedNumbers } from "./invoice-route";
import { BODY, COMPANY, KSEF, RAW, type Send, UPO, world, xsdFile } from "./invoice-world";

test("readDraft: each thing the app must fix, in Polish; a good draft passes", () => {
  const bad: [unknown, RegExp][] = [
    [null, /Pusty/], [{ ...BODY, from: "" }, /podobną/], [{ ...BODY, issued: "10.12.2026" }, /DD\.MM/],
    [{ ...BODY, sold: "2026-02-30" }, /DD\.MM/], [{ ...BODY, issued: "2026-12-11" }, /późniejsza/], [{ ...BODY, name: " " }, /nazwę/],
    [{ ...BODY, name: "x".repeat(257) }, /nazwę/], [{ ...BODY, quantity: "1" }, /ilość/], [{ ...BODY, quantity: 0 }, /ilość/],
    [{ ...BODY, quantity: 2e6 }, /ilość/], [{ ...BODY, unitNet: 1.5 }, /cenę/], [{ ...BODY, unitNet: 0 }, /cenę/], [{ ...BODY, vat: "23" }, /np\./],
    [{ ...BODY, vat: undefined }, /np\./], [{ ...BODY, from: undefined }, /podobną/], [{ ...BODY, name: undefined }, /nazwę/],
  ];
  for (const [b, m] of bad) expect(() => readDraft(b, "2026-12-10")).toThrow(m);
  expect(readDraft(BODY, "2026-12-10")).toEqual(BODY);
});

test("usedNumbers: the provider's and ours; none when the files are missing", () => {
  const w = world();
  expect(usedNumbers(join(w.dir, "none"), join(w.dir, "none"))).toEqual([]);
  mkdirSync(join(w.share, "invoices", "1_12_2026"), { recursive: true });
  expect(usedNumbers(join(w.dir, "snap"), join(w.share, "invoices"))).toEqual(["1/11/2026", "1/12/2026"]);
});

test("off: the TEST host, made-up seller and buyer, kept in invoice-test; no real number used", async () => {
  const w = world();
  expect(await (await w.app.request("/api/invoices/ksef")).json()).toEqual({ live: false, since: null });
  const r = await w.post(BODY);
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ number: "1/12/2026", ksef: KSEF, live: false, pdf: true });
  const c = w.calls[0]!;
  expect(c.client.live).toBe(false);
  expect(c.cert).toHaveProperty("certPem"); // the self-signed TEST cert, not a token
  expect(c.xml).toContain("Test Buyer Ltd (fictitious)");
  expect(c.xml).toContain("1".repeat(26));
  for (const real of ["Example Client", "Firma Fikcyjna", `<tns:NIP>${COMPANY.nip}`, "Bank Fikcyjny"]) expect(c.xml).not.toContain(real);
  expect(c.xml).toContain("<tns:P_11>3001</tns:P_11>"); // 2 x 1500,50 zł
  expect(c.xml).toContain("<tns:P_8A>godz.</tns:P_8A>");
  expect(c.xml).toContain("<tns:Termin>2026-12-24</tns:Termin>"); // the copied 14 days
  const out = join(w.share, "invoice-test", r.json.folder);
  expect(readdirSync(out).sort()).toEqual(["invoice.json", "invoice.pdf", "invoice.xml", "upo.xml"]);
  expect(statSync(join(out, "invoice.xml")).mode & 0o777).toBe(0o600);
  expect(existsSync(join(w.share, "invoices"))).toBe(false);
  expect(w.pdfs[0]!.html).toContain(`qr-test.${["ksef", "mf", "gov", "pl"].join(".")}/invoice/${c.nip}/10-12-2026/`);
  expect(w.pdfs[0]!.html).toContain(r.json.link); // the app's "Sprawdź w KSeF" = the PDF's QR
});

test("on: the real KSeF by token, our firm to the client, the next number, kept in invoices/<n>", async () => {
  const w = world({ live: true, invoices: [RAW, { number: "1/12/2026" }] });
  expect(await (await w.app.request("/api/invoices/ksef")).json()).toEqual({ live: true, since: "2026-12-10T09:00:00.000Z" });
  const r = await w.post(BODY);
  expect(r.json).toMatchObject({ number: "2/12/2026", live: true, folder: "2_12_2026" });
  expect(r.json.link).toStartWith(`https://qr.${["ksef", "mf", "gov", "pl"].join(".")}/invoice/${COMPANY.nip}/10-12-2026/`);
  const c = w.calls[0]!;
  expect(c.client.live).toBe(true);
  expect(c.nip).toBe(COMPANY.nip);
  for (const real of ["Example Client Ltd", "Firma Fikcyjna", "11111111111111111111111111", "Bank Fikcyjny", "<tns:SystemInfo>ksiegowosc</tns:SystemInfo>",
    "<tns:Klucz>Uwagi</tns:Klucz><tns:Wartosc>Odwrotne obciążenie / Reverse charge</tns:Wartosc>", "<tns:P_18>1</tns:P_18>"]) expect(c.xml).toContain(real);
  expect(c.xml).not.toContain("Zaplacono"); // the copied invoice's paid day stays behind
  // The login is the token one, on the live host only.
  await expect((c.cert as (k: unknown) => Promise<string>)(c.client)).rejects.toThrow(/no network/);
  const out = join(w.share, "invoices", "2_12_2026");
  expect(JSON.parse(readFileSync(join(out, "invoice.json"), "utf8"))).toMatchObject({ number: "2/12/2026", ksef: KSEF, live: true, from: "1/11/2026", net: 300100 });
  expect(w.pdfs[0]!.html).toContain(`https://qr.${["ksef", "mf", "gov", "pl"].join(".")}/invoice/1111111111/10-12-2026/`);
  // The next one takes the next number, ours counted too.
  expect((await w.post(BODY)).json.number).toBe("3/12/2026");
});

test("on: company.json's bank wins over the copied one; a failed PDF still sends", async () => {
  const w = world({ live: true, company: { ...COMPANY, bankAccount: "PL 2222 2222 2222 2222 2222 2222 22", bankName: "Nowy Bank" } });
  w.d.render = () => { throw new Error("no chromium"); };
  const r = await w.post(BODY);
  expect(r.json.pdf).toBe(false);
  expect(w.calls[0]!.xml).toContain("<tns:NrRB>22222222222222222222222222</tns:NrRB><tns:NazwaBanku>Nowy Bank</tns:NazwaBanku>");
  const w2 = world({ live: true, company: { ...COMPANY, bankAccount: "22", bankName: undefined } });
  await w2.post(BODY);
  expect(w2.calls[0]!.xml).toContain("<tns:NazwaBanku></tns:NazwaBanku>");
});

test("refusals before anything is sent: 400, no folder", async () => {
  const cases: [Parameters<typeof world>[0], unknown, RegExp][] = [
    [{}, "{bad", /Pusty/],
    [{}, { ...BODY, from: "9/09/2026" }, /nie ma faktury 9\/09\/2026/],
    [{ invoices: [{ ...RAW, currency: "EUR" }] }, BODY, /PLN/],
    [{ invoices: [{ ...RAW, buyerCountry: "PL" }] }, BODY, /spoza Polski/],
    [{ invoices: [{ ...RAW, buyerCountry: "" }] }, BODY, /spoza Polski/],
    [{ invoices: [RAW, { number: "3/12/2026" }] }, BODY, /numerację: 2026-12: gap/],
    [{ live: true, company: null }, BODY, /company\.json/],
    [{ live: true, company: { ...COMPANY, nip: "12" } }, BODY, /brak NIP/],
    [{ live: true, token: null }, BODY, /go-live ksef/],
    [{ live: true, token: "" }, BODY, /go-live ksef/],
  ];
  for (const [o, body, m] of cases) {
    const w = world(o);
    const r = await w.post(body);
    expect([r.status, r.json.error]).toEqual([400, expect.stringMatching(m)]);
    expect(w.calls).toEqual([]);
    expect(existsSync(join(w.share, "invoices"))).toBe(false);
  }
  const noCurrency = world({ invoices: [{ ...RAW, currency: undefined }] });
  expect((await noCurrency.post(BODY)).status).toBe(200);
});

test("the schema check; a number kept here counts as used", async () => {
  const w = world({ live: true });
  w.d.xsd = async () => xsdFile(w.dir, "Other");
  const r = await w.post(BODY);
  expect([r.status, r.json.error]).toEqual([502, expect.stringContaining("FA(3) schema")]);
  const t = world({ live: true });
  mkdirSync(join(t.share, "invoices", "1_12_2026"), { recursive: true });
  expect((await t.post(BODY)).json.number).toBe("2/12/2026"); // ours count
});

test("a send that fails: before KSeF got it or refused it frees the number; after, the folder stays with error.txt", async () => {
  const before: Send = async () => { throw new Error("login failed: 450"); };
  const refused: Send = async (_c, _n, _k, invs, o) => { o?.log?.(`invoice ${invs[0]!.number}: r sent (1 B)`); throw new Error("invoice refused: 1/12/2026: 450"); };
  for (const send of [before, refused]) {
    const w = world({ live: true, send });
    const r = await w.post(BODY);
    expect([r.status, r.json.error]).toEqual([502, expect.stringContaining("(numer wolny)")]);
    expect(readdirSync(join(w.share, "invoices"))).toEqual([]);
  }
  const after: Send = async (_c, _n, _k, invs, o) => { o?.log?.(`invoice ${invs[0]!.number}: r sent (1 B)`); throw new Error("invoice UPO: HTTP 500"); };
  const w = world({ live: true, send: after });
  const r = await w.post(BODY);
  expect(r.json.error).toContain("doszła do KSeF, ale nie mamy UPO");
  expect(readFileSync(join(w.share, "invoices", "1_12_2026", "error.txt"), "utf8")).toContain("HTTP 500");
  expect((await w.post(BODY)).json.number).toBeUndefined();
  expect(readdirSync(join(w.share, "invoices")).sort()).toEqual(["1_12_2026", "2_12_2026"]); // never the same number twice
});

test("one at a time: a second tap while one is sending gets 409", async () => {
  let release: (() => void) | null = null;
  const slow: Send = async (...a) => { if (!release) await new Promise<void>((r) => { release = r; }); return (world().d.send as Send)(...a); };
  const w = world({ send: slow });
  const first = w.post(BODY);
  while (!release) await Bun.sleep(5);
  const second = await w.post(BODY);
  expect([second.status, second.json.error]).toEqual([409, expect.stringContaining("jeszcze się wysyła")]);
  (release as unknown as () => void)();
  expect((await first).status).toBe(200);
  expect((await w.post(BODY)).status).toBe(200);
});

test("no invoice setup: both routes say 503", async () => {
  const app = new Hono();
  invoiceRoute(app);
  expect((await app.request("/api/invoices/ksef")).status).toBe(503);
  expect((await app.request("/api/invoices", { method: "POST", body: "{}" })).status).toBe(503);
});
