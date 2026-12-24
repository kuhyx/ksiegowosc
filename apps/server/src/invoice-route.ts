// "Wyślij do KSeF" on the app's Nowa faktura (docs/invoices.md). The buyer, the unit, the note and the bank come
// from the provider invoice it copies ("Wystaw podobną"); you give the two dates, the line and the net price.
// The switch (ksef-live.ts liveKsef, turned on only by `ksiegowosc go-live ksef`, by hand) picks where it goes:
//   off: the KSeF TEST host with a made-up seller and buyer, kept in invoice-test (nothing real, no number used);
//   on:  the real KSeF, our firm (company.json) to the client, the next number after the provider's and ours,
//        kept in invoices/<number> (invoice.xml, upo.xml, invoice.pdf).
// GET /api/invoices/ksef says which one is on, so the app can say it before it sends; POST /api/invoices/preview
// gives the PDF the client would get (marked PREVIEW, no KSeF number yet), and sends nothing. The preview is printed
// by a Chromium kept open (cdp.ts keptPrinter, started when the app's draft screen asks /ksef), so its picture comes in
// about 0.1 s, not the 1.7 s a fresh Chromium takes; when that one fails, the fresh one prints it.
import { readSnapshot } from "@ksiegowosc/provider-export/provider";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { nextInvoiceNumber, numberingProblems } from "@ksiegowosc/domain";
import { fa3FromProvider } from "@ksiegowosc/provider-export/fa3-from-provider";
import { type Fa3Invoice, buildFa3 } from "@ksiegowosc/xml";
import { KsefTestClient, sendInvoices } from "@ksiegowosc/xml/ksef-gate";
import { KSEF_QR_LIVE, type KsefClient, liveClient, liveKsef, readToken, tokenLogin } from "@ksiegowosc/xml/ksef-live";
import { invoiceQrLink, qrLabel } from "@ksiegowosc/xml/ksef-qr";
import { fakeNip, selfSignedCert } from "@ksiegowosc/xml/ksef-xades";
import { ensureFa3Xsd } from "@ksiegowosc/xml/xsd";
import { invoiceHtml, qrSvg, renderPdf } from "../../../tools/invoice/src/pdf";
import { invoiceCopy } from "./books-route";
import type { Printer } from "./cdp";
import { pdfPage } from "./files-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Draft { from: string; issued: string; sold: string; name: string; quantity: number; unitNet: number; vat: string }

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface InvoiceDeps {
  load: () => Promise<{ snapshot: string }>;
  today: () => string;
  /** ~/.config/ksiegowosc: company.json, live.json, ksef-token. */
  config: string;
  /** ~/.local/share/ksiegowosc: invoices/ (ours, real) and invoice-test/. */
  share: string;
  fetch?: Fetch;
  send?: typeof sendInvoices;
  xsd?: () => Promise<string>;
  render?: (html: string, out: string) => void;
  qr?: (text: string) => string;
  page?: (pdf: string) => Buffer | null;
  /** The kept Chromium for the preview (none: `render` prints it). */
  printer?: Printer;
  now?: () => Date;
}

/** A draft the app may fix: the message is for the person, in Polish. */
export class DraftError extends Error {}
const no = (m: string): never => { throw new DraftError(m); };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: unknown): s is string => typeof s === "string" && DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The app's body, checked; today: the issue day may not be later (KSeF refuses it). */
export function readDraft(b: any, today: string): Draft {
  if (!b || typeof b !== "object") no("Pusty formularz.");
  const d = { from: String(b.from ?? ""), issued: b.issued, sold: b.sold, name: String(b.name ?? "").trim(), quantity: b.quantity, unitNet: b.unitNet, vat: String(b.vat ?? "") };
  if (!d.from) no("Fakturę wystawisz na razie tylko jako podobną do wcześniejszej (Wystaw podobną).");
  if (!isDay(d.issued) || !isDay(d.sold)) no("Podaj datę wystawienia i datę sprzedaży (DD.MM.RRRR).");
  if (d.issued > today) no("Data wystawienia nie może być późniejsza niż dziś: KSeF jej nie przyjmie.");
  if (!d.name || d.name.length > 256) no("Podaj nazwę usługi (do 256 znaków).");
  if (typeof d.quantity !== "number" || !(d.quantity > 0) || d.quantity > 1e6) no("Podaj ilość większą od zera.");
  if (!Number.isInteger(d.unitNet) || d.unitNet <= 0) no("Podaj cenę netto większą od zera.");
  if (d.vat !== "np") no("Na razie tylko stawka „np.”: usługa dla firmy spoza Polski (odwrotne obciążenie).");
  return d as Draft;
}

const snapshotInvoices = (dir: string): unknown => (existsSync(join(dir, "invoices.json")) ? readSnapshot(join(dir, "invoices.json")) : []);
const readJson = (f: string): any => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);

/** Our seller from company.json; the bank there, or else the one on the copied invoice. */
function seller(config: string) {
  const c = readJson(join(config, "company.json")) ?? no("Brak ~/.config/ksiegowosc/company.json (dane firmy).");
  const { nip, name, country, addressL1 } = c;
  if (!/^\d{10}$/.test(String(nip)) || !name || !country || !addressL1) no("company.json: brak NIP, nazwy, kraju lub adresu firmy.");
  return { party: { nip: String(nip), name: String(name), country: String(country), addressL1: String(addressL1) }, bank: c };
}

/** The numbers used so far: the provider's and the ones sent from here. */
export function usedNumbers(snapshot: string, ours: string): string[] {
  const provider = (snapshotInvoices(snapshot) as any[]).map((i) => String(i.number));
  const here = existsSync(ours) ? readdirSync(ours).map((n) => n.replaceAll("_", "/")) : [];
  return [...provider, ...here];
}

/** The FA(3) invoice: the copied the provider one with the draft's dates, line, number and due day. */
export function draftInvoice(raw: any, d: Draft, number: string, party: Fa3Invoice["seller"], generatedAt: string): Fa3Invoice {
  const net = Math.round(d.unitNet * d.quantity);
  const i = { ...raw, currency: "PLN", number, invoice_date: d.issued, sale_date: d.sold, paid_date: null, payment_date: addDays(d.issued, invoiceCopy(raw).paymentDays),
    services: [{ name: d.name, unit: raw.services?.[0]?.unit || "szt.", quantity: d.quantity, unitNet: d.unitNet, netSum: net, vatMark: "np" }] };
  return { ...fa3FromProvider(i, party, generatedAt), systemInfo: "ksiegowosc" };
}

/** The made-up version for the TEST host: nothing real leaves the PC. */
export function testInvoice(inv: Fa3Invoice, nip: string): Fa3Invoice {
  return { ...inv, systemInfo: "ksiegowosc-test",
    seller: { nip, name: "Jan Testowy (fikcyjny)", country: "PL", addressL1: "ul. Testowa 1, 00-000 Miasto" },
    buyer: { name: "Test Buyer Ltd (fictitious)", country: "GB", addressL1: "1 Test St, London" },
    notes: [{ key: "Uwagi", value: "Faktura testowa, dane fikcyjne" }],
    payment: { ...inv.payment, account: "1".repeat(26), bankName: "Bank Testowy" } };
}

const save = (f: string, text: string) => writeFileSync(f, text, { mode: 0o600 });

async function schemaCheck(xml: string, xsd: () => Promise<string>) {
  const p = Bun.spawnSync(["xmllint", "--noout", "--nonet", "--schema", await xsd(), "-"], { stdin: Buffer.from(xml) });
  if (p.exitCode !== 0) throw new Error(`the invoice fails the FA(3) schema: ${p.stderr.toString().slice(0, 500)}`);
}

export interface Sent { number: string; ksef: string; live: boolean; folder: string; pdf: boolean; /** KOD I: KSeF's own page for the invoice. */ link: string }

/** The invoice the draft makes, checked against the FA(3) schema. To the TEST host it goes with made-up parties;
 *  a preview shows the real one (our firm when company.json has it) and is never sent. */
async function prepare(d: InvoiceDeps, body: unknown, preview: boolean) {
  const now = d.now?.() ?? new Date(), live = liveKsef(join(d.config, "live.json")).on;
  const draft = readDraft(body, d.today());
  const { snapshot } = await d.load();
  const raw = (snapshotInvoices(snapshot) as any[]).find((i) => i.number === draft.from) ?? no(`W biurze nie ma faktury ${draft.from}.`);
  if ((raw.currency || "PLN") !== "PLN") no("Na razie tylko faktury w PLN.");
  if (!raw.buyerCountry || raw.buyerCountry === "PL") no("Na razie tylko klienci spoza Polski (stawka np., odwrotne obciążenie).");
  const ours = join(d.share, "invoices"), used = usedNumbers(snapshot, ours), problems = numberingProblems(used);
  if (problems.length) no(`Najpierw popraw numerację: ${problems.join("; ")}`);
  const number = nextInvoiceNumber(used, draft.issued as never);
  const me = live || (preview && existsSync(join(d.config, "company.json"))) ? seller(d.config) : { party: { nip: fakeNip(), name: "", country: "PL", addressL1: "" }, bank: {} as any };
  const generatedAt = now.toISOString().replace(/\.\d+Z$/, "Z");
  let inv = draftInvoice(raw, draft, number, me.party, generatedAt);
  if (me.bank.bankAccount) inv.payment = { ...inv.payment, account: String(me.bank.bankAccount).replace(/^PL|\s/g, ""), bankName: String(me.bank.bankName ?? "") };
  if (!live && !preview) inv = testInvoice(inv, me.party.nip);
  const xml = buildFa3(inv);
  await schemaCheck(xml, d.xsd ?? ensureFa3Xsd);
  const phone = typeof me.bank.phone === "string" ? me.bank.phone : undefined;
  return { now, live, draft, number, inv, xml, phone };
}

const pdfOf = (d: InvoiceDeps, inv: Fa3Invoice, xml: string, live: boolean, label: string, phone?: string, preview = false) => {
  const link = invoiceQrLink(inv.seller.nip, inv.issueDate, xml, live ? KSEF_QR_LIVE : undefined);
  return invoiceHtml(inv, { link, label, svg: (d.qr ?? qrSvg)(link) }, { phone, preview });
};

/** The PDF the client would get, marked PREVIEW, with no KSeF number yet; png: its first page as a picture (JPEG),
 *  for the app. */
export async function previewPdf(d: InvoiceDeps, body: unknown, png = false): Promise<Buffer> {
  const p = await prepare(d, body, true);
  const dir = mkdtempSync(join(tmpdir(), "ks-preview-")), out = join(dir, "preview.pdf");
  try {
    const html = pdfOf(d, p.inv, p.xml, p.live, "nadany po wysłaniu / given once sent", p.phone, true);
    const kept = d.printer && (await d.printer.print(html).catch(() => null));
    if (kept) writeFileSync(out, kept);
    else (d.render ?? renderPdf)(html, out);
    return png ? (d.page ?? ((f: string) => pdfPage(f, 1)))(out) ?? no("Nie udało się narysować podglądu (pdftoppm).") : readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Builds, checks, sends and keeps one invoice. A KSeF that never got it, or refused it, frees the number again. */
export async function sendDraft(d: InvoiceDeps, body: unknown): Promise<Sent> {
  const { now, live, draft, number, inv, xml, phone } = await prepare(d, body, false);
  const token = live ? readToken(join(d.config, "ksef-token")) ?? no("Brak tokena KSeF: uruchom `ksiegowosc go-live ksef`.") : "";
  const client = live ? liveClient(join(d.config, "live.json"), d.fetch) : new KsefTestClient(d.fetch);
  const login = live ? (k: KsefTestClient) => tokenLogin(k as KsefClient, inv.seller.nip, token) : selfSignedCert(inv.seller.nip);
  const top = join(d.share, live ? "invoices" : "invoice-test");
  const folder = live ? number.replaceAll("/", "_") : `${draft.issued}-${number.replaceAll("/", "_")}-${now.getTime().toString(36)}`;
  const out = join(top, folder);
  mkdirSync(top, { recursive: true, mode: 0o700 });
  mkdirSync(out, { mode: 0o700 }); // throws if it is there: never two sends into one folder
  chmodSync(top, 0o700);
  save(join(out, "invoice.xml"), xml);
  let reached = false;
  const log = (m: string) => { if (/ sent \(/.test(m)) reached = true; };
  let r: Awaited<ReturnType<typeof sendInvoices>>;
  try {
    r = await (d.send ?? sendInvoices)(client, inv.seller.nip, login, [{ xml, number }], { log });
  } catch (e) {
    const m = (e as Error).message;
    if (!reached || m.startsWith("invoice refused")) {
      rmSync(out, { recursive: true, force: true });
      throw new Error(`KSeF nie przyjął faktury ${number} (numer wolny): ${m}`);
    }
    save(join(out, "error.txt"), `${now.toISOString()} ${m}\n`);
    throw new Error(`Faktura ${number} doszła do KSeF, ale nie mamy UPO: ${m}. Sprawdź ją w KSeF, zanim wyślesz ją jeszcze raz.`);
  }
  const sent = r.invoices[0]!, ksef = sent.upoFacts.ksefNumber;
  save(join(out, "upo.xml"), sent.upo);
  save(join(out, "invoice.json"), JSON.stringify({ number, ksef, live, issued: inv.issueDate, sold: inv.saleDate, buyer: inv.buyer.name,
    net: inv.lines[0]!.net, from: draft.from, session: r.session }, null, 2) + "\n");
  let pdf = true;
  try {
    (d.render ?? renderPdf)(pdfOf(d, inv, xml, live, qrLabel(ksef), phone), join(out, "invoice.pdf"));
  } catch {
    pdf = false; // the XML and the UPO are what count; Dokumenty firmy shows them
  }
  // KOD I: KSeF's own page for this invoice, the link under the PDF's QR.
  const link = invoiceQrLink(inv.seller.nip, inv.issueDate, xml, live ? KSEF_QR_LIVE : undefined);
  return { number, ksef, live, folder, pdf, link };
}

/** The two routes; one invoice at a time, so two taps never take the same number. */
export function invoiceRoute(app: Hono, d?: InvoiceDeps) {
  let busy = false;
  app.get("/api/invoices/ksef", (c) => {
    if (!d) return c.json({ error: "no invoices here" }, 503);
    d.printer?.warm(); // the draft screen is open: a preview may come
    const s = liveKsef(join(d.config, "live.json"));
    return c.json({ live: s.on, since: s.at ?? null });
  });
  app.post("/api/invoices/preview", async (c) => {
    if (!d) return c.json({ error: "no invoices here" }, 503);
    try {
      const png = c.req.query("png") === "1", pdf = await previewPdf(d, await c.req.json().catch(() => null), png);
      return new Response(new Uint8Array(pdf), { headers: { "content-type": png ? "image/jpeg" : "application/pdf", "cache-control": "no-store" } });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof DraftError ? 400 : 502);
    }
  });
  app.post("/api/invoices", async (c) => {
    if (!d) return c.json({ error: "no invoices here" }, 503);
    if (busy) return c.json({ error: "Poprzednia faktura jeszcze się wysyła." }, 409);
    busy = true;
    try {
      return c.json(await sendDraft(d, await c.req.json().catch(() => null)));
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof DraftError ? 400 : 502);
    } finally {
      busy = false;
    }
  });
}
