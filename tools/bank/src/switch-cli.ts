// `bank switch`: the firm's money moves from the provider's account (UniCredit, works only with a paid provider plan:
// regulamin "Biuro Usługi Bankowe od UniCredit" §3 ust. 8) to an account of your own (docs/bank.md).
// Run it again any time: it checks what it can and stops at the first step that needs you.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nrbValid } from "@ksiegowosc/domain";
import { latestSnapshot, readJson } from "@ksiegowosc/provider-export/snapshot";
import { wlCheck } from "@ksiegowosc/provider-export/wl";
import { mask } from "./match";
import { type Io, defaultIo, open, paths, today } from "./io";

const BANKS: Record<string, string> = { "1140": "mBank S.A.", "1020": "PKO BP", "1050": "ING Bank Śląski", "1240": "Bank Pekao",
  "1090": "Santander Bank Polska", "1160": "Bank Millennium", "2490": "Alior Bank", "1750": "BNP Paribas", "1870": "Nest Bank" };

export const MBANK = "https://www.mbank.pl/firmy/konta-firmowe/konto-podstawowe/mbiznes-konto-standard/";
export const CEIDG_CHANGE = "https://www.biznes.gov.pl/pl/firma/zmiany-w-firmie";

/** The steps; each says done or what you do now. Pure: the CLI feeds it. */
export function switchSteps(x: { account?: string; bankName?: string; onWhiteList?: boolean; clientTold?: string; linked?: boolean;
  lastInvoice?: Newest }) {
  const acc = x.account ? mask(x.account) : "";
  return [
    { done: !!x.account, what: "an account of your own for the firm",
      todo: "open a firm account (mBank: mBiznes konto, online, about 15 min), then: ksiegowosc bank switch NEW_ACCOUNT_26_DIGITS" },
    { done: !!x.onWhiteList, what: `the ${acc ? `account ${acc}` : "new account"} on the VAT white list (CEIDG)`,
      todo: "biznes.gov.pl opens: Moja firma > Zmień dane w CEIDG > Rachunki bankowe > add it (Profil Zaufany); the list shows it in 1-3 days, this step checks it" },
    { done: !!x.clientTold, what: "your client knows the new account",
      todo: "send the note in ~/.local/share/ksiegowosc/bank/new-account-note.txt (it is in the clipboard) to whoever pays your invoices, then: ksiegowosc bank switch told" },
    { done: !!x.linked, what: `the tool reads ${x.bankName ?? "the new bank"}`,
      todo: `ksiegowosc bank unlink ${x.bankName?.split(" ")[0] ?? "mBank"} && ksiegowosc bank link` },
    { done: !!x.lastInvoice?.named, what: `the newest invoice${x.lastInvoice ? ` (${x.lastInvoice.number})` : ""} names ${acc || "the new account"}`,
      todo: "in the provider: Ustawienia > Konta bankowe: add the account and make it the default for invoices. "
        + "This step reads the newest invoice in the provider's export (the daily timer fetches it), so it ticks itself off after the next invoice" },
  ];
}

export function clientNote(account: string, bankName: string, firm: string): string {
  const iban = `PL${account}`.replace(/(.{4})/g, "$1 ").trim();
  return `Subject: New bank account for invoices from ${firm}

Hello,

from the next invoice on, please pay to my new account:
  IBAN: ${iban}
  Bank: ${bankName}${bankName.startsWith("mBank") ? " (SWIFT/BIC: BREXPLPWXXX)" : ""}
  Account holder: ${firm}
Each invoice names this account too, and our agreement has you pay to the account on the invoice.
Please do not use the old account any more, and reply to confirm you got this note.

Thank you,
${firm}
`;
}

/** The newest provider invoice, and whether its bank account (the provider's `bank_account`) is `account`. */
/** The newest invoice: its number, whether it names `account`, the account and bank it names (digits only), its days
 * to pay (payment_date less invoice_date) and the provider's payment_method ("transfer"). */
export interface Newest { number: string; named: boolean; account?: string; bank?: string; term?: number; method?: string }

export function newestInvoice(account: string | undefined, dir = latestSnapshot()): Newest | undefined {
  if (!dir || !existsSync(join(dir, "invoices-full.json"))) return undefined;
  const inv = readJson(dir, "invoices-full.json").sort((a, b) => String(b.invoice_date).localeCompare(String(a.invoice_date)))[0];
  if (!inv) return undefined;
  const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  const on = digits(inv.bank_account);
  const term = (Date.parse(inv.payment_date) - Date.parse(inv.invoice_date)) / 864e5;
  return { number: inv.number, named: !!account && on === digits(account), ...(on ? { account: on } : {}), ...(inv.bank_name ? { bank: String(inv.bank_name) } : {}),
    ...(term >= 0 ? { term } : {}), ...(inv.payment_method ? { method: String(inv.payment_method) } : {}) };
}

/** The firm's settings (company.json) after what you give: a new account number (and the bank's name when its
 * code is not known), or "told" (the client knows it). Throws on a number that fails the IBAN check. */
export function recordSwitch(argv: string[], io: Io): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  const P = paths(io.home), arg = argv[0];
  const c = JSON.parse(readFileSync(P.company, "utf8"));
  if (arg && /^(PL)?[\d ]{26,32}$/i.test(arg.replace(/\s/g, ""))) {
    const nrb = arg.replace(/\s/g, "").replace(/^PL/i, "");
    if (!nrbValid(nrb)) throw new Error("that number fails the IBAN check: a typo?");
    c.bankAccount = nrb, c.bankName = BANKS[nrb.slice(2, 6)] ?? argv[1] ?? "";
    if (!c.bankName) throw new Error("unknown bank code: add its name, e.g. ksiegowosc bank switch NUMBER \"Bank X\"");
    writeFileSync(P.company, JSON.stringify(c, null, 1), { mode: 0o600 });
    mkdirSync(P.bank, { recursive: true, mode: 0o700 });
    writeFileSync(join(P.bank, "new-account-note.txt"), clientNote(nrb, c.bankName, c.name), { mode: 0o600 });
  } else if (arg === "told") {
    c.clientToldNewAccount = new Date(io.now()).toISOString().slice(0, 10);
    writeFileSync(P.company, JSON.stringify(c, null, 1), { mode: 0o600 });
  }
  return c;
}

/** What switchSteps needs, checked now: the white list (asked online), the bank link, the newest invoice. */
export async function switchFacts(io: Io, c: any): Promise<Parameters<typeof switchSteps>[0]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const P = paths(io.home);
  let onWhiteList: boolean | undefined;
  if (c.bankAccount) {
    onWhiteList = await wlCheck(String(c.nip).replace(/\D/g, ""), c.bankAccount, today(io.now()) as never, io.fetch).then((r) => r.onList)
      .catch((e) => (io.log(`white list not reachable (${(e as Error).message})`), undefined));
  }
  const eb = P.eb.conf;
  const linked = !!c.bankAccount && existsSync(eb) && JSON.parse(readFileSync(eb, "utf8")).iban === c.bankAccount;
  const lastInvoice = newestInvoice(c.bankAccount, latestSnapshot(P.snapshots));
  return { account: c.bankAccount, bankName: c.bankName, onWhiteList, clientTold: c.clientToldNewAccount, linked, lastInvoice };
}

/** `bank switch [NUMBER [BANK NAME] | told]`: records what you give, then shows the steps; opens the page for the next one. */
export async function run(argv: string[], io: Io = defaultIo()): Promise<number> {
  const BANK = paths(io.home).bank;
  const c = recordSwitch(argv, io);
  const steps = switchSteps(await switchFacts(io, c));
  steps.forEach((s, i) => io.log(`${s.done ? "OK" : "NO"}  ${i + 1}. ${s.what}`));
  const next = steps.find((s) => !s.done);
  if (!next) {
    io.log("\nAll done: the invoices name the new account; pay ZUS and PIT from it. Close the provider account only after you leave the provider.");
  } else {
    io.log(`\nnow: ${next.todo}`);
    if (next === steps[0]) open(io, MBANK);
    if (next === steps[1]) open(io, CEIDG_CHANGE);
    if (next === steps[2] && io.which("xclip")) io.spawnSync(["xclip", "-selection", "clipboard"], { stdin: readFileSync(join(BANK, "new-account-note.txt")) });
  }
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
