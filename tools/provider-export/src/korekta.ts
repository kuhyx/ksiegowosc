// The correction playbook on the command line (docs/legal/korekty.md). No network, no sending: text and a draft file.
//   odsetki AMOUNT DUE [PAID] [zus|reduced|raised]
//   korekta wrong-return|late-filing|late-payment FORM PERIOD DUE AMOUNT [PAID] [draft] [REASON...]
import {
  LOMBARD_CHECKED, correctionRoute, czynnyZalDraft, formatPln, lateInterest, parsePln, reducedRate,
  type Grosze, type Interest, type IsoDate, type Mistake, type RateKind,
} from "@ksiegowosc/domain";

/* eslint-disable @typescript-eslint/no-explicit-any */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const zl = (g: number) => formatPln(g as Grosze);
const pct = (bp: number) => `${(bp / 100).toFixed(2)}%`;

function date(s: string | undefined, what: string): IsoDate {
  if (!s || !DATE.test(s)) throw new Error(`${what}: give a date as YYYY-MM-DD, got ${JSON.stringify(s)}`);
  return s;
}

export function formatInterest(r: Interest, amount: Grosze): string {
  const lines = r.parts.map((p) => `  ${p.from}..${p.to}  ${String(p.days).padStart(4)} days at ${pct(p.rateBp)}`);
  lines.unshift(`interest on ${zl(amount)} zł, ${r.days} days late:`);
  lines.push(`  exact ${zl(r.exact)} zł; to pay ${zl(r.due)} zł${r.due === 0 && r.days ? ` (at or under ${zl(r.floor)} zł: none is due)` : ""}`);
  if (r.rateUnchecked) lines.push(`  WARNING: rates checked up to ${LOMBARD_CHECKED}; look for a newer MF notice in Monitor Polski and add it to LOMBARD`);
  return lines.join("\n");
}

export function odsetki(args: string[], today: IsoDate): string {
  const [amount, due, ...rest] = args;
  if (!amount) throw new Error("usage: odsetki AMOUNT DUE [PAID] [zus|reduced|raised]");
  const paid = rest[0] && DATE.test(rest[0]) ? rest.shift()! : today;
  const flag = rest[0];
  const a = parsePln(amount);
  const r = lateInterest({ amount: a, due: date(due, "DUE"), paid, payer: flag === "zus" ? "zus" : "tax", kind: flag === "reduced" || flag === "raised" ? flag : "base" });
  return formatInterest(r, a);
}

export interface Who { place: string; lines: string[]; office: string }

/** Name, NIP and address from the provider's account.json, the office from tax.json. */
export function whoFrom(account: any, taxOfficeName: string | undefined): Who {
  const c = (Array.isArray(account) ? account[0] : account)?.company_data ?? {};
  const name = [c.owner_name ?? c.first_name, c.owner_surname ?? c.last_name].filter(Boolean).join(" ");
  const street = c.street || [c.street_name, [c.street_number, c.flat_number].filter(Boolean).join("/")].filter(Boolean).join(" ");
  return {
    place: c.city ?? "",
    lines: [name, `NIP ${c.tax_id ?? ""}`, street, [c.postal_code, c.city].filter(Boolean).join(" ")].filter((l) => l.trim()),
    office: `Naczelnik ${taxOfficeName ? officeGenitive(taxOfficeName) : "Urzędu Skarbowego (wpisz nazwę)"}`,
  };
}

/** "Pierwszy Urząd Skarbowy Warszawa-Mokotów" → "Pierwszego Urzędu Skarbowego Warszawa-Mokotów" (after "Naczelnik"). */
export function officeGenitive(name: string): string {
  const n = name.replace(/^Naczelnik\s+/i, "").trim();
  const m = /^(.*?)Urząd Skarbowy\b(.*)$/.exec(n);
  if (!m) return n;
  const before = m[1]!.split(" ").filter(Boolean).map((w) => w.replace(/y$/, "ego").replace(/i$/, "iego"));
  return [...before, "Urzędu Skarbowego"].join(" ") + m[2];
}

const MISTAKES: Mistake[] = ["wrong-return", "late-filing", "late-payment"];

/** The plan for one mistake: steps, interest (reduced when art. 56a fits), and a draft when one is needed. */
export function korekta(args: string[], today: IsoDate, who: Who): { text: string; draft?: string; name?: string } {
  const [kind, form, period, due, amount, ...rest] = args as [Mistake, string, string, string, string, ...string[]];
  if (!MISTAKES.includes(kind) || !form || !period || !amount) {
    throw new Error(`usage: korekta ${MISTAKES.join("|")} FORM PERIOD DUE AMOUNT [PAID] [draft] [REASON...]`);
  }
  const dueDate = date(due, "DUE");
  const paid = rest[0] && DATE.test(rest[0]) ? rest.shift()! : today;
  const wantDraft = rest[0] === "draft" ? !!rest.shift() : false;
  const reason = rest.join(" ") || "(opisz przyczynę)";
  const route = correctionRoute(kind);
  const tax = parsePln(amount);
  const out = [`${kind} ${form} ${period}, due ${dueDate}, fixed and paid ${paid}`, ...route.steps.map((s) => `- ${s}`), ""];
  let rate: RateKind = "base";
  if (kind === "wrong-return") {
    // For JPK_V7M and PIT the filing and paying deadlines are the same day; the correction is filed on `paid`.
    const c = reducedRate({ filingDeadline: dueDate, corrected: paid, paid });
    out.push(c.ok ? `reduced rate (art. 56a) applies: corrected by ${c.correctBy}, paid within 7 days` : `no reduced rate: ${c.reasons.join("; ")}`);
    if (c.ok) rate = "reduced";
  }
  const r = lateInterest({ amount: tax, due: dueDate, paid, kind: rate });
  out.push(formatInterest(r, tax));
  // A correction is its own cover (art. 16a KKS), so a wrong return never gets a czynny żal draft.
  if (kind === "wrong-return" || (!route.draft && !wantDraft)) return { text: out.join("\n") };
  const draft = czynnyZalDraft({
    place: who.place, date: today, who: who.lines, office: who.office, kind: kind === "late-payment" ? "late-payment" : "late-filing",
    form, period, dueDate, fixedOn: paid, tax: tax > 0 ? tax : undefined, interest: r.due, reason,
  });
  out.push("", "A czynny żal draft is ready: read it, fix the facts and the word forms, then sign and send it.");
  return { text: out.join("\n"), draft, name: `${today}-czynny-zal-${form}-${period}.txt` };
}
