// The bookkeeping provider that keeps the real books until go-live. Its name and hosts live outside the
// repo, in ~/.config/ksiegowosc/provider.json; the tests (and a PC without that file) get made-up ones.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Provider {
  /** The name to look for in a bank's name, as the firm's account must outlive the provider. */
  name: string;
  /** The read-only API, ending in its version ("https://api.example/v3"). */
  api: string;
  /** The header that carries the API key. */
  keyHeader: string;
  /** The web app, where you sign in. */
  app: string;
  /** The help pages: an article's id goes at the end. */
  help: string;
}

export const MADE_UP: Provider = {
  name: "provider",
  api: "https://api.provider.example/v3",
  keyHeader: "X-Api-Key",
  app: "https://app.provider.example",
  help: "https://help.provider.example/articles/",
};

/** The provider in `file`, each missing field made up; all made up when there is no file. */
export function readProvider(file: string): Provider {
  if (!file || !existsSync(file)) return MADE_UP;
  return { ...MADE_UP, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<Provider>) };
}

/** Under `bun test` always the made-up one, so no test depends on this PC. */
export const PROVIDER_FILE = process.env.NODE_ENV === "test" ? "" : join(homedir(), ".config/ksiegowosc/provider.json");
export const PROVIDER = readProvider(PROVIDER_FILE);

/** The help article `id`. */
export const helpPage = (id: string): string => PROVIDER.help + id;
