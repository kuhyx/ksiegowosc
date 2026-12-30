// The side links: more banks over PSD2 through Enable Banking, each a separate link next to the main one (docs/bank.md):
// Revolut (every currency pocket) and PKO Bank Polski. Same app and key (enablebanking.json, .pem); each has its own session
// (enablebanking-KEY-session.json), store (bank/KEY.json, the BankOp shape, the currency kept, each line labelled with its
// account) and note. Nothing here touches the main link. Read-only like the rest: the same client with its list of allowed calls.
//   bank revolut | pko  the one login (side-link.ts), or the phone's link /bank/KEY/start?k=TOKEN (apps/server)
//   bank fetch          also runs sideFetch for each: the daily timer needs no change
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { BankOp } from "./mbank";
import { type EbAccount, type EbConfig, type EbError, type EbSession, EnableBanking, daysLeft, linkGone, toBankOp } from "./enable";
import { readBalances } from "./balance";
import { psuHeaders } from "./eb-fetch";
import { type Io, type SideKey, paths, readJ, save } from "./io";

export interface SideBank {
  key: SideKey;
  /** What you read in the notes and the labels; `aspsp` is Enable Banking's name of it. */
  name: string; aspsp: string;
  /** The bank's phone app, where you confirm the login. */ app: string;
  /** What the bank's accounts are called, and which to tick. */ unit: string; tick: string;
  /** The start of its line ids. */ id: string;
  /** Asked for only once you linked it (or began to): no "not linked yet" for a bank you may not have. */ optional?: boolean;
  /** Its ids may rest on transaction_id (the ids it already has); a new bank must not: "may change if the list of transactions is retrieved again". */ txId?: boolean;
}
export const REVOLUT: SideBank = { key: "revolut", name: "Revolut", aspsp: "Revolut", app: "Revolut app", unit: "pocket", tick: "every pocket (PLN, EUR, USD, ...)", id: "rv", txId: true };
export const PKO: SideBank = { key: "pko", name: "PKO", aspsp: "PKO Bank Polski", app: "IKO app", unit: "account", tick: "every account", id: "pko", optional: true };
export const SIDES = [REVOLUT, PKO];
export const command = (b: SideBank) => `ksiegowosc bank ${b.key}`;
/** The control panel: where each account is linked once (restricted mode: "you can only fetch data from accounts linked to the application"). */
export const CP = "https://enablebanking.com/cp/applications";
const DAY = 86_400_000;

/** What you chose once: the user type, and that the accounts are linked in the control panel. */
export interface SideConf { psuType?: "personal" | "business"; cpLinked?: boolean }
/** A Revolut line: a BankOp, plus the pocket it belongs to ("Revolut EUR ••1234"). */
export type SideOp = BankOp & { pocket: string };
export interface SideStore { accounts: { uid: string; iban: string; currency: string; pocket: string }[]; ops: SideOp[] }
/** What another app's server turns into a notice (bank/revolut-status.json); written by every fetch and link. */
export interface SideStatus {
  /** Needs you: never linked, ending within 14 days, ended, or the last read failed. */
  needed: boolean;
  reason: "new" | "expiring" | "ended" | "failed" | "ok";
  /** One click: the server starts the login at Revolut and finishes the link when the bank sends the browser back. */
  link: string | null;
  command: string;
  /** The control panel, and whether the accounts are linked there already (done by `bank revolut`). */
  cpUrl: string;
  cpDone: boolean;
  until: string | null;
  daysLeft: number | null;
  updated: string;
}

export const conf = (io: Io, b: SideBank): SideConf => (existsSync(paths(io.home).side[b.key].conf) ? readJ(paths(io.home).side[b.key].conf) : {});
export const mainConf = (io: Io): EbConfig | undefined => (existsSync(paths(io.home).eb.conf) ? readJ(paths(io.home).eb.conf) : undefined);
export const session = (io: Io, b: SideBank): EbSession | undefined => (existsSync(paths(io.home).side[b.key].session) ? readJ(paths(io.home).side[b.key].session) : undefined);
export const client = (io: Io, cfg: EbConfig, psu?: Record<string, string>) =>
  new EnableBanking(cfg, readFileSync(paths(io.home).eb.pem, "utf8"), io.fetch, io.now, psu);

/** "Revolut EUR ••1234": the label of a pocket (the last four of its IBAN when it has one). */
export const pocketOf = (b: SideBank, a: Pick<EbAccount, "iban" | "currency">) => `${b.name} ${a.currency ?? "?"}${a.iban ? ` ••${a.iban.slice(-4)}` : ""}`;

/** The secret in the link; made on first use, kept in ~/.config/ksiegowosc (mode 600). */
export function linkToken(io: Io, b: SideBank): string {
  const f = paths(io.home).side[b.key].token;
  if (existsSync(f)) return readFileSync(f, "utf8").trim();
  const t = randomBytes(24).toString("hex");
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(f, `${t}\n`, { mode: 0o600 });
  return t;
}

/** The one link for your phone or PC; the server (bank-callback.ts) takes the token and starts the login. */
export function startLink(io: Io, b: SideBank): string | null {
  const cfg = mainConf(io);
  if (!cfg || !existsSync(paths(io.home).eb.pem)) return null;
  return `${new URL(cfg.redirectUrl).origin}/bank/${b.key}/start?k=${linkToken(io, b)}`;
}

/** Writes what the app shows; `failed` marks a read that went wrong. Nothing when there is no app and key yet. */
export function writeStatus(io: Io, b: SideBank, failed = false): SideStatus | undefined {
  const link = startLink(io, b);
  if (!link) return undefined;
  const s = session(io, b), left = s ? daysLeft(s, io.now()) : null;
  const ended = !!s && (!!s.ended || left! < 0);
  const reason: SideStatus["reason"] = !s ? "new" : ended ? "ended" : left! <= 14 ? "expiring" : failed ? "failed" : "ok";
  const st: SideStatus = {
    needed: reason !== "ok", reason, link, command: command(b), cpUrl: CP, cpDone: !!conf(io, b).cpLinked,
    until: s ? (s.ended ?? s.validUntil).slice(0, 10) : null, daysLeft: left, updated: new Date(io.now()).toISOString(),
  };
  save(paths(io.home).side[b.key].status, st);
  return st;
}

/** The note for the morning remind; none (and the file gone) when all is well. */
export function rnote(io: Io, b: SideBank, line?: string): void {
  const f = paths(io.home).side[b.key].note;
  if (!line) return rmSync(f, { force: true });
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(f, `${line}\n`, { mode: 0o600 });
  io.log(line);
}

/** New booked lines of every pocket into revolut.json. false when there is no link, it ended, or the bank holds reads back. */
export async function sideFetch(io: Io, b: SideBank, quiet = false, psu?: Record<string, string>): Promise<boolean> {
  const R = paths(io.home).side[b.key], cfg = mainConf(io), s = session(io, b);
  if (!cfg || !existsSync(paths(io.home).eb.pem) || !s) {
    if (b.optional && !existsSync(R.conf)) return false;
    writeStatus(io, b);
    if (!quiet) io.log(`no ${b.name} link yet: run \`${command(b)}\` once`);
    return false;
  }
  const left = daysLeft(s, io.now());
  const ended = (why: string) => (rnote(io, b, `${b.name.toLowerCase()}: ${why}; run: ${command(b)} (a 2 minute login in the ${b.app})`), writeStatus(io, b), false);
  if (s.ended || left < 0) return ended(`the link to ${b.name} ended on ${(s.ended ?? s.validUntil).slice(0, 10)}`);
  const store: SideStore = existsSync(R.store) ? readJ(R.store) : { accounts: [], ops: [] };
  const eb = client(io, cfg, psu ?? (quiet || !io.stdinTTY ? {} : await psuHeaders(io)));
  const kept: SideOp[] = [...store.ops], failed: string[] = [];
  let seen = 0, fresh = 0;
  for (const acc of s.accounts) {
    const pocket = pocketOf(b, acc), twins = new Map<string, number>(), ids = new Set(kept.map((o) => o.id));
    const last = kept.filter((o) => o.pocket === pocket).map((o) => o.date).sort().at(-1);
    // The first read goes back two years (the bank may refuse: then 89 days); the next ones a week before the last line.
    const from = new Date(last ? Date.parse(last) - 7 * DAY : io.now() - 730 * DAY).toISOString().slice(0, 10);
    try {
      const raw = await eb.transactions(acc.uid, from).catch((e) => {
        if (last || linkGone(e) || (e as EbError).status === 429) throw e;
        io.log(`the bank refused history from ${from} for ${pocket}; taking the last 89 days`);
        return eb.transactions(acc.uid, new Date(io.now() - 89 * DAY).toISOString().slice(0, 10));
      });
      // A new login gives the account a new uid ("valid only until the session..."): the ids stay on the first one, so no line comes twice.
      const uid = store.accounts.find((a) => a.pocket === pocket)?.uid ?? acc.uid;
      for (const line of raw) {
        const t = b.txId ? line : { ...line, transaction_id: undefined };
        const op = toBankOp({ ...t, transaction_amount: { ...t.transaction_amount, currency: t.transaction_amount?.currency ?? acc.currency } });
        if (!op) continue;
        seen++;
        // With no reference of the bank's, a line is its day, sum and words: two alike on one day are two.
        const n = b.txId || t.entry_reference ? 0 : (twins.get(op.id) ?? 0);
        twins.set(op.id, n + 1);
        const id = `${b.id}-${createHash("sha256").update(`${uid}|${op.id}${n ? `|${n}` : ""}`).digest("hex").slice(0, 16)}`;
        if (!ids.has(id)) (ids.add(id), kept.push({ ...op, id, pocket }), fresh++);
      }
    } catch (e) {
      if (linkGone(e)) return save(R.session, { ...s, ended: new Date(io.now()).toISOString() }), ended(`${b.name} ended the link early (${(e as EbError).code})`);
      if ((e as EbError).status === 429) return io.log(`${b.name} allows only a few reads a day without you (PSD2); it tries again tomorrow`), false;
      failed.push(`${pocket}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  const all = kept.sort((a, b) => a.date.localeCompare(b.date));
  save(R.store, { accounts: s.accounts.map((a) => ({ uid: store.accounts.find((o) => o.pocket === pocketOf(b, a))?.uid ?? a.uid, iban: a.iban, currency: a.currency ?? "", pocket: pocketOf(b, a) })), ops: all } satisfies SideStore);
  io.log(`${b.name} ${s.accounts.map((a) => pocketOf(b, a).slice(b.name.length + 1)).join(", ")}: ${seen} booked lines, ${fresh} new; ${all.length} in ${R.store}`);
  await readBalances(io, eb, b.name, s.accounts, R.balance);
  if (failed.length) rnote(io, b, `${b.name.toLowerCase()}: could not read ${failed.join("; ")}. If ${b.unit === "pocket" ? "a pocket" : "an account"} is new, link it in ${CP} (Linked accounts), then run: ${command(b)}`);
  else if (left <= 14) rnote(io, b, `${b.name.toLowerCase()}: the link ends in ${left} days; run: ${command(b)}`);
  else rnote(io, b);
  writeStatus(io, b, failed.length > 0);
  return !failed.length;
}
