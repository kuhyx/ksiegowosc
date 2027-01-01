#!/usr/bin/env bun
// bun apps/server/src/main.ts  ->  http://127.0.0.1:8787 (local only): the API, and the Flutter web build from apps/app/build/web.
// A reverse proxy publishes it as https://books.example.com for the Android app (scripts/phone-setup.sh).
import { latestSnapshot, loadBooks, loadSettings, readJson, withSentJpk } from "@ksiegowosc/provider-export/snapshot";
import { homedir } from "node:os";
import { join } from "node:path";
import { openDb } from "@ksiegowosc/legal-rag/db";
import type { Database } from "bun:sqlite";
import { gateData } from "@ksiegowosc/test-month/gate-cli";
import { readContract } from "@ksiegowosc/provider-export/contract";
import { defaultIo } from "@ksiegowosc/bank/io";
import { SIDES, linkToken } from "@ksiegowosc/bank/side";
import { sideFinish, sideStart } from "@ksiegowosc/bank/side-link";
import { relinkFinish, relinkStart, relinkState } from "@ksiegowosc/bank/relink";
import { type AppOpts, createApp, type Source } from "./app";
import { ask, readKey } from "./ask";
import { askCli, findClaude } from "./ask-cli";
import { keptPrinter } from "./cdp";
import { takeShot } from "./guide-pictures";
import { gmailCli, mailAdeNow } from "./ade-mail";
import { readAdeBox } from "./ade-box";
import { adbOpen, adeChecker, runAdeCheck } from "./ade-box-check";
import { watchForm } from "./form-change";
import { pcNotify, teller, tellJpk, watchJpk } from "./jpk-watch";
import { gmailSend } from "./smtp";
import { refreshSent } from "./sent-mail";
import { publicAdeNow } from "./ceidg-public";
import { type AuthConfig, createAuth } from "./auth";
import { ksefUpoHtml } from "../../../tools/invoice/src/ksef-upo-pdf";
import { renderPdf } from "../../../tools/invoice/src/pdf";
import { upoHtml } from "../../../tools/jpk-gate/src/upo-pdf";
import { drukTools } from "./druk";
import type { FileFolders } from "./files-route";
import { syncPit11 } from "@ksiegowosc/provider-export/pit11-sync";
import { defaultDirs } from "@ksiegowosc/provider-export/pit11-cli";
import { pdfToText } from "@ksiegowosc/provider-export/pit-income-cli";

export const HOST = "127.0.0.1";
// The Android app's signing key (the release key in apps/app/android/key.properties): set KSIEGOWOSC_APP_CERT to its
// SHA-256 (the value here is a placeholder). Check: apksigner verify --print-certs app-release.apk
const APP_CERT = Array(32).fill("00").join(":");

type Serve = (o: { hostname: string; port: number; idleTimeout: number; fetch: (req: Request) => Response | Promise<Response> }) =>
  { hostname?: string; port?: number };

/** What the server reaches outside itself; tests pass a temp HOME and fakes. */
export interface MainDeps {
  env?: Record<string, string | undefined>;
  home?: string;
  serve?: Serve;
  log?: (line: string) => void;
  which?: (cmd: string) => string | null;
  ask?: typeof ask;
  askCli?: typeof askCli;
  gateData?: typeof gateData;
  /** The Chromium that opens the e-Doręczenia box (ade-box-check.ts), takes the guides' photos and prints the
   *  invoice preview (cdp.ts); none: Chromium's own binary. */
  chromium?: string;
}

/** The source, the passkey config and the app options, with every path under `home`. */
export function serverParts(deps: MainDeps = {}): { src: Source; auth: AuthConfig; opts: AppOpts } {
  const env = deps.env ?? process.env, home = deps.home ?? homedir(), now = () => new Date();
  const askApi = deps.ask ?? ask, viaCli = deps.askCli ?? askCli, gate = deps.gateData ?? gateData;
  const bankIo = () => ({ ...defaultIo(), home }); // the bank tool's own paths under the same home
  let legal: Database | undefined; // the tax agent's library, opened on the first question
  const src: Source = {
    today: () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }) as never,
    async load() {
      const dir = latestSnapshot(join(home, ".local/share/ksiegowosc/provider"));
      if (!dir) throw new Error("no snapshot: run `provider-export export` first");
      const settings = loadSettings(join(home, ".config/ksiegowosc/tax.json"), dir);
      return {
        snapshot: dir, settings, books: await loadBooks(dir, settings.firmStart), account: readJson(dir, "account.json"),
        inf: { saf: withSentJpk(readJson(dir, "jpk_files.json"), join(home, ".local/share/ksiegowosc/jpk-mail.json")), pit: readJson(dir, "pit_rows.json"), zus: readJson(dir, "zus_rows.json") },
      };
    },
  };
  const auth: AuthConfig = {
    file: env.KSIEGOWOSC_PASSKEYS || join(home, ".config/ksiegowosc/passkeys.json"),
    sessions: join(home, ".config/ksiegowosc/sessions.json"),
    publicHost: env.KSIEGOWOSC_PUBLIC_HOST ?? "books.example.com", // "" = this PC only
    localOrigins: [`http://localhost:${env.PORT ?? 8787}`],
    // This repo's own app, and a companion app that holds it as one of its two sides.
    android: { packages: ["com.kuhy.ksiegowosc_app", "com.kuhy.personal_finance"], certSha256: (env.KSIEGOWOSC_APP_CERT ?? APP_CERT).split(",") },
  };
  const opts: AppOpts = {
    web: join(import.meta.dir, "../../app/build/web"),
    gate: (d, today) => gate(d.snapshot, d.settings, today),
    leaveConfirms: join(home, ".config/ksiegowosc/gate.json"),
    checklist: join(home, ".config/ksiegowosc/checklist.json"),
    backups: join(home, "data/ksiegowosc-backups"),
    bank: join(home, ".local/share/ksiegowosc/bank"),
    sides: SIDES.map((b) => ({ key: b.key, name: b.name, token: () => linkToken(bankIo(), b), start: () => sideStart(bankIo(), b, "server"), finish: (code) => sideFinish(bankIo(), b, code) })),
    relink: { state: () => relinkState(bankIo()), start: () => relinkStart(bankIo()), finish: (code) => relinkFinish(bankIo(), code) },
    notes: { note: join(home, ".local/share/ksiegowosc/note.json"), phones: join(home, ".local/share/ksiegowosc/phones.json") },
    files: firmFolders(join(home, ".local/share/ksiegowosc")),
    legal: { lib: join(home, ".local/share/ksiegowosc/legal.db"), dir: join(home, ".cache/ksiegowosc/legal-copy") },
    invoices: { config: join(home, ".config/ksiegowosc"), share: join(home, ".local/share/ksiegowosc"), printer: keptPrinter({ chromium: deps.chromium }) },
    official: { manual: join(home, ".local/share/ksiegowosc/provider-manual"), config: join(home, ".config/ksiegowosc") },
    pit11: () => void syncPit11({ dirs: defaultDirs(home), settings: join(home, ".config/ksiegowosc/tax.json"), pdfToText }),
    yearEnd: { config: join(home, ".config/ksiegowosc"), manual: join(home, ".local/share/ksiegowosc/provider-manual"),
      documents: join(home, ".local/share/ksiegowosc/documents"), downloads: join(home, "Downloads"), pdf: renderPdf,
      publicAde: (nip, today) => publicAdeNow(join(home, ".local/share/ksiegowosc/ceidg-public.json"), nip, today),
      mailAde: (today, since) => mailAdeNow(join(home, ".local/share/ksiegowosc/ade-mail.json"), today, gmailCli(join(home, ".claude/scripts/gmail_mcp.py")), since),
      sentMail: (year) => void refreshSent(join(home, ".config/ksiegowosc"), year, gmailCli(join(home, ".claude/scripts/gmail_mcp.py"))),
      adeBox: () => readAdeBox(join(home, ".local/share/ksiegowosc/ade-box.json")),
      // The real binary, not a distribution's wrapper script. A fresh profile each time: a kept login does not
      // reliably open the box's letters, and gov.pl logins do not outlive the browser.
      adeCheck: adeChecker((ade, status) => runAdeCheck({ ade, documents: join(home, ".local/share/ksiegowosc/documents"),
        file: join(home, ".local/share/ksiegowosc/ade-box.json"), phone: adbOpen, status, now,
        page: { chromium: deps.chromium ?? "/usr/lib/chromium/chromium" } }), now),
      // The signed spis to the accountant from your Gmail (the app password gmail_mcp.py keeps).
      send: (m) => gmailSend(m, join(home, ".config/gmail-mcp/account.json")) },
    formWatch: { load: src.load, today: src.today, config: join(home, ".config/ksiegowosc"), gmail: gmailCli(join(home, ".claude/scripts/gmail_mcp.py")),
      send: (m) => gmailSend(m, join(home, ".config/gmail-mcp/account.json")),
      tell: teller({ note: join(home, ".local/share/ksiegowosc/note.json"), today: src.today, notify: pcNotify(deps.which) }) },
    pit36Pdf: { documents: join(home, ".local/share/ksiegowosc/documents"), druki: join(home, ".local/share/ksiegowosc/druki"),
      manual: join(home, ".local/share/ksiegowosc/provider-manual"), tools: drukTools(renderPdf),
      checkFile: join(home, ".local/share/ksiegowosc/druki/check.json") },
    jpkMail: { file: join(home, ".local/share/ksiegowosc/jpk-mail.json"), documents: join(home, ".local/share/ksiegowosc/documents"),
      downloads: join(home, "Downloads"), gmail: gmailCli(join(home, ".claude/scripts/gmail_mcp.py")),
      came: tellJpk({ note: join(home, ".local/share/ksiegowosc/note.json"), today: src.today, notify: pcNotify(deps.which) }) },
    bankSwitch: { io: bankIo },
    guides: { dir: join(home, ".local/share/ksiegowosc/guides"), warm: 6 * 3600 * 1000,
      shoot: (s) => takeShot(s, { chromium: deps.chromium }) },
    contract: () => readContract(join(home, ".config/ksiegowosc/contract.json")),
    // The agent runs on Claude Code if the CLI is here, unless
    // KSIEGOWOSC_AGENT=api picks the API key route (~/.config/ksiegowosc/anthropic_key).
    ask: (q, history) => {
      const claude = env.KSIEGOWOSC_AGENT === "api" ? undefined : findClaude(env, home, deps.which ?? Bun.which);
      return claude ? viaCli({ claude }, q, history)
        : askApi({ db: () => (legal ??= openDb(join(home, ".local/share/ksiegowosc/legal.db"))),
          key: () => readKey(join(home, ".config/ksiegowosc/anthropic_key")) }, q, history);
    },
  };
  return { src, auth, opts };
}

/** "Dokumenty firmy": what we keep that is of any use to read on the phone. The provider archive's newest run gives
 * the invoices, costs, e-invoices and KPiR; the DRA and JPK are the drafts made here (never sent). */
export function firmFolders(share: string): FileFolders {
  const arch = join(share, "provider-archive");
  return {
    shown: {
      firma: { label: "Firma", dir: join(share, "documents") },
      faktury: { label: "Sprzedaż", dir: arch, newest: "pdf", deep: true, only: [".pdf"] },
      koszty: { label: "Koszty", dir: arch, newest: "costs", deep: true, only: [".pdf"] },
      ksef: { label: "KSeF", dir: arch, newest: "ksef", deep: true, only: [".xml"] },
      kpir: { label: "KPiR", dir: arch, newest: "kpir", only: [".pdf"] },
      zus: { label: "Kopie", dir: join(share, "provider-manual"), deep: true },
      bank: { label: "Bank", dir: join(share, "bank") },
      dra: { label: "DRA", dir: join(share, "dra"), only: [".xml", ".pdf"] },
      upo: { label: "UPO", dir: join(share, "jpk-test"), deep: true, only: [".xml", ".pdf"], print: upoHtml },
      wystawione: { label: "Wystawione", dir: join(share, "invoices"), deep: true, only: [".xml", ".pdf"],
        print: ksefUpoHtml },
      ksefupo: { label: "Testowe", dir: join(share, "invoice-test"), deep: true, only: [".xml", ".pdf"],
        print: ksefUpoHtml },
      jpk: { label: "JPK", dir: join(share, "jpk-year"), only: [".xml"] },
      telefon: { label: "Telefon", dir: join(share, "documents/z-telefonu") },
    },
    upload: "telefon",
    pdf: renderPdf,
    warm: true,
  };
}

/** Builds the app and listens on 127.0.0.1 only. */
export function start(deps: MainDeps = {}): { hostname?: string; port?: number } {
  const env = deps.env ?? process.env;
  const { src, auth, opts } = serverParts(deps);
  const app = createApp(src, createAuth(auth), opts);
  // Bun cuts an answer that moves nothing for 10 s: a phone that paused for longer kept 9 of a 126 MB backup (2026-12-24).
  // No limit is safe here, since only this PC reaches the port. `server.timeout(req, 0)` does not help a Bun.file answer.
  const server = (deps.serve ?? (Bun.serve as unknown as Serve))({ hostname: HOST, port: Number(env.PORT ?? 8787), idleTimeout: 0, fetch: app.fetch });
  (deps.log ?? console.log)(`listening on http://${server.hostname}:${server.port} (local only)`);
  void watchJpk({ load: src.load, today: src.today, config: opts.yearEnd!.config, jpk: opts.jpkMail! });
  void watchForm(opts.formWatch!);
  return server;
}

if (import.meta.main) start();
