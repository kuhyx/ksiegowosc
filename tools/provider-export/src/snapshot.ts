// Loads a provider snapshot (see export.ts) into domain types, and our settings from ~/.config/ksiegowosc.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { IsoDate, Purchase, Sale } from "@ksiegowosc/domain";
import { rateBefore } from "./nbp";
import { purchaseFromProvider, saleFromProvider } from "./to-domain";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const SNAPSHOTS = join(homedir(), ".local/share/ksiegowosc/provider");
export const SETTINGS = join(homedir(), ".config/ksiegowosc/tax.json");
const NBP_CACHE = join(homedir(), ".cache/ksiegowosc/nbp.json");

export interface Settings {
  taxOffice: string;
  /** The office name for letters, e.g. "Urzędu Skarbowego Warszawa-Mokotów". */
  taxOfficeName?: string;
  firmStart: IsoDate;
  sickness: boolean; // chorobowe on the ZUA
  /** Take the 3,600 zł cut in PIT-5, per tax year. Missing means no, like the provider (pit-skala.md). */
  cut: Record<string, boolean>;
  /** Who must send a PIT-11 for that tax year. */
  pit11From: Record<string, string>;
  /** PIT-11 sums per tax year, in zł (see pit36-dry.ts). */
  jobs: Record<string, any[]>;
  /** Your NRS from ZUS; when missing we take the one the provider holds (przelewy.md). */
  zusAccount?: string;
  /** NFZ branch for the ZUA; 07R (Mazowiecki) when missing. */
  nfz?: string;
  /** Your PESEL, for the DRA: the provider's API shows only its first 6 digits (dra-kedu.md). */
  pesel?: string;
  /** Paid into an IKZE per tax year, in zł, e.g. {"2026": "5000.00"}; "0" = no IKZE, no hint (rozliczenie-roczne.md). */
  ikze?: Record<string, string>;
  /** "accountant" when someone with a ZUS-PEL sends your DRA: `month` then only checks theirs (dra-kedu.md). */
  draFiledBy?: "accountant" | "me";
  /** Przychód from your PIT per tax year, in zł, e.g. {"2025": "100000.00"}: a JPK sent in 2027 proves you with 2025's. */
  pitIncome?: Record<string, string>;
  /**
   * The tax form from each tax year on, carried to the next years till a change (art. 9 ust. 1b ustawy o ryczałcie).
   * From the provider's pit_history (what the accountant runs); tax.json "form" sets it once you leave the provider (docs/ryczalt.md).
   */
  form?: Record<string, TaxForm>;
  /** Where the provider and tax.json disagree on the form, or the provider shows one we do not know. */
  formWarnings?: string[];
}

export type TaxForm = "skala" | "ryczalt12" | "liniowy";

/** the provider's form history (account.json accounting_settings.pit_history) by the year each form starts. */
export function formsFromProvider(account: any): { form: Record<string, TaxForm>; warnings: string[] } {
  const a = Array.isArray(account) ? account[0] : account;
  const hist: any[] = a?.accounting_settings?.pit_history ?? [];
  const form: Record<string, TaxForm> = {}, warnings: string[] = [];
  for (const h of [...hist].sort((x, y) => String(x.start_on).localeCompare(String(y.start_on)))) {
    const t = `${h.value ?? ""} ${h.label ?? ""}`;
    const f: TaxForm | undefined = /ryczał|ryczal|lump/i.test(t) ? "ryczalt12" : /liniow|linear|flat/i.test(t) ? "liniowy"
      : /regular|ogóln|skal/i.test(t) ? "skala" : undefined;
    if (!f) warnings.push(`The provider shows a tax form we do not know: "${t.trim()}" from ${h.start_on}`);
    else form[String(h.start_on).slice(0, 4)] = f;
  }
  return { form, warnings };
}

/** The form of `year`: the last one set for that year or before; skala when none. */
export function formOf(s: Pick<Settings, "form">, year: string | number): TaxForm {
  const ys = Object.keys(s.form ?? {}).filter((y) => y <= String(year)).sort();
  return ys.length ? s.form![ys.at(-1)!]! : "skala";
}

/** the provider's history with tax.json "form" on top, and a warning for each year where the two disagree. */
export function mergeForms(provider: Record<string, TaxForm>, mine: Record<string, TaxForm>): { form: Record<string, TaxForm>; warnings: string[] } {
  const form = { ...provider, ...mine }, warnings: string[] = [];
  if (Object.keys(provider).length && Object.keys(mine).length) {
    const years = [...new Set([...Object.keys(provider), ...Object.keys(mine)])].sort();
    const last = Math.max(...years.map(Number));
    for (let y = Number(years[0]); y <= last; y++) {
      const a = formOf({ form: provider }, y), b = formOf({ form: mine }, y);
      if (a !== b) warnings.push(`tax form ${y}: the provider runs ${a}, tax.json says ${b}; check your CEIDG and tell the side that is wrong`);
    }
  }
  return { form, warnings };
}

export function loadSettings(file = SETTINGS, snapshot: string | undefined = file === SETTINGS ? latestSnapshot() : undefined): Settings {
  const s = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const acc = snapshot && existsSync(join(snapshot, "account.json")) ? JSON.parse(readFileSync(join(snapshot, "account.json"), "utf8")) : undefined;
  const inf = acc ? formsFromProvider(acc) : { form: {}, warnings: [] };
  const merged = mergeForms(inf.form, s.form ?? {});
  if (!s.firmStart) throw new Error(`${file}: set "firmStart" (the first day of the firm, e.g. "2026-06-08")`);
  return { taxOffice: s.taxOffice ?? "", firmStart: s.firmStart, sickness: !!s.sickness, cut: s.cut ?? {}, pit11From: s.pit11From ?? {}, jobs: s.jobs ?? {},
    zusAccount: s.zusAccount, nfz: s.nfz, pesel: s.pesel, taxOfficeName: s.taxOfficeName, ikze: s.ikze,
    draFiledBy: s.draFiledBy === "accountant" ? "accountant" : "me", form: merged.form,
    pitIncome: s.pitIncome ?? {},
    formWarnings: [...inf.warnings, ...merged.warnings] };
}

export function latestSnapshot(root = SNAPSHOTS): string | undefined {
  const last = existsSync(root) ? readdirSync(root).sort().at(-1) : undefined;
  return last && join(root, last);
}

export const readJson = (dir: string, f: string): any[] => JSON.parse(readFileSync(join(dir, f), "utf8"));

/** Sales and costs from the firm's first day on, with NBP rates for costs in a foreign currency. */
export async function loadBooks(
  dir: string, firmStart: IsoDate, f: Parameters<typeof rateBefore>[2] = fetch, cacheFile = NBP_CACHE,
): Promise<{ sales: Sale[]; buys: Purchase[] }> {
  const sales = readJson(dir, "invoices.json").map(saleFromProvider);
  const costs = readJson(dir, "costs.json").filter((c) => c.issue_date >= firmStart);
  const rates: Record<string, string> = {};
  for (const c of costs) {
    // The last work day before the invoice day (art. 11a ust. 1).
    if (c.currency !== "PLN") rates[c.number] = (await rateBefore(c.currency, c.issue_date, f, cacheFile)).rate;
  }
  return { sales, buys: costs.map((c) => purchaseFromProvider(c, rates)) };
}
