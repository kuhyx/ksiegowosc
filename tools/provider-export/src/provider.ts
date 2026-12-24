// The bookkeeping provider that keeps the real books until go-live. Everything that tells which one it is (name,
// hosts, API paths, scopes, field names) lives outside the repo, in ~/.config/ksiegowosc/provider.json; the tests
// (and a PC without that file) get made-up ones.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/** GET paths under `api`; "{id}", "{from}" and "{to}" are filled in by `apiPath`. A query may be part of a path. */
export const MADE_UP_PATHS = {
  account: "/firm", bankAccounts: "/accounts", clients: "/buyers", invoices: "/sales", invoice: "/sales/{id}",
  invoiceXml: "/sales/{id}/xml", invoicePdf: "/sales/{id}/print", corrections: "/fixes", correctionPdf: "/fixes/{id}/print",
  costs: "/buys", cost: "/buys/{id}", books: "/ledger", book: "/ledger/{id}", pit: "/pit", pitOne: "/pit/{id}",
  vat: "/vat", vatOne: "/vat/{id}", zus: "/zus", zusOne: "/zus/{id}", jpk: "/jpk", jpkOne: "/jpk/{id}",
  vatSummary: "/vat-summary", vatEu: "/vat-abroad",
  ksefCosts: "/ksef/in?since={from}&until={to}", ksefCost: "/ksef/in/{id}",
  ksefIncomes: "/ksef/out?since={from}&until={to}", ksefIncome: "/ksef/out/{id}",
};

/** A scope of the API key and the GET that tells whether the key has it. */
export interface Probe { scope: string; path: keyof typeof MADE_UP_PATHS; needed: boolean; paged?: boolean }

export interface Provider {
  /** The name to look for in a bank's name, as the firm's account must outlive the provider. */
  name: string;
  /** The read-only API, ending in its version ("https://api.example/v1"). */
  api: string;
  /** The header that carries the API key. */
  keyHeader: string;
  /** The web app, where you sign in. */
  app: string;
  /** The help pages: an article's id goes at the end. */
  help: string;
  paths: typeof MADE_UP_PATHS;
  /** One per read scope; `paged` for a list. */
  probes: Probe[];
  /** Query flags that make a GET change something: the client refuses them. */
  forbiddenParams: string[];
  /** The web app's document store: its menu name and its folders. */
  documents: { menu: string; folders: string[] };
  /** The transfer proofs there: their folder, and a pattern for the names of a year (YYYY or YY), of ZUS and PIT-5 (with the
   *  month as the group) and of the office's fee. */
  proofs: { folder: string; year: string; zus: string; pit: string; fee: string };
  /** Their field (or list) name → ours, applied to each answer and to each snapshot file read. */
  fields: Record<string, string>;
  /** The same for a text value the code compares. */
  values: Record<string, string>;
  /** Our snapshot file name → the name an older snapshot has on disk. */
  oldFiles: Record<string, string>;
}

export const MADE_UP: Provider = {
  name: "provider",
  api: "https://api.provider.example/v1",
  keyHeader: "X-Api-Key",
  app: "https://app.provider.example",
  help: "https://help.provider.example/articles/",
  paths: MADE_UP_PATHS,
  probes: [
    { scope: "read:sales", path: "invoices", needed: true, paged: true },
    { scope: "read:buys", path: "costs", needed: true, paged: true },
    { scope: "read:taxes", path: "pit", needed: true, paged: true },
    { scope: "read:firm", path: "account", needed: true },
    { scope: "read:banks", path: "bankAccounts", needed: false, paged: true },
  ],
  forbiddenParams: ["change"],
  documents: { menu: "Pliki", folders: ["Urzędy", "Potwierdzenia", "Inne"] },
  proofs: { folder: "Potwierdzenia", year: "YYYY", zus: "^zus-YYYY-(\\d\\d)", pit: "^pit-YYYY-(\\d\\d)", fee: "^biuro-" },
  fields: {},
  values: {},
  oldFiles: {},
};

/** The provider in `file`, each missing field (and path) made up; all made up when there is no file. */
export function readProvider(file: string): Provider {
  if (!file || !existsSync(file)) return MADE_UP;
  const mine = JSON.parse(readFileSync(file, "utf8")) as Partial<Provider>;
  return { ...MADE_UP, ...mine, paths: { ...MADE_UP.paths, ...mine.paths } };
}

/** Under `bun test` always the made-up one, so no test depends on this PC. */
export const PROVIDER_FILE = process.env.NODE_ENV === "test" ? "" : join(homedir(), ".config/ksiegowosc/provider.json");
export const PROVIDER = readProvider(PROVIDER_FILE);

/** The help article `id`. */
export const helpPage = (id: string): string => PROVIDER.help + id;

/** The path `name` with its "{…}" filled in from `parts`. */
export const apiPath = (name: keyof typeof MADE_UP_PATHS, parts: Record<string, unknown> = {}): string =>
  PROVIDER.paths[name].replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String(parts[k])));

/** `data` with the provider's field names and values turned into ours; our own names pass unchanged. */
export function toOurs<T = unknown>(data: unknown, p: Pick<Provider, "fields" | "values"> = PROVIDER): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [Object.hasOwn(p.fields, k) ? p.fields[k]! : k, walk(x)]));
    }
    return typeof v === "string" && Object.hasOwn(p.values, v) ? p.values[v]! : v;
  };
  return walk(data) as T;
}

/** The snapshot file `file`, or the one an older snapshot holds under its old name. */
export function snapshotFile(file: string, p: Pick<Provider, "oldFiles"> = PROVIDER): string {
  const old = p.oldFiles[basename(file)];
  return !existsSync(file) && old && existsSync(join(dirname(file), old)) ? join(dirname(file), old) : file;
}

/** A snapshot file, old or new, under our names. */
export const readSnapshot = <T = any>(file: string, p: Provider = PROVIDER): T => // eslint-disable-line @typescript-eslint/no-explicit-any
  toOurs<T>(JSON.parse(readFileSync(snapshotFile(file, p), "utf8")), p);
