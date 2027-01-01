// The app's server, step 1: read-only JSON from the newest provider snapshot, the same sums as the CLI tools.
// It listens on 127.0.0.1 only; a reverse proxy publishes it for the phone. Every /api route needs a passkey session (auth.ts).
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import type { Auth } from "./auth";
import { serveWeb } from "./static";
import { type SideDeps, bankCallback } from "./bank-callback";
import { type Relink, bankLinkRoute } from "./bank-link-route";
import { formsRoute } from "./forms-route";
import { booksRoute } from "./books-route";
import { type NoteFiles, noteRoute, phoneRoute } from "./note-route";
import { balanceRoute } from "./balance-route";
import { type FileFolders, filesRoute } from "./files-route";
import { type LegalFiles, legalRoute } from "./legal-route";
import { type InvoiceDeps, invoiceRoute } from "./invoice-route";
import { type OfficialDeps, officialRoute } from "./official-route";
import { firmRoute } from "./firm-route";
import { type Pit36PdfDeps, pit36PdfRoute } from "./pit36-pdf";
import { pit36Route } from "./pit36-route";
import { pit36FiledRoute, pit36Stepper } from "./pit36-file";
import { accountantRoute } from "./accountant";
import { dueStepsRoute } from "./due-steps";
import type { JpkMailDeps } from "./jpk-mail";
import { remanentSignRoute } from "./remanent-route";
import { spisSendRoute } from "./remanent-send";
import { type GuidePicturesDeps, guidePicturesRoute } from "./guide-pictures";
import { type YearEndDeps, yearEndRoute } from "./year-end-route";
import { type FormWatch, formChangeRoute } from "./form-change";
import { type BankSwitchDeps, bankSwitchRoute } from "./bank-switch-route";
import { leaveRoute } from "./leave-route";
import { planRoute } from "./plan-route";
import type { Contract } from "@ksiegowosc/provider-export/contract";
import { type Answer, AskError, type Turn } from "./ask";
import type { IsoDate, Purchase, Sale } from "@ksiegowosc/domain";
import { draFor } from "@ksiegowosc/provider-export/dra";
import { type ProviderDues, dueRows, openRows } from "@ksiegowosc/provider-export/due";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import { type Confirmed, monthReport, readConfirmed, saveConfirmed } from "@ksiegowosc/provider-export/check";
import { type PayIds, payIds, transfers } from "@ksiegowosc/provider-export/pay";
import { taxMonth } from "@ksiegowosc/provider-export/taxes";
import { withQr } from "./qr";
import type { GatePoint, MonthCheck } from "@ksiegowosc/test-month/gate";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Books { sales: Sale[]; buys: Purchase[] }
export interface Data { snapshot: string; books: Books; inf: ProviderDues; account: any; settings: Settings }
export interface Source { load(): Promise<Data>; today(): IsoDate }

export interface AppOpts {
  web?: string;
  ask?: (q: string, history: Turn[]) => Promise<Answer>;
  /** The cutover gate (tools/test-month gate-cli.ts gateData). */
  gate?: (d: Data, today: IsoDate) => Promise<{ months: MonthCheck[]; points: GatePoint[] }>;
  /** gate.json, the days you noted by hand for "Odejście od biura" (leave-route.ts); none: that list is off. */
  leaveConfirms?: string;
  /** Where `check ... ok` keeps the days you confirmed a month (~/.config/ksiegowosc/checklist.json). */
  checklist?: string;
  /** The legal library the phone keeps a copy of (legal-route.ts); none: 404. */
  legal?: LegalFiles;
  /** The backup folder: the phone keeps a copy of the newest pack. */
  backups?: string;
  /** ~/.local/share/ksiegowosc/bank: where GET /bank/callback hands the bank's code to `bank link`. */
  bank?: string;
  /** The bank link renewed from the phone (tools/bank/src/relink.ts); none: GET /api/bank says not ready. */
  relink?: Relink;
  /** The side links, Revolut and PKO (GET /bank/KEY/start, side.ts); none: no route. */
  sides?: SideDeps[];
  /** The contract with the client (~/.config/ksiegowosc/contract.json): /api/forms takes its rates as the revenue, and the
   * PIT-36 preview and PDF take them for a month with no invoice yet. */
  contract?: () => Contract | undefined;
  /** ~/.local/share/ksiegowosc/note.json and phones.json: `remind`'s note and the phone keys that read it (note-route.ts). */
  notes?: NoteFiles;
  /** The firm's own files the app shows ("Dokumenty firmy"), and the folder the phone sends files to (files-route.ts). */
  files?: FileFolders;
  /** "Wyślij do KSeF": where the switch, the firm and the invoices are (invoice-route.ts); none: the route says 503. */
  invoices?: Omit<InvoiceDeps, "load" | "today">;
  /** "Sprawdź u źródła" by itself (official-route.ts): the white list and the JPK states; none: no route. */
  official?: Omit<OfficialDeps, "load" | "today">;
  /** Reads each new PIT-11 file into tax.json (pit11-sync.ts) before the PIT-36 preview and the year-end list. */
  pit11?: () => void;
  /** The PIT-36 on the MF's print forms (pit36-pdf.ts); none: no route. */
  pit36Pdf?: Omit<Pit36PdfDeps, "load" | "today" | "pit11" | "contract">;
  /** "Koniec roku" (year-end-route.ts); none: no route. */
  yearEnd?: Omit<YearEndDeps, "load" | "today" | "pit11">;
  /** CEIDG's answer to the change of the tax form (form-change.ts). */
  formWatch?: FormWatch;
  /** Your accountant's e-mail with the month's JPK (jpk-mail.ts); none: the steps say it is not here yet. */
  jpkMail?: JpkMailDeps;
  /** "Zmiana konta firmowego" (bank-switch-route.ts); none: no route. */
  bankSwitch?: BankSwitchDeps;
  /** The photos in the step-by-step guides (guide-pictures.ts). */
  guides?: GuidePicturesDeps;
}

const PACK = /^\d{8}T\d{6}Z\.tar\.zst\.age$/;
const KEY_COPY = "restore-line.age";
const RUN_KEPT_MS = 24 * 3600_000; // how long an answer waits for the phone that asked it

export function createApp(src: Source, auth: Auth, opts: AppOpts = {}): Hono {
  const app = new Hono();
  const load = () => src.load();
  auth.assetLinks(app); // before the page's catch-all
  if (opts.bank) bankCallback(app, opts.bank, undefined, opts.relink?.finish, opts.sides);
  if (opts.web) serveWeb(app, opts.web); // the built page + security headers, before the API
  // The phone's own key, not a session: before the guard. Its calendar list asks two routes behind the guard; what lets
  // that through is a random word that never leaves this process.
  const inside = randomBytes(32).toString("hex");
  noteRoute(app, opts.notes, (path) => app.request(path, { headers: { "x-inside": inside } }));
  app.use("/api/*", (c, next) => (c.req.header("x-inside") === inside ? next() : auth.guard(c, next)));
  auth.routes(app);
  app.get("/api/health", (c) => c.json({ ok: true, today: src.today() }));
  formsRoute(app, () => src.load(), src.today, opts.contract ?? (() => undefined));
  booksRoute(app, () => src.load(), src.today);
  pit36Route(app, { load: () => src.load(), today: src.today, pit11: opts.pit11, contract: opts.contract });
  const pdfDeps = opts.pit36Pdf && { ...opts.pit36Pdf, load: () => src.load(), today: src.today, pit11: opts.pit11, contract: opts.contract };
  if (pdfDeps) pit36PdfRoute(app, pdfDeps);
  // Our PIT-36 is the one filed: a step in Koniec roku and in Odejście od biura (pit36-file.ts).
  const pit36 = opts.yearEnd && pit36Stepper({ config: opts.yearEnd.config, documents: opts.yearEnd.documents, contract: opts.contract, pdf: pdfDeps });
  const firstYear = async () => Number((await src.load()).settings.firmStart.slice(0, 4));
  if (opts.yearEnd) pit36FiledRoute(app, { config: opts.yearEnd.config, today: src.today, ...(opts.leaveConfirms ? { gate: { file: opts.leaveConfirms, firstYear } } : {}) });
  if (opts.guides) guidePicturesRoute(app, opts.guides);
  if (opts.yearEnd) {
    yearEndRoute(app, { ...opts.yearEnd, load, today: src.today, pit11: opts.pit11, pit36 });
    remanentSignRoute(app, { ...opts.yearEnd, load, today: src.today });
    accountantRoute(app, { ...opts.yearEnd, today: src.today });
    if (opts.formWatch) formChangeRoute(app, opts.formWatch);
    spisSendRoute(app, { ...opts.yearEnd, load, today: src.today });
  }
  bankSwitchRoute(app, opts.bankSwitch && { load: () => src.load(), contract: opts.contract, ...opts.bankSwitch });
  const gateOf = opts.gate;
  leaveRoute(app, gateOf && opts.leaveConfirms ? {
    confirms: opts.leaveConfirms, today: src.today,
    facts: async () => {
      const d = await src.load(), today = src.today(), firstYear = Number(d.settings.firmStart.slice(0, 4));
      return { ...(await gateOf(d, today)), firstYear, pit36: pit36?.(d, firstYear, today) ?? undefined, draByAccountant: d.settings.draFiledBy === "accountant" };
    },
  } : undefined);
  planRoute(app, { today: src.today });
  phoneRoute(app, opts.notes);
  balanceRoute(app, opts.bank);
  bankLinkRoute(app, opts.relink);
  filesRoute(app, opts.files);
  invoiceRoute(app, opts.invoices && { ...opts.invoices, load: () => src.load(), today: src.today });
  if (opts.official) officialRoute(app, { ...opts.official, load: () => src.load(), today: src.today });
  if (opts.official) firmRoute(app, { config: opts.official.config, manual: opts.official.manual, load: () => src.load(), today: src.today });
  dueStepsRoute(app, { load, today: src.today, yearEnd: opts.yearEnd, jpk: opts.jpkMail, pit36 });
  // Start's "Podatki i ZUS": last month's ZUS, PIT and VAT, paid or by when, with the transfer once final.
  app.get("/api/taxes", async (c) => {
    const d = await src.load(), today = src.today();
    let ids: PayIds | null = null;
    try { ids = payIds(d.account, d.settings); } catch { /* the Przelewy tab says why */ }
    const m = taxMonth(dueRows(d.books, d.inf, d.settings, today, 60), d.inf, ids, today);
    return c.json({ today, ...m, items: m.items.map((i) => (i.transfer ? { ...i, transfer: withQr(i.transfer) } : i)) });
  });
  // Sums only: the XML holds the PESEL, so the CLI writes it to a private file instead.
  app.get("/api/dra/:month?", async (c) => {
    const d = await src.load();
    try {
      const r = draFor(d.books, d.inf.zus, d.account, d.settings, src.today(), c.req.param("month"));
      return c.json({ period: r.period, sums: r.sums, provider: r.provider ?? null });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
  // The transfers for the open dues: account, sum and the tax form fields, as `cli.ts pay` prints them.
  app.get("/api/pay", async (c) => {
    const d = await src.load(), today = src.today();
    const days = Number(c.req.query("days") ?? 45);
    if (!Number.isInteger(days) || days < 0 || days > 400) return c.json({ error: "days must be 0-400" }, 400);
    const rows = openRows(dueRows(d.books, d.inf, d.settings, today, days), today);
    try {
      const ids = payIds(d.account, d.settings);
      return c.json({ today, warnings: ids.warnings, transfers: transfers(rows, ids).map((t) => withQr(t)), diff: rows.some((r) => r.check === "DIFF") });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409);
    }
  });
  // A closed month's alerts and checklist (`cli.ts check`); POST .../ok records today as the day you confirmed it.
  const check = async (month: string | undefined, ok: boolean) => {
    const d = await src.load(), today = src.today();
    const rows = dueRows(d.books, d.inf, d.settings, today, 0);
    const before: Confirmed = opts.checklist ? readConfirmed(opts.checklist) : {};
    const r = monthReport(rows, today, before, month, ok);
    if (ok && opts.checklist) saveConfirmed(opts.checklist, r.confirmed);
    return r.report;
  };
  app.get("/api/check/:month?", async (c) => {
    try { return c.json(await check(c.req.param("month"), false)); } catch (e) { return c.json({ error: (e as Error).message }, 400); }
  });
  app.post("/api/check/:month/ok", async (c) => {
    if (!opts.checklist) return c.json({ error: "no checklist file" }, 503);
    try { return c.json(await check(c.req.param("month"), true)); } catch (e) { return c.json({ error: (e as Error).message }, 400); }
  });
  app.get("/api/gate", async (c) => {
    if (!opts.gate) return c.json({ error: "the gate is off" }, 503);
    return c.json(await opts.gate(await src.load(), src.today()));
  });
  legalRoute(app, opts.legal);
  // The tax agent (ask.ts): { question, history?: [{ q, a }], id? } -> { answer, tools, model }.
  // id: the phone's own (a ULID). The same id again joins the run or gets its answer, so a question that went out twice
  // (the network broke, then the phone's queue) is answered once.
  const runs = new Map<string, { at: number; answer: Promise<Answer> }>();
  const once = (id: unknown, run: () => Promise<Answer>): Promise<Answer> => {
    if (typeof id !== "string" || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) return run();
    for (const [k, r] of runs) if (Date.now() - r.at > RUN_KEPT_MS) runs.delete(k);
    const known = runs.get(id);
    if (known) return known.answer;
    const answer = run();
    runs.set(id, { at: Date.now(), answer });
    answer.catch(() => runs.delete(id)); // a failed run may be asked again
    return answer;
  };
  app.post("/api/ask", async (c) => {
    const agent = opts.ask;
    if (!agent) return c.json({ error: "the agent is off" }, 503);
    const b = (await c.req.json().catch(() => ({}))) as { question?: unknown; history?: unknown; id?: unknown };
    const history = Array.isArray(b.history) ? (b.history as Turn[]).filter((t) => t && typeof t.q === "string" && typeof t.a === "string") : [];
    try {
      return c.json(await once(b.id, () => agent(String(b.question ?? ""), history)));
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof AskError ? e.status : 500);
    }
  });
  // The phone's copy of the backup (docs/backup.md). The packs are age-locked, so the phone holds no key.
  app.get("/api/backup", (c) => {
    const d = opts.backups;
    const name = d && existsSync(d) ? readdirSync(d).filter((n) => PACK.test(n)).sort().at(-1) : undefined;
    if (!d || !name) return c.json({ error: "no backup yet" }, 404);
    // keyCopy: the restore line locked with a passphrase (tools/backup/src/key-copy.ts); the phone keeps it too.
    return c.json({ name, size: statSync(join(d, name)).size, keyCopy: existsSync(join(d, KEY_COPY)) });
  });
  app.get("/api/backup/:name", (c) => {
    const name = c.req.param("name"), d = opts.backups;
    if (!d || !(PACK.test(name) || name === KEY_COPY) || !existsSync(join(d, name))) return c.json({ error: "no such pack" }, 404);
    return new Response(Bun.file(join(d, name)), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
  });
  return app;
}
