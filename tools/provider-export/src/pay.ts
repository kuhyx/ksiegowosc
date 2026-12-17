// Transfers for the open dues, and the ZUS forms guide (docs/legal/przelewy.md, zus-zdrowotna.md).
import {
  type Period, type Transfer, type ZusScheme, addMonths, formatNrb, formatPln, nrbValid, periodOf, schemeChanges,
  schemeForms, taxMicroAccount, transferFor, zusScheme,
} from "@ksiegowosc/domain";
import type { DueRow } from "./due";
import type { Settings } from "./snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PayIds { nip: string; zusAccount?: string; warnings: string[] }

const digits = (s: unknown) => String(s ?? "").replace(/\s+/g, "").replace(/^PL/i, "");

/**
 * NIP from the snapshot's account.json; the ZUS account from tax.json "zusAccount", else from the provider.
 * Our mikrorachunek must equal the provider's, or we stop: a wrong account loses the money for weeks.
 */
export function payIds(account: any, s: Settings): PayIds {
  const a = Array.isArray(account) ? account[0] : account;
  const nip = digits(a?.company_data?.tax_id);
  const warnings: string[] = [];
  const theirsTax = digits(a?.accounting_settings?.individual_tax_account_number);
  if (theirsTax && theirsTax !== taxMicroAccount(nip)) {
    throw new Error("our mikrorachunek differs from the one the provider holds; check it on podatki.gov.pl before paying");
  }
  const theirsZus = digits(a?.accounting_settings?.insurance_fee_account_number);
  const zusAccount = s.zusAccount ? digits(s.zusAccount) : theirsZus || undefined;
  if (zusAccount && !nrbValid(zusAccount)) throw new Error("the ZUS account fails the IBAN check");
  if (s.zusAccount && theirsZus && digits(s.zusAccount) !== theirsZus) warnings.push("tax.json zusAccount differs from the provider's");
  return { nip, zusAccount, warnings };
}

export function transfers(rows: DueRow[], ids: PayIds): Transfer[] {
  return rows.filter((r) => !r.provider?.done).flatMap((r) => transferFor(r, ids) ?? []);
}

export function formatTransfers(ts: Transfer[]): string {
  return ts.map((t) => {
    const head = `${t.due}  ${formatPln(t.amount).padStart(12)}  ${t.what}`;
    const lines = [`  to       ${t.to === "ZUS" ? "ZUS, your NRS" : "Urząd Skarbowy, mikrorachunek"}: ${formatNrb(t.account)}`];
    if (t.tax) {
      lines.push(`  form     typ ${t.tax.idType}, identyfikator ${t.tax.id}, okres ${t.tax.period}, symbol ${t.tax.symbol}`);
      lines.push(`  as title ${t.title}`);
    } else lines.push(`  title    ${t.title}`);
    return [head, ...lines].join("\n");
  }).join("\n\n");
}

/** The guide for each scheme change from this month to `months` ahead. */
export function zusFormsGuide(s: Settings, today: string, months = 24): string {
  const now = periodOf(today);
  const out: string[] = [];
  for (const c of schemeChanges(s.firmStart, addMonths(now, -1), addMonths(now, months))) {
    const p = c.period as Period;
    const prev: ZusScheme = zusScheme(addMonths(p, -1), s.firmStart), next = zusScheme(p, s.firmStart);
    const g = schemeForms(p, prev, next, { sickness: s.sickness, nfz: s.nfz });
    out.push(`From ${g.startDay}: ${prev} -> ${next}. Send both forms by ${g.by}.`);
    for (const f of g.forms) {
      out.push(`\n${f.form}: ${f.what}`);
      for (const x of f.fields) out.push(`  block ${x.block.padEnd(4)} ${x.field.padEnd(34)} ${x.value}`);
    }
    out.push("", ...g.notes.map((n) => `- ${n}`), "");
  }
  return out.length ? out.join("\n") : `No change of ZUS scheme in the next ${months} months.`;
}
