// The server in the page: the real routes and tax code over the visitor's books (memfs.ts, IndexedDB). Nothing is sent.
import { Buffer } from "buffer";
import { join } from "node:path";
import { loadBooks, loadSettings, readJson } from "@ksiegowosc/provider-export/snapshot";
import { readContract } from "@ksiegowosc/provider-export/contract";
import { readFileSync } from "./memfs";
import { firmRoute } from "../src/firm-route";
import { createApp, type AppOpts, type Source } from "../src/app";
import type { Auth } from "../src/auth";
import { folders } from "./folders";
import * as books from "./books";
import { load, save } from "./disk";
import { panel } from "./panel";
import { cutFirm, cutSteps } from "./steps-cut";

const HOME = books.HOME;
const share = join(HOME, ".local/share/ksiegowosc"), cfg = join(HOME, ".config/ksiegowosc");
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });

export const src: Source = {
  today: () => today() as never,
  async load() {
    const dir = JSON.parse(readFileSync(join(cfg, "site.json"), "utf8")).snap as string;
    const settings = loadSettings(join(cfg, "tax.json"), dir);
    return {
      snapshot: dir, settings, books: await loadBooks(dir, settings.firmStart), account: readJson(dir, "account.json") as never,
      inf: { saf: readJson(dir, "jpk_files.json"), pit: readJson(dir, "pit_rows.json"), zus: readJson(dir, "zus_rows.json") },
    };
  },
};
// One person, one browser: no passkey, the page is signed in from the start.
export const auth: Auth = {
  assetLinks: () => {},
  guard: async (_c, next) => next(),
  routes: (app) => {
    app.get("/api/auth/status", (c) => c.json({ signedIn: true, passkeys: 1, canAddFirst: false, host: null }));
    app.post("/api/auth/logout", (c) => c.json({ ok: true }));
  },
} as Auth;
export const opts: AppOpts = {
  leaveConfirms: join(cfg, "gate.json"),
  checklist: join(cfg, "checklist.json"),
  files: folders(share),
  contract: () => readContract(join(cfg, "contract.json")),
  yearEnd: {
    config: cfg, manual: join(share, "provider-manual"), documents: join(share, "documents"), downloads: join(HOME, "Downloads"),
    pdf: () => {}, publicAde: () => null, mailAde: () => null,
    sentMail: () => {}, adeBox: () => undefined as never, adeCheck: undefined as never, send: undefined as never,
  },
};
// /api/pay asks Bun for `qrencode`; a browser has no Bun, so the pay list goes without QR codes.
export const noBun = { which: () => null };
(globalThis as any).Bun ??= noBun;

const app = createApp(src, auth, opts);
// "Moja firma" alone of what createApp adds with `official`: the rest of it asks offices.
firmRoute(app, { config: cfg, manual: join(share, "provider-manual"), load: () => src.load(), today: src.today });

export const ready = (async () => {
  await load();
  if (!books.hasBooks()) books.sample(today());
  await save();
})();

/** What the Flutter app calls in place of the network (lib/site/client_web.dart). */
async function fetchLocal(method: string, path: string, body: Uint8Array | null, type: string) {
  await ready;
  const res = await app.fetch(new Request(`http://localhost${path}`, {
    method, body: body && body.length ? (body as BodyInit) : undefined, headers: type ? { "content-type": type } : {},
  }));
  let out = new Uint8Array(await res.arrayBuffer());
  // The one refusal a visitor can meet: an own firm without its ZUS account.
  if (res.status === 409 && new TextDecoder().decode(out).includes("set zusAccount")) {
    out = new TextEncoder().encode(JSON.stringify({ error: "Dodaj rachunek ZUS w „Moje dane” → Firma, żeby zobaczyć przelewy." }));
  }
  // No PESEL or KSeF key is asked for here, and there is no office copy or tax.json to name as the source.
  if (res.ok && /^\/api\/(firm|pit36)(\?|$)/.test(path)) {
    const page = JSON.parse(new TextDecoder().decode(out));
    cutFirm(page);
    out = new TextEncoder().encode(JSON.stringify(page));
  }
  if (res.ok && /^\/api\/(plan|year-end|due\/steps)(\?|$)/.test(path)) {
    const list = JSON.parse(new TextDecoder().decode(out));
    cutSteps(list);
    out = new TextEncoder().encode(JSON.stringify(list));
  }
  await save();
  return { status: res.status, type: res.headers.get("content-type") ?? "", body: out };
}

(globalThis as any).Buffer = Buffer;
(globalThis as any).ksiegowoscFetch = fetchLocal;
void ready.then(() => panel(today));
