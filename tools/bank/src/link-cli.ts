// `bank link`: the mBank history over PSD2 through Enable Banking (enable.ts, docs/bank.md); `bank fetch`, `bank unlink`: eb-fetch.ts.
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { mask } from "./match";
import type { BankOp } from "./mbank";
import { type EbConfig, EnableBanking } from "./enable";
import { fetchCmd, psuHeaders } from "./eb-fetch";
import { type Io, open, paths, readJ, save } from "./io";

export { fetchCmd, unlinkCmd } from "./eb-fetch";
export const REDIRECT = "https://ksiegowosc.kuhy.duckdns.org/bank/callback";
export const CP = "https://enablebanking.com/cp/applications";
const UUID_PEM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pem$/i;

/**
 * What the bank's page wants. UniCredit (the provider account) sends no push: its page (login.unicredit.pl) asks for a
 * "website code", the one-time OTP the provider app makes for PSD2 (its help page "Gdzie znajdę kod OTP?", 2026-11).
 */
export function howToLogin(bank: string): string {
  return bank === "UniCredit"
    ? `UniCredit asks for a "website code" (no push comes): in the provider app open Konto, Ustawienia, Integracja PSD2 z bankami, and type the code it shows`
    : "log in and confirm in the bank's app";
}

/** The newest key file the control panel downloads (its name is the application id). */
function keyInDownloads(io: Io): string | undefined {
  const dl = paths(io.home).downloads;
  return existsSync(dl) ? readdirSync(dl).filter((n) => UUID_PEM.test(n)).map((n) => join(dl, n))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] : undefined;
}

async function config(io: Io): Promise<EbConfig> {
  const P = paths(io.home), EB = P.eb;
  if (existsSync(EB.conf) && existsSync(EB.pem)) return readJ(EB.conf);
  let pem = keyInDownloads(io);
  if (!pem) {
    io.log(`Once only (about 5 minutes): make your own free Enable Banking app. The page opens now:
  1. Sign in with your e-mail (they send a link).
  2. Add application: environment Production, any name (ksiegowosc).
     Allowed redirect URL: ${REDIRECT}
     Privacy and terms URL: https://ksiegowosc.kuhy.duckdns.org/ ; e-mail: yours. Keep "generate private key".
  3. Save: a .pem file downloads. That file is the key: this tool takes it from ~/Downloads.
  4. On the app, click "Activate by linking accounts": Poland, mBank, log in, confirm in the mBank app.
     This free mode shows the app only the accounts you link, and only to you.
Waiting for the .pem in ~/Downloads (20 min; Ctrl+C stops)...`);
    open(io, CP);
    for (const end = io.now() + 20 * 60_000; !pem && io.now() < end; ) (await io.sleep(2000), (pem = keyInDownloads(io)));
    if (!pem) throw new Error("no .pem came; run `ksiegowosc bank link` again when you have it");
    await io.sleep(1000);
  }
  const cfg: EbConfig = { appId: pem.split("/").pop()!.replace(/\.pem$/i, ""), redirectUrl: REDIRECT };
  mkdirSync(P.conf, { recursive: true, mode: 0o700 });
  copyFileSync(pem, EB.pem), chmodSync(EB.pem, 0o600), rmSync(pem);
  save(EB.conf, cfg);
  io.log(`key kept in ${EB.pem} (mode 600; the nightly backup locks a copy), app ${cfg.appId}`);
  return cfg;
}

/** Waits for the bank's return: our server catches it (eb-callback.json), or you paste the address you landed on. */
async function code(io: Io, state: string): Promise<string> {
  const EB = paths(io.home).eb;
  let pasted: string | undefined;
  const offer = io.ask("If the page after mBank does not say \"linked\", paste its address here: ");
  void offer.then((l) => (pasted = l || undefined));
  try {
  for (const end = io.now() + 15 * 60_000; io.now() < end; await io.sleep(1000)) {
    let q: Record<string, string | undefined> | undefined;
    if (existsSync(EB.callback)) (q = readJ(EB.callback)), rmSync(EB.callback);
    else if (pasted) q = Object.fromEntries(new URL(pasted.replace(/^[^h]*/, "")).searchParams), (pasted = undefined);
    if (!q) continue;
    if (q.state !== state) { io.log("\nthat address is from another try; waiting"); continue; }
    if (!q.code) throw new Error(`the bank said no: ${q.error_description ?? q.error}`);
    io.log("");
    return q.code;
  }
  } finally {
    offer.cancel();
  }
  throw new Error("no answer from the bank in 15 min; run `ksiegowosc bank link` again");
}

/** `bank link [BANK] [personal|business]`; BANK as Enable Banking names it (mBank, UniCredit); none: the last one. */
export async function linkCmd(io: Io, args: string[] = []): Promise<void> {
  const P = paths(io.home), EB = P.eb, STORE = P.store;
  let notified = false;
  const psuArg = args.find((a) => a === "business" || a === "personal"), bankArg = args.find((a) => a !== psuArg);
  let cfg = await config(io);
  const eb = new EnableBanking(cfg, readFileSync(EB.pem, "utf8"), io.fetch, io.now, await psuHeaders(io));
  // Until "Activate by linking accounts" is done, every call answers 403 "Application is not active": wait for it.
  let m: Awaited<ReturnType<EnableBanking["bank"]>> | undefined;
  for (const end = io.now() + 20 * 60_000; !m; ) {
    try {
      m = await eb.bank(bankArg ?? cfg.aspsp ?? "mBank");
    } catch (e) {
      if (!/not active/i.test((e as Error).message) || io.now() > end) throw e;
      if (!notified) (notified = true), open(io, CP), io.log(`The app is not active yet. In ${CP}, on the app, click
"Activate by linking accounts": Poland, ${bankArg ?? cfg.aspsp ?? "mBank"}, log in, confirm in the bank's app. Waiting (20 min; Ctrl+C stops)...`);
      await io.sleep(10_000);
    }
  }
  if (m.name !== (cfg.aspsp ?? "mBank")) cfg = { ...cfg, aspsp: m.name, psuType: undefined, iban: undefined }; // another bank: ask again
  // The free mode reads only accounts linked in the control panel: once per bank, before the login here.
  const cp = cfg.cpLinked ?? ["mBank"];
  if (!cp.includes(m.name)) {
    open(io, CP);
    await io.ask(`Once for ${m.name}: in ${CP} (opens now), on the app, click "Activate by linking accounts":
Poland, ${m.name}, ${m.name === "UniCredit" ? "business (the provider account)" : "your login type"}; ${howToLogin(m.name)}.
When the app lists the ${m.name} account under "Linked accounts", press Enter: `);
    save(EB.conf, (cfg = { ...cfg, cpLinked: [...cp, m.name] }));
  }
  let psu = psuArg ?? cfg.psuType;
  if (!psu) psu = m.psuTypes.length === 1 ? (m.psuTypes[0] as never)
    : /^b/i.test(await io.ask(`Which type did you pick at "Link" in Enable Banking? p = personal${m.name === "mBank" ? " (online.mbank.pl)" : ""}, b = business${m.name === "mBank" ? " (CompanyNet)" : ""}: `)) ? "business" : "personal";
  const days = Math.min(180, Math.floor(m.maxSeconds / 86_400));
  const state = randomBytes(16).toString("hex");
  save(EB.pending, { state, until: io.now() + 15 * 60_000 });
  // Lines older than 90 days only on an account's first link: mBank ended such a session minutes after the long read.
  const store0 = existsSync(STORE) ? readJ(STORE) : { ops: [] };
  const longHistory = !(cfg.iban && store0.account === cfg.iban && store0.ops.some((o: BankOp) => o.id.startsWith("eb-")));
  const url = await eb.start(m.name, new Date(io.now() + days * 86_400_000), state, psu!, longHistory);
  io.log(`${m.name} opens now (${psu} login): ${howToLogin(m.name)}. Access for ${days} days, read-only${longHistory ? ", with the long history" : ""}.\n${url}`);
  open(io, url);
  // The waiting mark goes on each way out: linked, refused by the bank, or no answer in 15 minutes.
  let s: Awaited<ReturnType<typeof eb.session>>;
  try { s = await eb.session(await code(io, state)); } finally { rmSync(EB.pending, { force: true }); }
  if (!s.accounts.length) throw new Error(`${m.name} gave no account. Try \`ksiegowosc bank link ${m.name} ${psu === "business" ? "personal" : "business"}\`, or link this account in ${CP}.`);
  const store = existsSync(STORE) ? readJ(STORE) : { ops: [] };
  let pick = s.accounts.find((a) => a.iban === (cfg.iban ?? store.account)) ?? (s.accounts.length === 1 ? s.accounts[0] : undefined);
  if (!pick) {
    s.accounts.forEach((a, i) => io.log(`  ${i + 1}. ${mask(a.iban)} ${a.name ?? ""} ${a.currency ?? ""}`));
    // A sole trader may use a personal account: the question asks where clients pay, not which is a "company" account.
    pick = s.accounts[Number(await io.ask("Which one do your clients pay into? (a personal account is fine) number: ")) - 1] ?? s.accounts[0]!;
  }
  if (store.account && store.account !== pick.iban) {
    // The lines of one account per store: the other account's lines move aside, nothing is lost.
    const aside = join(P.bank, `ops-${store.account.slice(-4)}-${new Date(io.now()).toISOString().slice(0, 10)}.json`);
    renameSync(STORE, aside), io.log(`the lines of ${mask(store.account)} moved to ${aside}`);
  }
  save(EB.session, s), save(EB.conf, { ...cfg, aspsp: m.name, psuType: psu, iban: pick.iban });
  rmSync(EB.note, { force: true });
  io.log(`linked ${mask(pick.iban)} until ${s.validUntil.slice(0, 10)}`);
  await fetchCmd(io, false, eb.psu);
}
