// GET /api/firm: your one-person firm (JDG) as the books know it, for the app's "Moja firma" screen
// (docs/app.md): the name, NIP, REGON, PESEL, PKD, start day and address (the provider's account.json, the PESEL from
// tax.json), the tax form (tax.json over the provider's history), VAT and ZUS as the provider runs them, the tax office, the
// tax and ZUS accounts, the firm account on the newest invoice, and the two KSeF keys. Ready-made Polish lines,
// each with what to copy; the PESEL marked secret (the app hides it till you tap). A NIP in company.json (the
// seller on the invoices we send to KSeF) that differs from the provider's warns. Session only, never cached.
// GET /api/ksef/key: the read key's end day, days left and, from 14 days before, the line Start shows (keyWarning).
import { ceidgForm } from "./ceidg";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Hono } from "hono";
import { draPayer } from "@ksiegowosc/provider-export/dra";
import { type TaxForm, formOf } from "@ksiegowosc/provider-export/snapshot";
import type { IsoDate } from "@ksiegowosc/domain";
import { keyEnd, keyWarning, liveKsef, readToken, tokenFacts } from "@ksiegowosc/xml/ksef-live";
import { firmAccount } from "./official-route";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface FirmRow { label: string; value: string; copy?: string; secret?: true }
export interface FirmSection { title: string; rows: FirmRow[] }
export interface Firm { sections: FirmSection[]; warnings: string[]; source: string }

export interface FirmDeps {
  load: () => Promise<{ snapshot: string; account: any; settings: any }>;
  today: () => IsoDate;
  /** ~/.config/ksiegowosc: company.json, live.json, ksef-read-token. */
  config: string;
  /** provider-manual: the CEIDG-1 the firm was set up with, whose PKD wins over the provider's own field. */
  manual?: string;
}

const FORMS: Record<TaxForm, string> = {
  skala: "skala podatkowa (zasady ogólne, 12% i 32%)",
  ryczalt12: "ryczałt od przychodów ewidencjonowanych, 12%",
  liniowy: "podatek liniowy, 19%",
};

const s = (v: unknown) => String(v ?? "").trim();
const digits = (v: unknown) => s(v).replace(/\D/g, "");
/** An account number in groups: 12 3456 7890 ... */
export const iban = (n: string) => n.replace(/^(\d{2})(\d+)$/, (_, a: string, b: string) => `${a} ${b.replace(/(\d{4})(?=\d)/g, "$1 ")}`);

/** A row; none when there is no value. Copy holds just the digits of a number. */
function row(label: string, value: string, o: { copy?: boolean | string; secret?: true } = {}): FirmRow[] {
  if (!value) return [];
  const copy = o.copy === true ? value : o.copy || undefined;
  return [{ label, value, ...(copy ? { copy } : {}), ...(o.secret ? { secret: true as const } : {}) }];
}

function companyJson(config: string): any {
  const f = join(config, "company.json");
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return {};
  }
}

export function firmOf(data: { snapshot: string; account: any; settings: any }, config: string, today: IsoDate, manual?: string): Firm {
  const a = (Array.isArray(data.account) ? data.account[0] : data.account) ?? {};
  const c = a.company_data ?? {}, acc = a.accounting_settings ?? {}, st = data.settings ?? {};
  const nip = digits(c.tax_id), regon = digits(c.regon);
  let pesel = "";
  try { pesel = draPayer(a, st).pesel; } catch { /* no full PESEL: the row is left out */ }
  const place = (street: unknown, code: unknown, city: unknown) => [s(street), `${s(code)} ${s(city)}`.trim()].filter(Boolean).join(", ");
  const address = place(c.street, c.postal_code, c.city), mail = place(c.mailing_street, c.mailing_postal_code, c.mailing_city);
  const owner = `${s(c.owner_name || c.first_name)} ${s(c.owner_surname || c.last_name)}`.trim();
  const taxAcc = digits(acc.individual_tax_account_number), zusAcc = digits(st.zusAccount || acc.insurance_fee_account_number);
  const office = [s(st.taxOfficeName), st.taxOffice ? `kod ${s(st.taxOffice)}` : ""].filter(Boolean).join(", ");
  const vat = [s(acc.vat_sales?.label), s(acc.vat_method?.label) && `metoda ${s(acc.vat_method.label)}`].filter(Boolean).join("; ");
  const firmAcc = firmAccount(data.snapshot) ?? "";
  const token = readToken(join(config, "ksef-read-token")), ends = token ? tokenFacts(token)?.expires : undefined;
  const warnings: string[] = [...(st.formWarnings ?? [])];
  const co = companyJson(config);
  if (co === null) warnings.push("Brak company.json: faktury do KSeF nie mają jeszcze sprzedawcy.");
  else if (digits(co.nip) !== nip) warnings.push("NIP w company.json (sprzedawca na fakturach do KSeF) różni się od NIP w biurze.");
  const sections: FirmSection[] = [
    { title: "Firma", rows: [
      ...row("Nazwa", s(c.company_name), { copy: true }), ...row("Właściciel", owner),
      ...row("NIP", nip, { copy: true }), ...row("REGON", regon, { copy: true }), ...row("PESEL", pesel, { copy: true, secret: true }),
      ...row("PKD (główne)", (manual && ceidgForm(manual)?.pkd) || s(c.business_activity_code || acc.business_activity_code), { copy: true }),
      ...row("Działa od", s(st.firmStart || a.foundation_process?.company_started_at)),
      ...row("Adres", address, { copy: true }), ...(mail && mail !== address ? row("Adres do korespondencji", mail, { copy: true }) : []),
      ...row("E-mail", s(a.account_data?.email), { copy: true }), ...row("Telefon", s(c.phone_number), { copy: true }),
    ] },
    { title: "Podatki i ZUS", rows: [
      ...row(`Forma opodatkowania (${today.slice(0, 4)})`, FORMS[formOf(st, today.slice(0, 4))] ?? ""),
      ...row("Ustawienia VAT w biurze", vat), ...row("ZUS", s(acc.zus?.label)), ...row("Urząd skarbowy", office),
      ...row("Mikrorachunek podatkowy", taxAcc && iban(taxAcc), { copy: taxAcc }),
      ...row("Rachunek składek ZUS (NRS)", zusAcc && iban(zusAcc), { copy: zusAcc }),
    ] },
    { title: "Konto firmowe", rows: row("Z ostatniej faktury", firmAcc && iban(firmAcc), { copy: firmAcc }) },
    { title: "KSeF", rows: [
      ...row("Wysyłka faktur", liveKsef(join(config, "live.json")).on ? "do prawdziwego KSeF" : "wyłączona (tylko serwer testowy)"),
      ...row("Klucz do odczytu", token ? `jest${ends ? `, ważny do ${ends}` : ""}` : "brak (ksiegowosc ksef read-key)"),
    ] },
  ].filter((x) => x.rows.length);
  return { sections, warnings, source: `biuro (kopia ${basename(data.snapshot)}) i tax.json` };
}

export function firmRoute(app: Hono, d: FirmDeps): void {
  app.get("/api/firm", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(firmOf(await d.load(), d.config, d.today(), d.manual));
  });
  app.get("/api/ksef/key", (c) => {
    c.header("Cache-Control", "no-store");
    const token = readToken(join(d.config, "ksef-read-token")), today = d.today();
    return c.json({ has: token !== null, ...keyEnd(token, today), warning: keyWarning(token, today) });
  });
}
